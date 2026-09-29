import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { settings } from "../server/config.js";
import { Azure, type AzureAPI } from "../server/azure.js";
import type {
  CloudResource,
  Connection,
  Credentials,
  Incident,
  Monitor,
  Run,
} from "../server/contracts.js";
import { id } from "../server/store.js";

const origin = "http://127.0.0.1:4310";
const credentials = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  subscriptionId: "22222222-2222-4222-8222-222222222222",
  clientId: "33333333-3333-4333-8333-333333333333",
  clientSecret: "test-only-placeholder",
  resourceGroup: "rg-security-test",
};
function resource(c: Credentials): CloudResource {
  return {
    id: `/subscriptions/${c.subscriptionId}/resourceGroups/${c.resourceGroup}/providers/Microsoft.Web/sites/test-app`,
    name: "test-app",
    type: "Microsoft.Web/sites",
    location: "westeurope",
    resourceGroup: c.resourceGroup,
    tags: {},
  };
}
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
function fakeAzure(overrides: Partial<AzureAPI> = {}): AzureAPI {
  return {
    inventory: async (c) => [resource(c)],
    metric: async () => ({ value: 0, window: new Date().toISOString() }),
    restart: async () => {},
    running: async () => true,
    ...overrides,
  };
}
async function fixture(azure: AzureAPI) {
  const dataDir = await mkdtemp(join(tmpdir(), "cloudstead-security-"));
  const config = settings({
    DATA_DIR: dataDir,
    APP_ORIGIN: origin,
    ENCRYPTION_KEY: "ab".repeat(32),
    ADMIN_EMAIL: "owner@example.test",
    ADMIN_PASSWORD: "correct horse battery staple",
  });
  const f = await createApp(config, { background: false, azure });
  let cookie = "";
  const post = (url: string, payload: unknown) =>
    f.app.inject({
      method: "POST",
      url,
      headers: { origin, "content-type": "application/json", cookie },
      payload: JSON.stringify(payload),
    });
  const login = await post("/api/login", {
    email: config.adminEmail,
    password: config.adminPassword,
  });
  assert.equal(login.statusCode, 200, login.body);
  cookie = `${login.cookies[0]!.name}=${login.cookies[0]!.value}`;
  async function connect() {
    const response = await post("/api/connections", {
      ...credentials,
      name: "Security test",
    });
    assert.equal(response.statusCode, 200, response.body);
    return response.json<Connection>();
  }
  async function monitor() {
    const c = await connect();
    const m = f.service.addMonitor(
      {
        connectionId: c.id,
        name: "Security monitor",
        resourceId: resource(credentials).id,
        threshold: 10,
        consecutive: 2,
      },
      f.store.users()[0]!,
    );
    return { c, m };
  }
  return {
    ...f,
    post,
    connect,
    monitor,
    cleanup: async () => {
      await f.app.close();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

test("concurrent API connections to the same case-insensitive Azure scope create only one workspace", async () => {
  const waiting = gate(),
    bothStarted = gate();
  let reads = 0;
  const f = await fixture(
    fakeAzure({
      inventory: async (c) => {
        if (++reads === 2) bothStarted.release();
        await waiting.promise;
        return [resource(c)];
      },
    }),
  );
  try {
    const first = f.post("/api/connections", {
      ...credentials,
      name: "First connection",
    });
    const second = f.post("/api/connections", {
      ...credentials,
      resourceGroup: credentials.resourceGroup.toUpperCase(),
      name: "Duplicate connection",
    });
    const requests = Promise.all([first, second]);
    await bothStarted.promise;
    waiting.release();
    const responses = await requests;
    assert.deepEqual(
      responses.map((response) => response.statusCode).sort(),
      [200, 409],
    );
    assert.equal(f.store.all("connections").length, 1);
    assert.equal(
      f.store.db.prepare("SELECT COUNT(*) AS total FROM secrets").get()!.total,
      1,
    );
    assert.equal(
      f.store.events().filter((event) => event.action === "connection.created")
        .length,
      1,
    );
  } finally {
    waiting.release();
    await f.cleanup();
  }
});

test("in-flight metric results and failures cannot reverse disable or repopulate a re-enabled monitor", async () => {
  let waiting = gate();
  let fail = false;
  const f = await fixture(
    fakeAzure({
      metric: async () => {
        await waiting.promise;
        if (fail) throw new Error("Test metric failure");
        return { value: 99, window: new Date().toISOString() };
      },
    }),
  );
  try {
    const { m } = await f.monitor();
    for (const scenario of [
      { reenable: false, fail: false },
      { reenable: true, fail: false },
      { reenable: true, fail: true },
    ]) {
      f.service.toggleMonitor(m.id, true, f.store.users()[0]!);
      waiting = gate();
      fail = scenario.fail;
      const check = f.service.checkMonitor(m.id);
      assert.equal(
        (await f.post(`/api/monitors/${m.id}/toggle`, { enabled: false }))
          .statusCode,
        200,
      );
      if (scenario.reenable)
        assert.equal(
          (await f.post(`/api/monitors/${m.id}/toggle`, { enabled: true }))
            .statusCode,
          200,
        );
      const beforeResponse = f.store.require<Monitor>("monitors", m.id);
      waiting.release();
      await check;
      assert.deepEqual(
        f.store.require<Monitor>("monitors", m.id),
        beforeResponse,
      );
      assert.equal(beforeResponse.enabled, scenario.reenable);
      assert.equal(beforeResponse.status, "unknown");
      assert.equal(beforeResponse.breaches, 0);
      assert.equal(f.store.all("incidents").length, 0);
    }
  } finally {
    waiting.release();
    await f.cleanup();
  }
});

test("queued restart revalidates evidence and approval before POST, blocks safely and releases its lock", async () => {
  let restarts = 0,
    window = 0;
  const f = await fixture(
    fakeAzure({
      metric: async () => ({ value: 20, window: String(++window) }),
      restart: async () => {
        restarts++;
      },
    }),
  );
  let waiting = gate();
  try {
    const { c, m } = await f.monitor();
    const actor = f.store.users()[0]!;
    for (const scenario of [
      "disabled",
      "resolved",
      "stale",
      "expired",
      "cooldown",
    ]) {
      await f.service.checkMonitor(m.id);
      await f.service.checkMonitor(m.id);
      const incident = f.store
        .all<Incident>("incidents")
        .find((i) => i.status === "open")!;
      const proposal = await f.post(
        `/api/incidents/${incident.id}/restart`,
        {},
      );
      assert.equal(proposal.statusCode, 200, proposal.body);
      const run = proposal.json<Run>();
      waiting = gate();
      // Hold the real worker at a deterministic scheduling boundary; the queued job and APIs are unchanged.
      (
        f.service as unknown as { enqueue(job: () => Promise<void>): void }
      ).enqueue(() => waiting.promise);
      const approval = await f.post(`/api/runs/${run.id}/approve`, {
        planHash: run.planHash,
      });
      assert.equal(approval.statusCode, 200, approval.body);
      if (scenario === "disabled") f.service.toggleMonitor(m.id, false, actor);
      if (scenario === "resolved")
        f.store.put("incidents", incident.id, {
          ...incident,
          status: "resolved",
        });
      if (scenario === "stale")
        f.store.put("monitors", m.id, {
          ...f.store.require<Monitor>("monitors", m.id),
          lastChecked: "2000-01-01T00:00:00Z",
        });
      if (scenario === "expired")
        f.store.updateRun(f.store.require<Run>("runs", run.id), {
          expiresAt: "2000-01-01T00:00:00Z",
        });
      let cooldownId: string | undefined;
      if (scenario === "cooldown") {
        cooldownId = id();
        f.store.put("runs", cooldownId, {
          ...run,
          id: cooldownId,
          status: "succeeded",
          updatedAt: new Date().toISOString(),
        });
      }
      waiting.release();
      for (
        let i = 0;
        i < 100 && f.store.require<Run>("runs", run.id).status === "applying";
        i++
      )
        await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(
        f.store.require<Run>("runs", run.id).status,
        "blocked",
        scenario,
      );
      assert.equal(restarts, 0, scenario);
      assert.equal(
        f.store.db
          .prepare("SELECT run_id FROM locks WHERE connection_id=?")
          .get(c.id),
        undefined,
        scenario,
      );
      assert.ok(
        f.store
          .events()
          .some(
            (event) =>
              event.action === "run.blocked" && event.target === run.id,
          ),
      );
      if (cooldownId)
        f.store.updateRun(f.store.require<Run>("runs", cooldownId), {
          updatedAt: "2000-01-01T00:00:00Z",
        });
      f.store.put("incidents", incident.id, {
        ...incident,
        status: "resolved",
      });
      f.service.toggleMonitor(m.id, true, actor);
    }
  } finally {
    waiting.release();
    await f.cleanup();
  }
});

test("Azure metrics require one complete current five-minute series before reporting a value", async (t) => {
  const azure = new Azure();
  t.mock.method(
    azure as unknown as { credential(): unknown },
    "credential",
    () => ({ getToken: async () => ({ token: "test-only-token" }) }),
  );
  type Point = { timeStamp: string; total: number | null };
  let transform: (points: Point[]) => unknown = (points) => [{ data: points }];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, "https://management.azure.com");
    const start = Date.parse(url.searchParams.get("timespan")!.split("/")[0]!);
    const points = Array.from({ length: 5 }, (_, index) => ({
      timeStamp: new Date(start + index * 60_000).toISOString(),
      total: index,
    }));
    return Response.json({
      value: [{ name: { value: "Http5xx" }, timeseries: transform(points) }],
    });
  });
  const rid = resource(credentials).id;
  assert.equal((await azure.metric(credentials, rid)).value, 10);
  const invalidSeries: Array<(points: Point[]) => unknown> = [
    (points) => [{ data: points.slice(1) }],
    (points) => [
      { data: [{ ...points[0], timeStamp: "2000-01-01T00:00:00Z" }] },
    ],
    (points) => [{ data: [...points.slice(0, 4), points[0]] }],
    (points) => [
      { data: [...points.slice(0, 4), { ...points[4], total: null }] },
    ],
    (points) => [
      { data: [...points.slice(0, 4), { ...points[4], total: -1 }] },
    ],
    (points) => [{ data: points }, { data: points }],
    () => [],
  ];
  for (const invalid of invalidSeries) {
    transform = invalid;
    assert.equal((await azure.metric(credentials, rid)).value, null);
  }
  transform = (points) => [
    { data: points.map((point) => ({ ...point, total: 0 })).reverse() },
  ];
  assert.equal((await azure.metric(credentials, rid)).value, 0);
});
