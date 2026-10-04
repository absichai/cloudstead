import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type {
  AuditEvent,
  Credentials,
  ComputeCredentials,
  Run,
  User,
} from "./contracts.js";
import { AppError, seal, unseal } from "./security.js";
export const now = () => new Date().toISOString();
export const id = () => randomUUID();
type Collection =
  | "connections"
  | "runs"
  | "monitors"
  | "incidents"
  | "inventory"
  | "configs"
  | "missions"
  | "discoveries"
  | "cloudSnapshots";
export class Store {
  db: DatabaseSync;
  constructor(
    public directory: string,
    private key: string,
  ) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    this.db = new DatabaseSync(join(directory, "cloudstead.sqlite"));
    chmodSync(join(directory, "cloudstead.sqlite"), 0o600);
    this.db
      .exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, role TEXT NOT NULL, password TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(collection,id));
      CREATE TABLE IF NOT EXISTS secrets (id TEXT PRIMARY KEY, ciphertext TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS locks (connection_id TEXT PRIMARY KEY, run_id TEXT UNIQUE NOT NULL);
      CREATE TABLE IF NOT EXISTS lease (id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, heartbeat INTEGER NOT NULL);
      PRAGMA user_version=1;`);
  }
  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  assertMode(mode: "sandbox" | "live") {
    const row = this.db
      .prepare("SELECT value FROM metadata WHERE key=?")
      .get("mode") as { value: string } | undefined;
    if (row && row.value !== mode)
      throw new Error(
        "DATA_DIR belongs to a different mode. Use separate sandbox and live volumes.",
      );
    this.db
      .prepare("INSERT OR IGNORE INTO metadata VALUES (?,?)")
      .run("mode", mode);
    const check = this.db
      .prepare("SELECT value FROM metadata WHERE key=?")
      .get("key-check") as { value: string } | undefined;
    if (mode === "live") {
      if (check) {
        try {
          unseal(check.value, this.key, "key-check");
        } catch {
          throw new Error(
            "ENCRYPTION_KEY does not match this data volume. Restore the original key.",
          );
        }
      } else
        this.db
          .prepare("INSERT INTO metadata VALUES (?,?)")
          .run("key-check", seal({ valid: true }, this.key, "key-check"));
    }
  }
  claimLease(owner: string) {
    this.transaction(() => {
      const row = this.db
        .prepare("SELECT owner, heartbeat FROM lease WHERE id=1")
        .get() as { owner: string; heartbeat: number } | undefined;
      if (row && row.heartbeat > Date.now() - 30_000)
        throw new Error(
          "Another Cloudstead process owns this data directory. Only one replica is supported.",
        );
      this.db
        .prepare("INSERT OR REPLACE INTO lease VALUES (1,?,?)")
        .run(owner, Date.now());
    });
  }
  heartbeat(owner: string) {
    if (
      this.db
        .prepare("UPDATE lease SET heartbeat=? WHERE id=1 AND owner=?")
        .run(Date.now(), owner).changes !== 1
    )
      throw new Error("Worker lease lost.");
  }
  releaseLease(owner: string) {
    this.db.prepare("DELETE FROM lease WHERE owner=?").run(owner);
  }
  put<T>(collection: Collection, key: string, value: T) {
    this.db
      .prepare("INSERT OR REPLACE INTO records VALUES (?,?,?)")
      .run(collection, key, JSON.stringify(value));
    return value;
  }
  get<T>(collection: Collection, key: string): T | undefined {
    const row = this.db
      .prepare("SELECT data FROM records WHERE collection=? AND id=?")
      .get(collection, key) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as T) : undefined;
  }
  require<T>(collection: Collection, key: string): T {
    const value = this.get<T>(collection, key);
    if (!value) throw new AppError(404, "Not found.");
    return value;
  }
  all<T>(collection: Collection): T[] {
    return (
      this.db
        .prepare(
          "SELECT data FROM records WHERE collection=? ORDER BY rowid DESC",
        )
        .all(collection) as { data: string }[]
    ).map((x) => JSON.parse(x.data) as T);
  }
  credentials(connectionId: string, value?: Credentials): Credentials {
    if (value)
      this.db
        .prepare("INSERT OR REPLACE INTO secrets VALUES (?,?)")
        .run(connectionId, seal(value, this.key, connectionId));
    const row = this.db
      .prepare("SELECT ciphertext FROM secrets WHERE id=?")
      .get(connectionId) as { ciphertext: string } | undefined;
    if (!row) throw new AppError(409, "Connection credentials are missing.");
    return unseal<Credentials>(row.ciphertext, this.key, connectionId);
  }
  computeCredentials(
    connectionId: string,
    value?: ComputeCredentials,
  ): ComputeCredentials {
    if (value)
      this.db
        .prepare("INSERT OR REPLACE INTO secrets VALUES (?,?)")
        .run(connectionId, seal(value, this.key, connectionId));
    const row = this.db
      .prepare("SELECT ciphertext FROM secrets WHERE id=?")
      .get(connectionId) as { ciphertext: string } | undefined;
    if (!row) throw new AppError(409, "Connection credentials are missing.");
    return unseal<ComputeCredentials>(row.ciphertext, this.key, connectionId);
  }
  userByEmail(email: string) {
    return this.db
      .prepare("SELECT * FROM users WHERE email=?")
      .get(email.toLowerCase()) as (User & { password: string }) | undefined;
  }
  users() {
    return this.db
      .prepare("SELECT id,email,role FROM users ORDER BY email")
      .all() as User[];
  }
  addUser(user: User, password: string) {
    this.db
      .prepare("INSERT INTO users VALUES (?,?,?,?)")
      .run(user.id, user.email, user.role, password);
    return user;
  }
  audit(actor: string, action: string, target: string, detail = "") {
    this.db
      .prepare(
        "INSERT INTO audit (actor,action,target,detail,created_at) VALUES (?,?,?,?,?)",
      )
      .run(actor, action, target, detail, now());
  }
  events() {
    return this.db
      .prepare(
        "SELECT id,actor,action,target,detail,created_at as createdAt FROM audit ORDER BY id DESC LIMIT 500",
      )
      .all() as AuditEvent[];
  }
  lock(connectionId: string, runId: string) {
    try {
      this.db
        .prepare("INSERT INTO locks VALUES (?,?)")
        .run(connectionId, runId);
    } catch {
      throw new AppError(
        409,
        "This connection has an active or uncertain run. Finish or reject it before starting another.",
      );
    }
  }
  unlock(runId: string) {
    this.db.prepare("DELETE FROM locks WHERE run_id=?").run(runId);
  }
  updateRun(run: Run, patch: Partial<Run>) {
    const next = { ...run, ...patch, updatedAt: now() };
    return this.put("runs", run.id, next);
  }
  recover() {
    for (const run of this.all<Run>("runs")) {
      if (["planning", "queued"].includes(run.status)) {
        this.updateRun(run, {
          status: "failed",
          error: "Worker stopped before the plan completed. Submit a new run.",
        });
        this.unlock(run.id);
      }
      if (run.status === "applying")
        this.updateRun(run, {
          status: "uncertain",
          error:
            "Worker stopped during a cloud change. Inspect Azure and Terraform state before reconciling. Automatic retries are blocked.",
        });
    }
  }
  close() {
    this.db.close();
  }
}
