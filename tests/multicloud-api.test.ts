import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { settings } from "../server/config.js";
import { sandboxSnapshot } from "../server/compute.js";
import type {
  ComputeAPI,
  ComputeConnection,
  ComputeCredentials,
  ComputeSnapshot,
  Run,
} from "../server/contracts.js";
import { id, now } from "../server/store.js";

const origin = "http://127.0.0.1:4310";
const aws = {
  name: "AWS account",
  accountId: "123456789012",
  region: "us-east-1",
  accessKeyId: "AKIA1234567890123456",
  secretAccessKey: "test-secret-access-key-123456789",
};
const gcp = {
  name: "GCP project",
  projectId: "test-project",
  clientEmail: "reader@test-project.iam.gserviceaccount.com",
  privateKey: "test-private-key-".repeat(20),
};
async function fixture(demo = false) {
  const directory = await mkdtemp(join(tmpdir(), "cloudstead-multicloud-"));
  const calls: ComputeCredentials[] = [];
  let scan: ComputeAPI["scan"] = async (connection) =>
    sandboxSnapshot({ ...connection, simulated: true });
  const result = await createApp(
    settings({
      DEMO_MODE: String(demo),
      DATA_DIR: directory,
      APP_ORIGIN: origin,
      ENCRYPTION_KEY: "ab".repeat(32),
      ADMIN_EMAIL: "owner@example.test",
      ADMIN_PASSWORD: "correct horse battery staple",
    }),
    {
      background: false,
      compute: {
        scan: async (connection, credentials) => {
          calls.push(credentials);
          return scan(connection, credentials);
        },
      },
    },
  );
  function request(url: string, body?: unknown, cookie?: string) {
    return result.app.inject({
      method: body === undefined ? "GET" : "POST",
      url,
      headers: { origin, ...(cookie ? { cookie } : {}) },
      ...(body === undefined
        ? {}
        : { payload: body as Record<string, unknown> }),
    });
  }
  async function login(email = "owner@example.test") {
    const response = await request("/api/login", {
      email,
      password: "correct horse battery staple",
    });
    assert.equal(response.statusCode, 200, response.body);
    return `${response.cookies[0].name}=${response.cookies[0].value}`;
  }
  return {
    ...result,
    calls,
    request,
    login,
    setScan(fn: ComputeAPI["scan"]) {
      scan = fn;
    },
    cleanup: async () => {
      await result.app.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test("foreign connections require owner, persist encrypted secrets, refresh and reject duplicate scopes", async () => {
  const f = await fixture();
  try {
    const owner = await f.login();
    for (const role of ["operator", "viewer"]) {
      const email = `${role}@example.test`;
      assert.equal(
        (
          await f.request(
            "/api/users",
            { email, role, password: "correct horse battery staple" },
            owner,
          )
        ).statusCode,
        200,
      );
      const cookie = await f.login(email);
      assert.equal(
        (await f.request("/api/connections/aws", aws, cookie)).statusCode,
        403,
      );
    }
    assert.equal(
      (await f.request("/api/connections/aws", aws)).statusCode,
      401,
    );
    for (const [provider, input] of [
      ["aws", aws],
      ["gcp", gcp],
    ] as const) {
      const created = await f.request(
        `/api/connections/${provider}`,
        input,
        owner,
      );
      assert.equal(created.statusCode, 200, created.body);
      const connection = created.json<ComputeConnection>();
      assert.equal(connection.mode, provider);
      const secret = provider === "aws" ? aws.secretAccessKey : gcp.privateKey;
      assert.ok(!created.body.includes(secret));
      const persisted = f.store.db
        .prepare("SELECT ciphertext FROM secrets WHERE id=?")
        .get(connection.id) as { ciphertext: string };
      assert.ok(!persisted.ciphertext.includes(secret));
      assert.equal(
        f.store.computeCredentials(connection.id).provider,
        provider,
      );
      const report = await f.request(
        `/api/connections/${connection.id}/discovery`,
        {},
        owner,
      );
      assert.equal(report.statusCode, 200, report.body);
      assert.equal(report.json().mode, provider);
      assert.ok(!report.body.includes(secret));
      assert.equal(
        (await f.request(`/api/connections/${provider}`, input, owner))
          .statusCode,
        409,
      );
      const viewer = await f.login("viewer@example.test");
      assert.equal(
        (
          await f.request(
            `/api/connections/${connection.id}/cloud-credentials`,
            {},
            viewer,
          )
        ).statusCode,
        403,
      );
      assert.equal(
        (await f.request(`/api/connections/${connection.id}/sync`, {}, viewer))
          .statusCode,
        403,
      );
    }
    const response = await f.request("/api/overview", undefined, owner);
    assert.ok(!response.body.includes(aws.accessKeyId));
    assert.ok(!JSON.stringify(f.store.events()).includes(gcp.privateKey));
  } finally {
    await f.cleanup();
  }
});

test("demo refuses real credentials and every provider sample stays explicitly simulated", async () => {
  const f = await fixture(true);
  try {
    const owner = await f.login();
    for (const [provider, input] of [
      ["aws", aws],
      ["gcp", gcp],
    ] as const) {
      assert.equal(
        (await f.request(`/api/connections/${provider}`, input, owner))
          .statusCode,
        403,
      );
      const response = await f.request(
        "/api/connections/sandbox",
        { provider },
        owner,
      );
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().simulated, true);
      const report = await f.request(
        `/api/connections/${response.json().id}/discovery`,
        {},
        owner,
      );
      assert.equal(report.statusCode, 200, report.body);
      assert.equal(report.json().simulated, true);
    }
    assert.equal(f.calls.length, 0);
    assert.equal(
      f.store.db.prepare("SELECT count(*) AS count FROM secrets").get()?.count,
      0,
    );
  } finally {
    await f.cleanup();
  }
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

test("credential replacement excludes concurrent reads and preserves old secrets and evidence on failure", async () => {
  const f = await fixture();
  try {
    const owner = await f.login();
    const created = await f.request("/api/connections/aws", aws, owner);
    const connection = created.json<ComputeConnection>();
    const before = f.store.get("cloudSnapshots", connection.id);
    const originalCredentials = f.store.computeCredentials(connection.id);
    const pending = deferred<ComputeSnapshot>();
    const entered = deferred<void>();
    f.setScan(async () => {
      entered.resolve();
      return pending.promise;
    });
    const actor = f.store.users()[0];
    const rotating = f.service.rotateCloudCredentials(
      connection.id,
      {
        accessKeyId: aws.accessKeyId,
        secretAccessKey: "replacement-secret-that-must-not-leak",
      },
      actor,
    );
    await entered.promise;
    await assert.rejects(
      f.service.sync(connection.id, actor.email),
      /already running/,
    );
    await assert.rejects(
      f.service.rotateCloudCredentials(
        connection.id,
        { accessKeyId: aws.accessKeyId, secretAccessKey: aws.secretAccessKey },
        actor,
      ),
      /already running/,
    );
    pending.reject(
      new Error("provider denied replacement-secret-that-must-not-leak"),
    );
    await assert.rejects(rotating);
    assert.deepEqual(
      f.store.computeCredentials(connection.id),
      originalCredentials,
    );
    assert.deepEqual(f.store.get("cloudSnapshots", connection.id), before);
    f.setScan(async () => {
      throw new Error(
        "Resource provider SDK error test-secret-access-key-123456789",
      );
    });
    const failed = await f.request(
      `/api/connections/${connection.id}/sync`,
      {},
      owner,
    );
    assert.equal(failed.statusCode, 500);
    assert.ok(!failed.body.includes(aws.secretAccessKey));
    assert.deepEqual(f.store.get("cloudSnapshots", connection.id), before);
    assert.ok(
      !JSON.stringify(f.store.get("connections", connection.id)).includes(
        aws.secretAccessKey,
      ),
    );
    f.setScan(async (c) => sandboxSnapshot({ ...c, simulated: true }));
    const replaced = await f.request(
      `/api/connections/${connection.id}/cloud-credentials`,
      {
        accessKeyId: aws.accessKeyId,
        secretAccessKey: "replacement-secret-valid-123456789",
      },
      owner,
    );
    assert.equal(replaced.statusCode, 200, replaced.body);
    assert.equal(
      (f.store.computeCredentials(connection.id) as { secretAccessKey: string })
        .secretAccessKey,
      "replacement-secret-valid-123456789",
    );
  } finally {
    await f.cleanup();
  }
});

test("simultaneous connect operations cannot persist duplicate scopes", async () => {
  const f = await fixture();
  try {
    let count = 0;
    const ready = deferred<void>();
    const resume = deferred<void>();
    f.setScan(async (connection) => {
      if (++count === 2) ready.resolve();
      await resume.promise;
      return sandboxSnapshot({ ...connection, simulated: true });
    });
    const actor = f.store.users()[0];
    const first = f.service.connectCloud("aws", aws, actor);
    const second = f.service.connectCloud("aws", aws, actor);
    await ready.promise;
    resume.resolve();
    const results = await Promise.allSettled([first, second]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(f.store.all("connections").length, 1);
    assert.equal(
      f.store.db.prepare("SELECT count(*) AS count FROM secrets").get()?.count,
      1,
    );
  } finally {
    await f.cleanup();
  }
});

test("foreign scopes reject Azure writes, missions, monitoring and forged saved-run execution", async () => {
  const f = await fixture(true);
  try {
    const owner = await f.login();
    const actor = f.store.users()[0];
    for (const provider of ["aws", "gcp"] as const) {
      const connection = f.service.cloudSandbox(actor, provider);
      const requests: Array<[string, unknown]> = [
        [
          "/api/runs",
          {
            connectionId: connection.id,
            title: "Denied plan",
            config: { resource: {} },
          },
        ],
        [
          "/api/agent",
          { connectionId: connection.id, prompt: "create storage" },
        ],
        [
          "/api/missions/review",
          {
            connectionId: connection.id,
            title: "Denied review",
            config: { resource: {} },
          },
        ],
        [
          "/api/missions/webapp",
          {
            connectionId: connection.id,
            name: "denied",
            environment: "dev",
            location: "westeurope",
            runtime: "node22",
            owner: "test",
            database: "none",
          },
        ],
        [
          "/api/monitors",
          {
            connectionId: connection.id,
            name: "Denied monitor",
            resourceId: "foreign",
            threshold: 10,
            consecutive: 2,
          },
        ],
      ];
      for (const [url, body] of requests) {
        const response = await f.request(url, body, owner);
        assert.equal(response.statusCode, 400, `${url}: ${response.body}`);
        assert.match(response.body, /read-only/);
      }
      assert.equal(f.store.all("runs").length, 0);
      assert.equal(f.store.all("missions").length, 0);
      const inspect = await f.request(
        "/api/agent",
        { connectionId: connection.id, prompt: "inspect resources" },
        owner,
      );
      assert.equal(inspect.statusCode, 200, inspect.body);
      const forged: Run = {
        id: id(),
        connectionId: connection.id,
        title: "Forged",
        kind: "terraform",
        agent: "test",
        status: "awaiting_approval",
        config: { resource: {} },
        changes: [],
        summary: "",
        planHash: "a".repeat(64),
        createdAt: now(),
        updatedAt: now(),
        expiresAt: new Date(Date.now() + 60000).toISOString(),
        requestedBy: actor.email,
        approvedBy: null,
        resourceId: null,
        incidentId: null,
        error: null,
      };
      f.store.put("runs", forged.id, forged);
      assert.equal(
        (
          await f.request(
            `/api/runs/${forged.id}/approve`,
            { planHash: forged.planHash },
            owner,
          )
        ).statusCode,
        400,
      );
      assert.equal(
        (await f.request(`/api/runs/${forged.id}/config`, undefined, owner))
          .statusCode,
        400,
      );
      // Exercise the worker boundary even if a persisted run bypasses the public route.
      const worker = f.service as unknown as {
        applyRun(runId: string): Promise<void>;
        planRun(runId: string): Promise<void>;
      };
      await worker.applyRun(forged.id);
      assert.equal(f.store.require<Run>("runs", forged.id).status, "blocked");
      assert.equal(f.store.get("configs", connection.id), undefined);
      await worker.planRun(forged.id);
      assert.equal(f.store.require<Run>("runs", forged.id).status, "failed");
      f.store.db.prepare("DELETE FROM records WHERE collection='runs'").run();
    }
  } finally {
    await f.cleanup();
  }
});

test("persisted foreign monitors, incidents and missions cannot bypass capability checks", async () => {
  const f = await fixture(true);
  try {
    const owner = await f.login();
    const actor = f.store.users()[0];
    const connection = f.service.cloudSandbox(actor, "gcp");
    const monitor = {
      id: id(),
      connectionId: connection.id,
      name: "Forged monitor",
      resourceId: "foreign",
      enabled: true,
      status: "alerting",
      lastChecked: now(),
      metric: "Http5xx",
      threshold: 1,
      consecutive: 2,
      breaches: 2,
      lastValue: 5,
      error: null,
    };
    const incident = {
      id: id(),
      monitorId: monitor.id,
      connectionId: connection.id,
      title: "Forged",
      status: "open",
      evidence: "forged",
      createdAt: now(),
      resolvedAt: null,
      runId: null,
    };
    f.store.put("monitors", monitor.id, monitor);
    f.store.put("incidents", incident.id, incident);
    for (const [url, payload] of [
      [`/api/monitors/${monitor.id}/check`, {}],
      [`/api/monitors/${monitor.id}/simulate`, {}],
      [`/api/monitors/${monitor.id}/toggle`, { enabled: false }],
      [`/api/incidents/${incident.id}/restart`, {}],
    ] as const) {
      const response = await f.request(url, payload, owner);
      assert.equal(response.statusCode, 400, response.body);
      assert.match(response.body, /read-only/);
    }
    assert.deepEqual(f.store.get("monitors", monitor.id), monitor);
    const mission = {
      id: id(),
      connectionId: connection.id,
      config: { resource: {} },
      status: "ready",
      runId: null,
      steps: [],
    };
    f.store.put("missions", mission.id, mission);
    for (const action of ["plan", "config", "devops"]) {
      const response = await f.request(
        `/api/missions/${mission.id}/${action}`,
        action === "plan" ? {} : undefined,
        owner,
      );
      assert.equal(response.statusCode, 400, response.body);
      assert.match(response.body, /read-only/);
    }
    assert.equal(f.store.all("runs").length, 0);
  } finally {
    await f.cleanup();
  }
});

test("partial compute refresh persists explicit coverage and an unknown audit finding", async () => {
  const f = await fixture();
  try {
    const owner = await f.login();
    const created = await f.request("/api/connections/aws", aws, owner);
    const connection = created.json<ComputeConnection>();
    f.setScan(async (c) => {
      const sample = sandboxSnapshot({ ...c, simulated: true });
      return {
        ...sample,
        resources: sample.resources.slice(0, 1),
        findings: [],
        coverage: {
          status: "partial",
          truncated: false,
          warnings: ["Security groups could not be read."],
          services: [
            { name: "EC2 instances", status: "complete", count: 1 },
            { name: "EC2 security groups", status: "unavailable", count: 0 },
          ],
        },
      };
    });
    const response = await f.request(
      `/api/connections/${connection.id}/discovery`,
      {},
      owner,
    );
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().summary.resourceCount, 1);
    assert.equal(response.json().summary.unknown, 1);
    assert.equal(response.json().simulated, false);
    assert.match(
      f.store.require<ComputeConnection>("connections", connection.id).error ||
        "",
      /partial/,
    );
    assert.equal(
      f.store.require<ComputeSnapshot>("cloudSnapshots", connection.id).coverage
        .status,
      "partial",
    );
  } finally {
    await f.cleanup();
  }
});
