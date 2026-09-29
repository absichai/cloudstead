import { randomBytes } from "node:crypto";
import {
  writeFileSync,
  chmodSync,
  mkdtempSync,
  readFileSync,
  statSync,
  rmSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import assert from "node:assert/strict";

function bootstrap(options, directory = process.cwd()) {
  const demo = options.demo === true;
  const origin = options.origin || (demo ? "http://127.0.0.1:4310" : "");
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error(
      "Use --origin https://your-hostname for a live installation.",
    );
  }
  if (
    parsed.origin !== origin ||
    parsed.username ||
    parsed.password ||
    (!demo && parsed.protocol !== "https:")
  )
    throw new Error(
      "APP_ORIGIN must be an HTTPS origin without credentials, a path or a trailing slash.",
    );
  if (
    demo &&
    (!["127.0.0.1", "localhost"].includes(parsed.hostname) ||
      !["http:", "https:"].includes(parsed.protocol))
  )
    throw new Error("The demo bootstrap accepts loopback origins only.");
  const email = options.email || (demo ? "demo@cloudstead.local" : "");
  if (!/^[^\s@"\\]+@[^\s@"\\]+\.[^\s@"\\]+$/.test(email))
    throw new Error(
      "Use --email owner@example.com to identify the first owner.",
    );
  const output = resolve(directory, demo ? ".env.demo" : ".env");
  const values = {
    NODE_ENV: "production",
    DEMO_MODE: String(demo),
    APP_ORIGIN: origin,
    HOST: "127.0.0.1",
    PORT: "4310",
    DATA_DIR: demo ? ".data/demo" : ".data/live",
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: randomBytes(24).toString("base64url"),
    ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    WORKSPACE_NAME: demo ? "Northstar / Sandbox" : "My Azure workspace",
    MODEL_BASE_URL: "",
    MODEL_API_KEY: "",
    MODEL_NAME: "",
    TERRAFORM_BIN: "tofu",
  };
  const content =
    "# Keep private. Back up ENCRYPTION_KEY with the matching data volume.\n" +
    Object.entries(values)
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join("\n") +
    "\n";
  try {
    writeFileSync(output, content, { mode: 0o600, flag: "wx" });
  } catch (error) {
    if (error.code === "EEXIST")
      throw new Error(
        "Environment file already exists. Refusing to overwrite credentials or the encryption key.",
        { cause: error },
      );
    throw error;
  }
  chmodSync(output, 0o600);
  return output;
}

function selfTest() {
  const directory = mkdtempSync(join(tmpdir(), "cloudstead-bootstrap-"));
  try {
    assert.throws(() => bootstrap({}, directory), /origin/);
    assert.throws(
      () =>
        bootstrap(
          { origin: "http://example.com", email: "owner@example.com" },
          directory,
        ),
      /HTTPS/,
    );
    const output = bootstrap(
      { origin: "https://infra.example.com", email: "owner@example.com" },
      directory,
    );
    const contents = readFileSync(output, "utf8");
    assert.match(contents, /ENCRYPTION_KEY="[a-f0-9]{64}"/);
    assert.match(contents, /ADMIN_PASSWORD="[A-Za-z0-9_-]{32}"/);
    assert.equal(statSync(output).mode & 0o777, 0o600);
    assert.throws(
      () =>
        bootstrap(
          { origin: "https://infra.example.com", email: "owner@example.com" },
          directory,
        ),
      /Refusing/,
    );
    assert.ok(bootstrap({ demo: true }, directory).endsWith(".env.demo"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  console.log("Bootstrap self-check passed.");
}
try {
  const { values } = parseArgs({
    options: {
      demo: { type: "boolean" },
      origin: { type: "string" },
      email: { type: "string" },
      "self-test": { type: "boolean" },
    },
    allowPositionals: false,
  });
  if (values["self-test"]) selfTest();
  else
    console.log(
      `Created ${bootstrap(values)} with mode 0600. Open it locally to retrieve the owner password; credentials are not printed.`,
    );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
