import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { settings } from "../server/config.js";
import { blueprint } from "../server/policy.js";
import { assertResourceScope, type AzureAPI } from "../server/azure.js";
import type {
  AzureConnection as Connection,
  Monitor,
  Run,
} from "../server/contracts.js";
import { seal, unseal } from "../server/security.js";
const origin = "http://127.0.0.1:4310";
async function fixture(demo = true, azure?: AzureAPI) {
  const dataDir = await mkdtemp(join(tmpdir(), "cloudstead-api-"));
  const config = settings({
    DEMO_MODE: String(demo),
    DATA_DIR: dataDir,
    APP_ORIGIN: origin,
    ENCRYPTION_KEY: "ab".repeat(32),
    ADMIN_EMAIL: "owner@example.test",
    ADMIN_PASSWORD: "correct horse battery staple",
  });
  const result = await createApp(config, { background: false, azure });
  const request = (
    method: "GET" | "POST",
    url: string,
    payload?: unknown,
    cookie?: string,
    requestOrigin = origin,
  ) =>
    result.app.inject({
      method,
      url,
      headers: {
        origin: requestOrigin,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
    });
  async function login(
    email = "owner@example.test",
    password = "correct horse battery staple",
  ) {
    const response = await request("POST", "/api/login", { email, password });
    assert.equal(response.statusCode, 200, response.body);
    return response.cookies[0]!.name + "=" + response.cookies[0]!.value;
  }
  async function waitRun(runId: string, status: string) {
    for (let n = 0; n < 100; n++) {
      const run = result.store.require<Run>("runs", runId);
      if (run.status === status) return run;
      if (["failed", "uncertain"].includes(run.status))
        assert.fail(JSON.stringify(run));
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail(`Run did not reach ${status}`);
  }
  return {
    ...result,
    config,
    request,
    login,
    waitRun,
    cleanup: async () => {
      await result.app.close();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

test("session, CSRF, role boundaries, password rotation and invalid input", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request("GET", "/api/overview")).statusCode, 401);
    const login = await f.request("POST", "/api/login", {
      email: "owner@example.test",
      password: "correct horse battery staple",
    });
    assert.equal(login.statusCode, 200);
    assert.match(login.headers["set-cookie"]!.toString(), /HttpOnly/);
    assert.match(login.headers["set-cookie"]!.toString(), /SameSite=Strict/);
    const owner = login.cookies[0]!.name + "=" + login.cookies[0]!.value;
    const guide = await f.request("GET", "/api/setup/azure", undefined, owner);
    assert.equal(guide.statusCode, 200);
    assert.match(guide.body, /dedicated Microsoft Entra/);
    const role = await f.request(
      "GET",
      "/api/setup/azure-role",
      undefined,
      owner,
    );
    assert.equal(role.statusCode, 200);
    assert.equal(role.json().IsCustom, true);
    assert.equal((await f.request("GET", "/api/setup/azure")).statusCode, 401);
    assert.equal(
      (
        await f.request(
          "POST",
          "/api/connections/sandbox",
          {},
          owner,
          "https://attacker.example",
        )
      ).statusCode,
      403,
    );
    assert.equal(
      (
        await f.request(
          "POST",
          "/api/connections/sandbox",
          { unexpected: true },
          owner,
        )
      ).statusCode,
      400,
    );
    for (const role of ["viewer", "operator"]) {
      const created = await f.request(
        "POST",
        "/api/users",
        {
          email: `${role}@example.test`,
          password: "another correct password",
          role,
        },
        owner,
      );
      assert.equal(created.statusCode, 200, created.body);
    }
    const viewer = await f.login(
      "viewer@example.test",
      "another correct password",
    );
    assert.equal(
      (await f.request("GET", "/api/overview", undefined, viewer)).statusCode,
      200,
    );
    assert.equal(
      (await f.request("POST", "/api/connections/sandbox", {}, viewer))
        .statusCode,
      403,
    );
    assert.equal(
      (await f.request("POST", "/api/runs", {}, viewer)).statusCode,
      403,
    );
    const operator = await f.login(
      "operator@example.test",
      "another correct password",
    );
    const operatorId = f.store.userByEmail("operator@example.test")!.id;
    assert.equal(
      (
        await f.request(
          "POST",
          `/api/users/${f.store.users().find((u) => u.role === "owner")!.id}/revoke`,
          {},
          owner,
        )
      ).statusCode,
      400,
    );
    assert.equal(
      (
        await f.request(
          "POST",
          "/api/runs/11111111-1111-4111-8111-111111111111/approve",
          { planHash: "a".repeat(64) },
          operator,
        )
      ).statusCode,
      403,
    );
    assert.equal(
      (await f.request("POST", `/api/users/${operatorId}/revoke`, {}, owner))
        .statusCode,
      200,
    );
    assert.equal(
      (await f.request("GET", "/api/overview", undefined, operator)).statusCode,
      401,
    );
    assert.equal(
      (
        await f.request(
          "POST",
          "/api/password",
          { currentPassword: "incorrect", newPassword: "new strong password" },
          owner,
        )
      ).statusCode,
      400,
    );
    assert.equal(
      (
        await f.request(
          "POST",
          "/api/password",
          {
            currentPassword: "correct horse battery staple",
            newPassword: "new strong password",
          },
          owner,
        )
      ).statusCode,
      200,
    );
    assert.equal(
      (await f.request("GET", "/api/overview", undefined, owner)).statusCode,
      401,
    );
    const newSession = await f.login(
      "owner@example.test",
      "new strong password",
    );
    await f.request("POST", "/api/logout", {}, newSession);
    assert.equal(
      (await f.request("GET", "/api/overview", undefined, newSession))
        .statusCode,
      401,
    );
  } finally {
    await f.cleanup();
  }
});

test("sandbox full request, plan, immutable approval, apply, inventory and audit", async () => {
  const f = await fixture();
  try {
    const cookie = await f.login();
    const connection = (
      await f.request("POST", "/api/connections/sandbox", {}, cookie)
    ).json<Connection>();
    const response = await f.request(
      "POST",
      "/api/agent",
      {
        connectionId: connection.id,
        prompt: "",
        blueprint: "storage",
        name: "teststorage007",
        location: "westeurope",
      },
      cookie,
    );
    assert.equal(response.statusCode, 200, response.body);
    const run = await f.waitRun(response.json().run.id, "awaiting_approval");
    assert.equal(run.changes[0]!.actions[0], "create");
    assert.equal(
      (
        await f.request(
          "POST",
          "/api/agent",
          {
            connectionId: connection.id,
            prompt: "",
            blueprint: "network",
            name: "test-network",
            location: "westeurope",
          },
          cookie,
        )
      ).statusCode,
      409,
    );
    assert.equal(
      (
        await f.request(
          "POST",
          `/api/runs/${run.id}/approve`,
          { planHash: "f".repeat(64) },
          cookie,
        )
      ).statusCode,
      409,
    );
    const approved = await f.request(
      "POST",
      `/api/runs/${run.id}/approve`,
      { planHash: run.planHash },
      cookie,
    );
    assert.equal(approved.statusCode, 200, approved.body);
    await f.waitRun(run.id, "succeeded");
    assert.equal(
      (
        await f.request(
          "POST",
          `/api/runs/${run.id}/approve`,
          { planHash: run.planHash },
          cookie,
        )
      ).statusCode,
      409,
    );
    const resources = (
      await f.request(
        "GET",
        `/api/resources?connectionId=${connection.id}`,
        undefined,
        cookie,
      )
    ).json();
    assert.ok(resources.some((r: any) => r.name === "teststorage007"));
    const exported = await f.request(
      "GET",
      `/api/runs/${run.id}/config`,
      undefined,
      cookie,
    );
    assert.equal(exported.statusCode, 200);
    assert.equal(exported.json().provider.azurerm.use_cli, false);
    const events = (
      await f.request("GET", "/api/audit", undefined, cookie)
    ).json();
    assert.ok(events.some((e: any) => e.action === "run.approved"));
    assert.ok(events.some((e: any) => e.action === "run.succeeded"));
    const first = (
      await f.request(
        "POST",
        "/api/agent",
        {
          connectionId: connection.id,
          prompt: "",
          blueprint: "network",
          name: "vnet-next",
          location: "westeurope",
        },
        cookie,
      )
    ).json();
    const second = await f.waitRun(first.run.id, "awaiting_approval");
    assert.ok(second.config?.resource.azurerm_storage_account);
    f.store.updateRun(second, { expiresAt: "2020-01-01T00:00:00Z" });
    assert.equal(
      (
        await f.request(
          "POST",
          `/api/runs/${second.id}/approve`,
          { planHash: second.planHash },
          cookie,
        )
      ).statusCode,
      409,
    );
    await f.service.tick();
    assert.equal(f.store.require<Run>("runs", second.id).status, "blocked");
  } finally {
    await f.cleanup();
  }
});

test("monitor incident deduplication, approved restart, cooldown and recovery", async () => {
  const f = await fixture();
  try {
    const cookie = await f.login();
    const c = (
      await f.request("POST", "/api/connections/sandbox", {}, cookie)
    ).json<Connection>();
    const monitor = f.store.all<Monitor>("monitors")[0]!;
    assert.equal(monitor.connectionId, c.id);
    const simulated = await f.request(
      "POST",
      `/api/monitors/${monitor.id}/simulate`,
      {},
      cookie,
    );
    assert.equal(simulated.statusCode, 200);
    assert.equal(simulated.json().status, "alerting");
    await f.request("POST", `/api/monitors/${monitor.id}/simulate`, {}, cookie);
    assert.equal(f.store.all("incidents").length, 1);
    const incident = (
      await f.request("GET", "/api/incidents", undefined, cookie)
    ).json()[0];
    const proposal = await f.request(
      "POST",
      `/api/incidents/${incident.id}/restart`,
      {},
      cookie,
    );
    assert.equal(proposal.statusCode, 200, proposal.body);
    const run = proposal.json<Run>();
    assert.equal(run.status, "awaiting_approval");
    assert.equal(
      (
        await f.request(
          "POST",
          `/api/incidents/${incident.id}/restart`,
          {},
          cookie,
        )
      ).statusCode,
      409,
    );
    const approved = await f.request(
      "POST",
      `/api/runs/${run.id}/approve`,
      { planHash: run.planHash },
      cookie,
    );
    assert.equal(approved.statusCode, 200, approved.body);
    await f.waitRun(run.id, "succeeded");
    const check = await f.request(
      "POST",
      `/api/monitors/${monitor.id}/check`,
      {},
      cookie,
    );
    assert.equal(check.json().status, "healthy");
    assert.equal(
      (await f.request("GET", "/api/incidents", undefined, cookie)).json()[0]
        .status,
      "resolved",
    );
    await f.request("POST", `/api/monitors/${monitor.id}/simulate`, {}, cookie);
    const next = (
      await f.request("GET", "/api/incidents", undefined, cookie)
    ).json()[0];
    assert.notEqual(next.id, incident.id);
    assert.equal(
      (await f.request("POST", `/api/incidents/${next.id}/restart`, {}, cookie))
        .statusCode,
      409,
    );
  } finally {
    await f.cleanup();
  }
});

test("live connection scope, encryption, no demo entry and no cloud mutation on connect", async () => {
  const secret = "test-secret-never-return-this";
  let reads = 0;
  let writes = 0;
  const azure: AzureAPI = {
    inventory: async () => {
      reads++;
      return [];
    },
    metric: async () => ({ value: null, window: new Date().toISOString() }),
    restart: async () => {
      writes++;
    },
    running: async () => true,
  };
  const f = await fixture(false, azure);
  try {
    const cookie = await f.login();
    assert.equal(
      (await f.request("POST", "/api/demo-login", {})).statusCode,
      404,
    );
    const response = await f.request(
      "POST",
      "/api/connections",
      {
        name: "Azure sandbox",
        tenantId: "11111111-1111-4111-8111-111111111111",
        subscriptionId: "22222222-2222-4222-8222-222222222222",
        clientId: "33333333-3333-4333-8333-333333333333",
        clientSecret: secret,
        resourceGroup: "rg-test",
      },
      cookie,
    );
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(reads, 1);
    assert.equal(writes, 0);
    const c = response.json<Connection>();
    assert.equal(f.store.credentials(c.id).clientSecret, secret);
    assert.ok(!response.body.includes(secret));
    const overview = (
      await f.request("GET", "/api/overview", undefined, cookie)
    ).body;
    assert.ok(!overview.includes(secret));
    const rotated = await f.request(
      "POST",
      `/api/connections/${c.id}/credentials`,
      { clientSecret: "rotated-test-secret" },
      cookie,
    );
    assert.equal(rotated.statusCode, 200, rotated.body);
    assert.equal(f.store.credentials(c.id).clientSecret, "rotated-test-secret");
    assert.ok(!rotated.body.includes("rotated-test-secret"));
    f.store.lock(c.id, "test-locked-run");
    assert.equal(
      (
        await f.request(
          "POST",
          `/api/connections/${c.id}/credentials`,
          { clientSecret: "another-rotated-secret" },
          cookie,
        )
      ).statusCode,
      409,
    );
    assert.equal(f.store.credentials(c.id).clientSecret, "rotated-test-secret");
    f.store.unlock("test-locked-run");
    const db = await readFile(join(f.config.dataDir, "cloudstead.sqlite"));
    assert.ok(!db.includes(Buffer.from(secret)));
    assert.throws(() =>
      assertResourceScope(
        `/subscriptions/${c.subscriptionId}/resourceGroups/rg-other/providers/Microsoft.Web/sites/x`,
        c,
        true,
      ),
    );
    assert.throws(() =>
      assertResourceScope(
        `/subscriptions/${c.subscriptionId}/resourceGroups/rg-test/providers/Microsoft.Web/sites/x/../y`,
        c,
        true,
      ),
    );
    assert.throws(() =>
      assertResourceScope(
        `/subscriptions/${c.subscriptionId}/resourceGroups/rg-test/providers/Microsoft.Web/sites/x?attack`,
        c,
        true,
      ),
    );
    const invalid = await f.request(
      "POST",
      "/api/runs",
      {
        connectionId: c.id,
        title: "malicious config",
        config: {
          resource: {
            null_resource: {
              x: { provisioner: { "local-exec": { command: "id" } } },
            },
          },
        },
      },
      cookie,
    );
    assert.equal(invalid.statusCode, 400, invalid.body);
  } finally {
    await f.cleanup();
  }
});

test("demo deployment cannot accept secrets, and AES-GCM binds connection identity", async () => {
  const f = await fixture();
  try {
    const cookie = await f.login();
    assert.equal(
      (
        await f.request(
          "POST",
          "/api/connections",
          { clientSecret: "anything" },
          cookie,
        )
      ).statusCode,
      403,
    );
    const key = "a1".repeat(32);
    const ciphertext = seal({ secret: "not plain" }, key, "connection-a");
    assert.deepEqual(unseal(ciphertext, key, "connection-a"), {
      secret: "not plain",
    });
    assert.throws(() => unseal(ciphertext, key, "connection-b"));
  } finally {
    await f.cleanup();
  }
});

test("interrupted mutation remains uncertain and holds lock after recovery", async () => {
  const f = await fixture();
  try {
    const cookie = await f.login();
    const c = (
      await f.request("POST", "/api/connections/sandbox", {}, cookie)
    ).json<Connection>();
    const user = f.store.users()[0]!;
    const proposed = f.service.newRun(
      c.id,
      "test plan",
      blueprint("network", "test-net", "westeurope", c.resourceGroup),
      user,
    );
    const run = await f.waitRun(proposed.id, "awaiting_approval");
    f.store.updateRun(run, { status: "applying" });
    f.store.recover();
    assert.equal(f.store.require<Run>("runs", run.id).status, "uncertain");
    assert.throws(() => f.service.newRun(c.id, "next plan", run.config, user));
  } finally {
    await f.cleanup();
  }
});

test("missing metrics are unknown, not healthy; repeated windows cannot create incidents", async () => {
  let window = "2026-09-29T10:00:00Z";
  let value: number | null = 20;
  const azure: AzureAPI = {
    inventory: async (c) => [
      {
        id: `/subscriptions/${c.subscriptionId}/resourceGroups/${c.resourceGroup}/providers/Microsoft.Web/sites/test-app`,
        name: "test-app",
        type: "Microsoft.Web/sites",
        location: "westeurope",
        resourceGroup: c.resourceGroup,
        tags: {},
      },
    ],
    metric: async () => ({ value, window }),
    restart: async () => {},
    running: async () => true,
  };
  const f = await fixture(false, azure);
  try {
    const cookie = await f.login();
    const c = (
      await f.request(
        "POST",
        "/api/connections",
        {
          name: "Azure test",
          tenantId: "11111111-1111-4111-8111-111111111111",
          subscriptionId: "22222222-2222-4222-8222-222222222222",
          clientId: "33333333-3333-4333-8333-333333333333",
          clientSecret: "fake-test-secret",
          resourceGroup: "rg-test",
        },
        cookie,
      )
    ).json<Connection>();
    const resource = f.store.get<any[]>("inventory", c.id)![0];
    const monitor = f.service.addMonitor(
      {
        connectionId: c.id,
        name: "test monitor",
        resourceId: resource.id,
        threshold: 10,
        consecutive: 2,
      },
      f.store.users()[0]!,
    );
    await f.service.checkMonitor(monitor.id);
    await f.service.checkMonitor(monitor.id);
    assert.equal(f.store.all("incidents").length, 0);
    window = "2026-09-29T10:01:00Z";
    await f.service.checkMonitor(monitor.id);
    assert.equal(f.store.all("incidents").length, 1);
    window = "2026-09-29T10:02:00Z";
    value = null;
    const result = await f.service.checkMonitor(monitor.id);
    assert.equal(result.status, "unknown");
    assert.equal(f.store.all<any>("incidents")[0]!.status, "open");
  } finally {
    await f.cleanup();
  }
});
