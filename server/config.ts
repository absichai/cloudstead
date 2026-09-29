import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
export type Settings = ReturnType<typeof settings>;
export function settings(env: NodeJS.ProcessEnv = process.env) {
  const demo = env.DEMO_MODE === "true";
  const production = env.NODE_ENV === "production";
  const origin = env.APP_ORIGIN || "http://127.0.0.1:4310";
  const parsed = new URL(origin);
  if (parsed.origin !== origin)
    throw new Error(
      "APP_ORIGIN must be an origin without a path or trailing slash.",
    );
  if (production && !demo && parsed.protocol !== "https:")
    throw new Error("Production requires an HTTPS APP_ORIGIN.");
  const encryptionKey =
    env.ENCRYPTION_KEY || (demo ? randomBytes(32).toString("hex") : "");
  if (!/^[a-f0-9]{64}$/i.test(encryptionKey))
    throw new Error("Set ENCRYPTION_KEY to 32 random bytes in hex.");
  if (
    !demo &&
    (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12)
  )
    throw new Error(
      "ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) are required.",
    );
  const port = Number(env.PORT || 4310);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT.");
  const modelUrl = env.MODEL_BASE_URL || "";
  if (modelUrl) {
    const url = new URL(modelUrl);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
      throw new Error("Model endpoint must use HTTPS (or loopback HTTP).");
  }
  return {
    demo,
    production,
    origin,
    encryptionKey,
    port,
    host: env.HOST || "127.0.0.1",
    dataDir: resolve(env.DATA_DIR || (demo ? ".data/demo" : ".data/live")),
    adminEmail: env.ADMIN_EMAIL || "demo@cloudstead.local",
    adminPassword: env.ADMIN_PASSWORD || randomBytes(24).toString("hex"),
    workspaceName:
      env.WORKSPACE_NAME ||
      (demo ? "Northstar / Sandbox" : "My Azure workspace"),
    modelUrl,
    modelKey: env.MODEL_API_KEY || "",
    model: env.MODEL_NAME || "",
    secureCookie: parsed.protocol === "https:",
    monitorIntervalMs: 60_000,
  };
}
