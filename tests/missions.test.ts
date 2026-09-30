import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { createApp } from "../server/app.js";
import { settings } from "../server/config.js";
import type { Mission } from "../server/mission-contracts.js";
import type { Run } from "../server/contracts.js";

const origin = "http://127.0.0.1:4310";
test("audit → architect → reviewer → saved plan → explicit apply, role boundaries and portable CI review", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cloudstead-missions-"));
  const { app, store } = await createApp(
    settings({
      DEMO_MODE: "true",
      DATA_DIR: directory,
      APP_ORIGIN: origin,
      ADMIN_EMAIL: "owner@example.test",
      ADMIN_PASSWORD: "test-only-password-long",
    }),
    { background: false },
  );
  let cookie = "";
  const request = (
    method: "GET" | "POST",
    url: string,
    payload?: unknown,
    originValue = origin,
  ) =>
    app.inject({
      method,
      url,
      headers: {
        origin: originValue,
        "content-type": "application/json",
        cookie,
      },
      ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
    });
  try {
    assert.equal((await request("GET", "/api/missions")).statusCode, 401);
    const login = await request("POST", "/api/login", {
      email: "owner@example.test",
      password: "test-only-password-long",
    });
    cookie = `${login.cookies[0].name}=${login.cookies[0].value}`;
    const connection = (
      await request("POST", "/api/connections/sandbox", {
        name: "Mission sandbox",
      })
    ).json();
    const connectionId = connection.id;
    const discovered = await request(
      "POST",
      `/api/connections/${connectionId}/discovery`,
      {},
    );
    assert.equal(discovered.statusCode, 200, discovered.body);
    assert.equal(discovered.json().mode, "sandbox");
    assert.equal(discovered.json().summary.resourceCount, 6);
    assert.equal(discovered.json().findings[0].status, "finding");
    assert.equal(discovered.json().findings[0].severity, "high");
    assert.equal(
      (
        await request("GET", `/api/connections/${connectionId}/discovery`)
      ).json().id,
      discovered.json().id,
    );
    assert.equal(
      (
        await request("POST", "/api/discovery/azure", {
          tenantId: connection.tenantId,
          clientId: connection.clientId,
          clientSecret: "never-persist-me",
        })
      ).statusCode,
      403,
    );
    const input = {
      connectionId,
      name: "mission-app",
      environment: "dev",
      location: "westeurope",
      runtime: "node22",
      owner: "platform-team",
      database: "none",
    };
    assert.equal(
      (
        await request(
          "POST",
          "/api/missions/webapp",
          input,
          "https://evil.example",
        )
      ).statusCode,
      403,
    );
    const created = await request("POST", "/api/missions/webapp", input);
    assert.equal(created.statusCode, 200, created.body);
    const mission = created.json<Mission>();
    assert.equal(mission.status, "ready");
    assert.equal(mission.review.resourceCount, 2);
    assert.equal(mission.runId, null);
    assert.equal(store.all("runs").length, 0);
    assert.deepEqual(
      mission.steps.map((step) => step.agent),
      ["Architect", "Reviewer", "Terraform operator"],
    );
    const pkg = (
      await request("GET", `/api/missions/${mission.id}/devops`)
    ).json();
    assert.ok(
      pkg.files
        .find((file: { path: string }) => file.path === "CLOUDSTEAD-REVIEW.md")
        .content.includes("\n\nPolicy"),
    );
    for (const file of pkg.files as Array<{ path: string; content: string }>) {
      const target = join(directory, "package", file.path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.content);
    }
    const review = spawnSync(
      process.execPath,
      [
        ".cloudstead/review.mjs",
        "infrastructure/main.tf.json",
        connection.resourceGroup,
      ],
      {
        cwd: join(directory, "package"),
        encoding: "utf8",
        env: { PATH: process.env.PATH },
      },
    );
    assert.equal(review.status, 0, review.stderr);
    assert.equal(JSON.parse(review.stdout).verdict, "ready");
    const unsafe = {
      resource: {
        null_resource: {
          attack: {
            provisioner: { "local-exec": { command: "SECRET-DO-NOT-RETAIN" } },
          },
        },
      },
    };
    const blocked = (
      await request("POST", "/api/missions/review", {
        connectionId,
        title: "Unsafe executable config",
        config: unsafe,
      })
    ).json<Mission>();
    assert.equal(blocked.status, "blocked");
    assert.equal(blocked.config, null);
    assert.ok(
      !JSON.stringify(store.all("missions")).includes("SECRET-DO-NOT-RETAIN"),
    );
    assert.equal(
      (await request("POST", `/api/missions/${blocked.id}/plan`, {}))
        .statusCode,
      409,
    );
    assert.equal(
      (await request("GET", `/api/missions/${blocked.id}/devops`)).statusCode,
      409,
    );
    await writeFile(
      join(directory, "package/infrastructure/main.tf.json"),
      JSON.stringify(unsafe),
    );
    const refused = spawnSync(
      process.execPath,
      [
        ".cloudstead/review.mjs",
        "infrastructure/main.tf.json",
        connection.resourceGroup,
      ],
      { cwd: join(directory, "package"), encoding: "utf8" },
    );
    assert.equal(refused.status, 1);
    assert.ok(!refused.stdout.includes("SECRET-DO-NOT-RETAIN"));
    const staleMission = (
      await request("POST", "/api/missions/webapp", {
        ...input,
        name: "later-app",
      })
    ).json<Mission>();
    const planned = await request(
      "POST",
      `/api/missions/${mission.id}/plan`,
      {},
    );
    assert.equal(planned.statusCode, 200, planned.body);
    const runId = planned.json().id;
    assert.equal(
      (await request("POST", `/api/missions/${mission.id}/plan`, {})).json().id,
      runId,
    );
    assert.equal(store.all("runs").length, 1);
    const run = store.require<Run>("runs", runId);
    assert.equal(run.status, "awaiting_approval");
    assert.equal(run.missionId, mission.id);
    assert.equal(
      (await request("GET", `/api/missions/${mission.id}`)).json().steps[2]
        .status,
      "waiting",
    );
    const approval = await request("POST", `/api/runs/${runId}/approve`, {
      planHash: run.planHash,
    });
    assert.equal(approval.statusCode, 200, approval.body);
    for (
      let attempt = 0;
      attempt < 100 && store.require<Run>("runs", runId).status !== "succeeded";
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(store.require<Run>("runs", runId).status, "succeeded");
    const inventory = (
      await request("GET", `/api/resources?connectionId=${connectionId}`)
    ).json();
    assert.ok(
      inventory.some(
        (resource: { name: string; type: string }) =>
          resource.name === "mission-app-dev" &&
          resource.type === "Microsoft.Web/sites",
      ),
    );
    assert.ok(
      inventory.some(
        (resource: { name: string; type: string }) =>
          resource.name === "asp-mission-app-dev" &&
          resource.type === "Microsoft.Web/serverfarms",
      ),
    );
    assert.equal(
      (await request("POST", `/api/missions/${staleMission.id}/plan`, {}))
        .statusCode,
      409,
    );
    assert.equal(
      (await request("POST", `/api/missions/${mission.id}/plan`, {})).json().id,
      runId,
    );
    // A readonly viewer can inspect reports but cannot trigger scans or mission changes.
    await request("POST", "/api/users", {
      email: "viewer@example.test",
      password: "test-only-password-long",
      role: "viewer",
    });
    const viewer = await request("POST", "/api/login", {
      email: "viewer@example.test",
      password: "test-only-password-long",
    });
    cookie = `${viewer.cookies[0].name}=${viewer.cookies[0].value}`;
    assert.equal((await request("GET", "/api/missions")).statusCode, 200);
    assert.equal(
      (await request("POST", "/api/missions/webapp", input)).statusCode,
      403,
    );
    assert.equal(
      (await request("POST", `/api/missions/${mission.id}/plan`, {}))
        .statusCode,
      403,
    );
    assert.equal(
      (await request("POST", `/api/connections/${connectionId}/discovery`, {}))
        .statusCode,
      403,
    );
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
