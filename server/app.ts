import Fastify, { type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import staticFiles from "@fastify/static";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { z, ZodError } from "zod";
import { Azure, type AzureAPI } from "./azure.js";
import type { Settings } from "./config.js";
import type {
  CloudResource,
  ComputeAPI,
  ComputeSnapshot,
  Connection,
  Incident,
  Monitor,
  Role,
  Run,
  User,
} from "./contracts.js";
import { Store, id, now } from "./store.js";
import { AppError, checkPassword, digest, hashPassword } from "./security.js";
import { Service, safeError } from "./service.js";
import { fullConfig } from "./policy.js";
import { Missions } from "./missions.js";
import { devopsPackage } from "./devops.js";
import { auditConnection, type DiscoveryReport } from "./discovery.js";
import { ComputeCloud, computeReport } from "./compute.js";
import { isAzureConnection } from "./providers.js";
import { assertAzureCapability } from "./capabilities.js";
const loginSchema = z
  .object({
    email: z
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    password: z.string().min(1).max(256),
  })
  .strict();
const passwordSchema = z.string().min(12).max(256);
const idSchema = z.string().uuid();
declare module "fastify" {
  interface FastifyRequest {
    user: User | null;
  }
}
export async function createApp(
  settings: Settings,
  options: {
    azure?: AzureAPI;
    compute?: ComputeAPI;
    background?: boolean;
    logger?: boolean;
  } = {},
) {
  process.umask(0o077);
  const app = Fastify({
    logger: options.logger
      ? {
          redact: [
            "req.headers.cookie",
            "req.headers.authorization",
            "res.headers.set-cookie",
            "password",
            "clientSecret",
            "accessKeyId",
            "secretAccessKey",
            "sessionToken",
            "privateKey",
            "clientEmail",
          ],
        }
      : false,
    bodyLimit: 128 * 1024,
    trustProxy: false,
    requestTimeout: 30_000,
  });
  const store = new Store(settings.dataDir, settings.encryptionKey);
  store.assertMode(settings.demo ? "sandbox" : "live");
  const leaseOwner = id();
  store.claimLease(leaseOwner);
  store.recover();
  if (!store.users().length) {
    const user: User = {
      id: id(),
      email: settings.adminEmail.toLowerCase(),
      role: "owner",
    };
    store.addUser(user, await hashPassword(settings.adminPassword));
    store.audit("system", "installation.bootstrapped", user.id);
  }
  const azure = options.azure || new Azure();
  const service = new Service(
    store,
    settings,
    azure,
    options.compute || new ComputeCloud(),
  );
  const missions = new Missions(store, service);
  const auditing = new Set<string>();
  let discovering = false;
  let heartbeat: NodeJS.Timeout | undefined;
  let monitorTimer: NodeJS.Timeout | undefined;
  let tickPromise: Promise<void> | null = null;
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
  });
  app.decorateRequest("user", null);
  app.addHook("onRequest", async (req, reply) => {
    reply
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Frame-Options", "DENY")
      .header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    reply.header(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    );
    if (settings.secureCookie)
      reply.header("Strict-Transport-Security", "max-age=31536000");
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
    if (
      req.url.startsWith("/api/") &&
      !["GET", "HEAD", "OPTIONS"].includes(req.method)
    ) {
      if (req.headers.origin !== settings.origin)
        throw new AppError(403, "Request origin is not allowed.");
      if (!req.headers["content-type"]?.startsWith("application/json"))
        throw new AppError(415, "Use application/json.");
    }
    const token = req.cookies.cloudstead;
    if (token && /^[a-f0-9]{64}$/.test(token)) {
      const row = store.db
        .prepare(
          "SELECT users.id,users.email,users.role FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.hash=? AND sessions.expires>?",
        )
        .get(digest(token), now()) as User | undefined;
      if (row) req.user = row;
    }
  });
  function permit(
    req: FastifyRequest,
    roles: Role[] = ["owner", "operator", "viewer"],
  ) {
    if (!req.user) throw new AppError(401, "Sign in to continue.");
    if (!roles.includes(req.user.role))
      throw new AppError(403, "Your role cannot perform this action.");
    return req.user;
  }
  function param(req: FastifyRequest) {
    return idSchema.parse((req.params as { id: string }).id);
  }
  function session(user: User, reply: any) {
    const token = randomBytes(32).toString("hex");
    store.db.prepare("DELETE FROM sessions WHERE expires<?").run(now());
    store.db
      .prepare("INSERT INTO sessions VALUES (?,?,?)")
      .run(
        digest(token),
        user.id,
        new Date(Date.now() + 8 * 60 * 60_000).toISOString(),
      );
    reply.setCookie("cloudstead", token, {
      httpOnly: true,
      secure: settings.secureCookie,
      sameSite: "strict",
      path: "/",
      maxAge: 8 * 60 * 60,
    });
  }
  app.setErrorHandler((error, req, reply) => {
    const e = error as Error & { statusCode?: number };
    const status =
      e instanceof ZodError
        ? 400
        : e instanceof AppError
          ? e.statusCode
          : e.message.startsWith("Terraform policy:")
            ? 400
            : e.statusCode && e.statusCode >= 400 && e.statusCode < 500
              ? e.statusCode
              : 500;
    const message =
      e instanceof ZodError
        ? e.issues
            .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
            .join("; ")
        : status === 500
          ? "Unexpected server error. Check the installation logs."
          : safeError(e);
    // Error bodies/provider payloads are deliberately not logged.
    if (status >= 500)
      app.log.error(
        { status, route: req.routeOptions.url, errorType: e.name },
        "Request failed",
      );
    reply.code(status).send({ error: message });
  });
  app.get("/api/health", async () => ({ status: "ok" }));
  app.get("/api/session", async (req) => ({
    user: req.user,
    demoAvailable: settings.demo,
    modelConfigured: !!(settings.modelUrl && settings.model),
    workspaceName: settings.workspaceName,
  }));
  const dummy = await hashPassword(randomBytes(32).toString("hex"));
  app.post(
    "/api/login",
    { config: { rateLimit: { max: 8, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const input = loginSchema.parse(req.body);
      const row = store.userByEmail(input.email);
      const valid = await checkPassword(input.password, row?.password || dummy);
      if (!row || !valid) {
        store.audit("anonymous", "login.failed", "session");
        throw new AppError(401, "Email or password is incorrect.");
      }
      const user: User = { id: row.id, email: row.email, role: row.role };
      session(user, reply);
      store.audit(user.email, "login.succeeded", "session");
      return { user };
    },
  );
  app.post(
    "/api/demo-login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (_req, reply) => {
      if (!settings.demo) throw new AppError(404, "Not found.");
      const user = store
        .users()
        .find((u) => u.email === settings.adminEmail.toLowerCase())!;
      session(user, reply);
      if (!store.all("connections").length) {
        const c = service.sandbox(user);
        service.newRun(
          c.id,
          "Provision private storage: stnorthstarlogs",
          {
            resource: {
              azurerm_storage_account: {
                r_stnorthstarlogs: {
                  name: "stnorthstarlogs",
                  location: "westeurope",
                  resource_group_name: c.resourceGroup,
                  account_tier: "Standard",
                  account_replication_type: "LRS",
                  https_traffic_only_enabled: true,
                  min_tls_version: "TLS1_2",
                  allow_nested_items_to_be_public: false,
                  shared_access_key_enabled: false,
                  public_network_access_enabled: false,
                },
              },
            },
          },
          user,
          "Provisioner",
        );
      }
      return { user };
    },
  );
  app.post("/api/logout", async (req, reply) => {
    if (req.cookies.cloudstead)
      store.db
        .prepare("DELETE FROM sessions WHERE hash=?")
        .run(digest(req.cookies.cloudstead));
    reply.clearCookie("cloudstead", { path: "/" });
    return { ok: true };
  });
  app.get("/api/setup/azure", async (req, reply) => {
    permit(req);
    return reply
      .type("text/markdown; charset=utf-8")
      .header(
        "Content-Disposition",
        'attachment; filename="cloudstead-azure-setup.md"',
      )
      .send(await readFile(resolve("docs/AZURE-SETUP.md"), "utf8"));
  });
  app.get("/api/setup/azure-role", async (req, reply) => {
    permit(req);
    return reply
      .type("application/json")
      .header(
        "Content-Disposition",
        'attachment; filename="cloudstead-azure-role.json"',
      )
      .send(await readFile(resolve("scripts/azure-role.json"), "utf8"));
  });
  for (const provider of ["aws", "gcp"] as const) {
    app.get(`/api/setup/${provider}`, async (req, reply) => {
      permit(req);
      return reply
        .type("text/markdown")
        .header(
          "Content-Disposition",
          `attachment; filename="cloudstead-${provider}-setup.md"`,
        )
        .send(
          await readFile(
            resolve(`docs/${provider.toUpperCase()}-SETUP.md`),
            "utf8",
          ),
        );
    });
  }
  app.post(
    "/api/discovery/azure",
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (req) => {
      permit(req, ["owner"]);
      if (settings.demo)
        throw new AppError(
          403,
          "This sandbox cannot accept Azure credentials. Deploy a private workspace to connect Azure.",
        );
      const input = z
        .object({
          tenantId: z.string().uuid(),
          clientId: z.string().uuid(),
          clientSecret: z.string().min(8).max(2048),
        })
        .strict()
        .parse(req.body);
      if (!azure.discoverAccess)
        throw new AppError(
          503,
          "Access discovery is unavailable. Enter a known subscription and resource group manually.",
        );
      if (discovering)
        throw new AppError(
          409,
          "Access discovery is already running. Wait for it to finish.",
        );
      discovering = true;
      try {
        return await azure.discoverAccess(input);
      } finally {
        discovering = false;
      }
    },
  );
  app.get("/api/connections/:id/discovery", async (req) => {
    permit(req);
    const connectionId = param(req);
    store.require<Connection>("connections", connectionId);
    return (
      store
        .all<DiscoveryReport>("discoveries")
        .find((report) => report.connectionId === connectionId) || null
    );
  });
  app.post(
    "/api/connections/:id/discovery",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req) => {
      const actor = permit(req, ["owner", "operator"]);
      const connectionId = param(req);
      store.require<Connection>("connections", connectionId);
      if (auditing.has(connectionId) || auditing.size >= 2)
        throw new AppError(
          409,
          "An audit is already running. Try again when it finishes.",
        );
      auditing.add(connectionId);
      try {
        const inventory = await service.sync(connectionId, actor.email);
        const connection = store.require<Connection>(
          "connections",
          connectionId,
        );
        const report = isAzureConnection(connection)
          ? await auditConnection(
              azure,
              connection.mode === "azure"
                ? store.credentials(connectionId)
                : null,
              connection,
              inventory,
              store
                .all<Monitor>("monitors")
                .filter((m) => m.connectionId === connectionId),
            )
          : computeReport(
              connection,
              store.require<ComputeSnapshot>("cloudSnapshots", connectionId),
            );
        store.transaction(() => {
          store.put("discoveries", report.id, report);
          store.audit(
            "Scout",
            "discovery.completed",
            report.id,
            `${report.summary.resourceCount} resources examined in connection ${connectionId}; requested by ${actor.email}`,
          );
        });
        return report;
      } finally {
        auditing.delete(connectionId);
      }
    },
  );
  app.get("/api/missions", async (req) => {
    permit(req);
    const query = z
      .object({ connectionId: z.string().uuid().optional() })
      .strict()
      .parse(req.query);
    if (query.connectionId)
      store.require<Connection>("connections", query.connectionId);
    return missions.list(query.connectionId);
  });
  app.post("/api/missions/webapp", async (req) =>
    missions.createWebApp(req.body, permit(req, ["owner", "operator"])),
  );
  app.post("/api/missions/review", async (req) =>
    missions.createReview(req.body, permit(req, ["owner", "operator"])),
  );
  app.post("/api/missions/:id/plan", async (req) =>
    missions.plan(param(req), permit(req, ["owner", "operator"])),
  );
  app.get("/api/missions/:id", async (req) => {
    permit(req);
    return missions.get(param(req));
  });
  app.get("/api/missions/:id/config", async (req, reply) => {
    permit(req);
    const mission = missions.get(param(req));
    assertAzureCapability(
      store.require<Connection>("connections", mission.connectionId),
    );
    if (!mission.config)
      throw new AppError(
        409,
        "Correct the blocked configuration before exporting it.",
      );
    return reply
      .header(
        "Content-Disposition",
        `attachment; filename="cloudstead-${mission.id}.tf.json"`,
      )
      .send(mission.config);
  });
  app.get("/api/missions/:id/devops", async (req, reply) => {
    permit(req);
    const mission = missions.get(param(req));
    const connection = store.require<Connection>(
      "connections",
      mission.connectionId,
    );
    assertAzureCapability(connection);
    return reply
      .header(
        "Content-Disposition",
        `attachment; filename="cloudstead-${mission.id}-devops.json"`,
      )
      .send(await devopsPackage(mission, connection));
  });
  app.get("/api/overview", async (req) => service.overview(permit(req)));
  app.get("/api/connections", async (req) => {
    permit(req);
    return store.all<Connection>("connections");
  });
  app.post("/api/connections", async (req) =>
    service.connect(req.body, permit(req, ["owner"])),
  );
  for (const provider of ["aws", "gcp"] as const) {
    app.post(`/api/connections/${provider}`, async (req) =>
      service.connectCloud(provider, req.body, permit(req, ["owner"])),
    );
  }
  app.post("/api/connections/:id/cloud-credentials", async (req) =>
    service.rotateCloudCredentials(
      param(req),
      req.body,
      permit(req, ["owner"]),
    ),
  );
  app.post("/api/connections/:id/credentials", async (req) => {
    const user = permit(req, ["owner"]);
    const { clientSecret } = z
      .object({ clientSecret: z.string().min(8).max(2048) })
      .strict()
      .parse(req.body);
    return service.rotateCredentials(param(req), clientSecret, user);
  });
  app.post("/api/connections/sandbox", async (req) => {
    const user = permit(req, ["owner"]);
    const { name, provider } = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        provider: z.enum(["azure", "aws", "gcp"]).default("azure"),
      })
      .strict()
      .parse(req.body);
    return provider === "azure"
      ? service.sandbox(user, name)
      : service.cloudSandbox(user, provider, name);
  });
  app.post("/api/connections/:id/sync", async (req) => ({
    resources: await service.sync(
      param(req),
      permit(req, ["owner", "operator"]).email,
    ),
  }));
  app.get("/api/resources", async (req) => {
    permit(req);
    const query = z
      .object({ connectionId: z.string().uuid().optional() })
      .parse(req.query);
    if (query.connectionId) {
      store.require<Connection>("connections", query.connectionId);
      return store.get<CloudResource[]>("inventory", query.connectionId) || [];
    }
    return store.all<CloudResource[]>("inventory").flat();
  });
  app.get("/api/runs", async (req) => {
    permit(req);
    return store.all<Run>("runs").slice(0, 200);
  });
  app.post("/api/runs", async (req) => {
    const user = permit(req, ["owner", "operator"]);
    const input = z
      .object({
        connectionId: z.string().uuid(),
        title: z.string().trim().min(3).max(120),
        config: z.unknown(),
      })
      .strict()
      .parse(req.body);
    return service.newRun(input.connectionId, input.title, input.config, user);
  });
  app.get("/api/runs/:id", async (req) => {
    permit(req);
    return store.require<Run>("runs", param(req));
  });
  app.post("/api/runs/:id/approve", async (req) => {
    const user = permit(req, ["owner"]);
    const body = z
      .object({ planHash: z.string().regex(/^[a-f0-9]{64}$/) })
      .strict()
      .parse(req.body);
    return service.approve(param(req), body.planHash, user);
  });
  app.post("/api/runs/:id/reject", async (req) =>
    service.reject(param(req), permit(req, ["owner"])),
  );
  app.get("/api/runs/:id/config", async (req, reply) => {
    permit(req);
    const run = store.require<Run>("runs", param(req));
    if (!run.config)
      throw new AppError(400, "A restart has no Terraform configuration.");
    const c = store.require<Connection>("connections", run.connectionId);
    assertAzureCapability(c);
    return reply
      .header(
        "Content-Disposition",
        `attachment; filename="cloudstead-${run.id}.tf.json"`,
      )
      .send(fullConfig(run.config, c.subscriptionId));
  });
  app.post(
    "/api/agent",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (req) => {
      const user = permit(req, ["owner", "operator"]);
      const input = z
        .object({
          connectionId: z.string().uuid(),
          prompt: z.string().trim().max(3000),
          blueprint: z
            .enum(["resource-group", "storage", "network"])
            .optional(),
          name: z.string().max(90).optional(),
          location: z.string().max(40).optional(),
        })
        .strict()
        .parse(req.body);
      return service.agent(input, user);
    },
  );
  app.get("/api/monitors", async (req) => {
    permit(req);
    return store.all<Monitor>("monitors");
  });
  app.post("/api/monitors", async (req) =>
    service.addMonitor(req.body, permit(req, ["owner", "operator"])),
  );
  app.post("/api/monitors/:id/check", async (req) => {
    permit(req, ["owner", "operator"]);
    return service.checkMonitor(param(req));
  });
  app.post("/api/monitors/:id/simulate", async (req) => {
    permit(req, ["owner", "operator"]);
    return service.checkMonitor(param(req), true);
  });
  app.post("/api/monitors/:id/toggle", async (req) => {
    const user = permit(req, ["owner", "operator"]);
    const { enabled } = z
      .object({ enabled: z.boolean() })
      .strict()
      .parse(req.body);
    return service.toggleMonitor(param(req), enabled, user);
  });
  app.get("/api/incidents", async (req) => {
    permit(req);
    return store.all<Incident>("incidents").slice(0, 200);
  });
  app.post("/api/incidents/:id/restart", async (req) =>
    service.proposeRestart(param(req), permit(req, ["owner", "operator"])),
  );
  app.get("/api/audit", async (req) => {
    permit(req);
    return store.events();
  });
  app.get("/api/users", async (req) => {
    permit(req, ["owner"]);
    return store.users();
  });
  app.post("/api/users", async (req) => {
    const user = permit(req, ["owner"]);
    const input = z
      .object({
        email: z
          .email()
          .max(254)
          .transform((v) => v.toLowerCase()),
        password: passwordSchema,
        role: z.enum(["owner", "operator", "viewer"]),
      })
      .strict()
      .parse(req.body);
    if (store.userByEmail(input.email))
      throw new AppError(409, "An account already exists for this email.");
    const added = store.addUser(
      { id: id(), email: input.email, role: input.role },
      await hashPassword(input.password),
    );
    store.audit(user.email, "user.created", added.id, added.role);
    return added;
  });
  app.post("/api/users/:id/revoke", async (req) => {
    const actor = permit(req, ["owner"]);
    const target = param(req);
    if (target === actor.id)
      throw new AppError(400, "You cannot revoke your own account.");
    return store.transaction(() => {
      const user = store.users().find((u) => u.id === target);
      if (!user) throw new AppError(404, "User not found.");
      store.db.prepare("DELETE FROM users WHERE id=?").run(target);
      store.audit(actor.email, "user.revoked", target, user.email);
      return { ok: true };
    });
  });
  app.post("/api/password", async (req, reply) => {
    const user = permit(req);
    const input = z
      .object({
        currentPassword: z.string().max(256),
        newPassword: passwordSchema,
      })
      .strict()
      .parse(req.body);
    const row = store.userByEmail(user.email)!;
    if (!(await checkPassword(input.currentPassword, row.password)))
      throw new AppError(400, "Current password is incorrect.");
    const hash = await hashPassword(input.newPassword);
    store.transaction(() => {
      store.db
        .prepare("UPDATE users SET password=? WHERE id=?")
        .run(hash, user.id);
      store.db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
      store.audit(user.email, "password.changed", user.id);
    });
    session(user, reply);
    return { ok: true };
  });
  const dist = resolve("dist");
  if (existsSync(dist)) {
    await app.register(staticFiles, { root: dist });
    app.setNotFoundHandler((req, reply) => {
      if (
        req.url.startsWith("/api/") ||
        req.url.startsWith("/assets/") ||
        req.url.includes(".")
      )
        return reply.code(404).send({ error: "Not found." });
      if (req.method !== "GET")
        return reply.code(404).send({ error: "Not found." });
      return reply.sendFile("index.html");
    });
  }
  if (options.background !== false) {
    heartbeat = setInterval(() => {
      try {
        store.heartbeat(leaseOwner);
      } catch {
        app.log.fatal(
          "Worker lease lost; terminating to prevent concurrent mutations.",
        );
        process.exit(1);
      }
    }, 10_000);
    monitorTimer = setInterval(() => {
      if (!tickPromise) {
        tickPromise = service
          .tick()
          .catch(() => {
            app.log.error(
              "Monitor loop failed; persisted monitors retain their last observation.",
            );
          })
          .finally(() => {
            tickPromise = null;
          });
      }
    }, 15_000);
    heartbeat.unref();
    monitorTimer.unref();
  }
  app.addHook("onClose", async () => {
    clearInterval(heartbeat);
    clearInterval(monitorTimer);
    await tickPromise;
    await service.stop();
    store.releaseLease(leaseOwner);
    store.close();
  });
  return { app, store, service };
}
