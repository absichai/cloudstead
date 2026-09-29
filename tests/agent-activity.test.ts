import { test } from "node:test";
import assert from "node:assert/strict";
import { agentActivity } from "../src/agent-activity.js";
import type { Overview } from "../src/api.js";
import type { Run } from "../server/contracts.js";

test("agent activity follows actual ownership, shared execution, connection scope and unresolved work", () => {
  const run = (
    id: string,
    connectionId: string,
    agent: string,
    kind: Run["kind"],
    status: Run["status"],
  ): Run => ({
    id,
    connectionId,
    agent,
    kind,
    status,
    title: id,
    config: null,
    changes: [],
    summary: "",
    planHash: null,
    createdAt: "2026-09-29T00:00:00Z",
    updatedAt: "2026-09-29T00:00:00Z",
    expiresAt: null,
    requestedBy: "owner",
    approvedBy: null,
    resourceId: null,
    incidentId: null,
    error: null,
  });
  const data: Overview = {
    connections: [
      {
        id: "a",
        name: "A",
        mode: "sandbox",
        resourceGroup: "rg-a",
        error: null,
        tenantId: "",
        subscriptionId: "",
        clientId: "",
        createdAt: "",
        lastSync: null,
      },
    ],
    runs: [
      run("new", "a", "Provisioner", "terraform", "succeeded"),
      run("old", "a", "Provisioner", "terraform", "failed"),
      run(
        "import",
        "a",
        "Terraform operator",
        "terraform",
        "awaiting_approval",
      ),
      run("restart", "a", "Watch agent", "restart", "succeeded"),
      run("other", "b", "Provisioner", "terraform", "applying"),
    ],
    monitors: [],
    incidents: [],
    resources: [],
    user: { id: "owner", email: "owner@example.test", role: "owner" },
    modelConfigured: false,
    workspaceName: "Test",
    audit: [
      {
        id: 1,
        actor: "worker",
        action: "run.succeeded",
        target: "new",
        detail: "",
        createdAt: "",
      },
      {
        id: 2,
        actor: "worker",
        action: "run.succeeded",
        target: "other",
        detail: "",
        createdAt: "",
      },
      {
        id: 3,
        actor: "owner",
        action: "agent.intent_interpreted",
        target: "a",
        detail: "",
        createdAt: "",
      },
    ],
  };
  assert.deepEqual(
    agentActivity(data, "a", "provisioner").runs.map((r) => r.id),
    ["new", "old"],
  );
  assert.deepEqual(
    agentActivity(data, "a", "terraform").runs.map((r) => r.id),
    ["new", "old", "import"],
  );
  assert.deepEqual(
    agentActivity(data, "a", "watch").runs.map((r) => r.id),
    ["restart"],
  );
  assert.deepEqual(
    agentActivity(data, "a", "provisioner").audit.map((e) => e.id),
    [1, 3],
  );
  assert.equal(agentActivity(data, "a", "provisioner").status, "ready");
  assert.equal(agentActivity(data, "a", "terraform").status, "approval");
  assert.equal(agentActivity(data, "a", "watch").status, "idle");
  assert.equal(
    agentActivity(data, "missing", "provisioner").status,
    "disconnected",
  );
  data.runs[1].status = "uncertain";
  assert.equal(agentActivity(data, "a", "provisioner").status, "attention");
  data.connections[0].error = "Expired identity";
  assert.equal(agentActivity(data, "a", "watch").status, "attention");
});
