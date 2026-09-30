import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Azure, type AzureAPI } from "../server/azure.js";
import { auditConnection, type ResourceEvidence } from "../server/discovery.js";
import type {
  CloudResource,
  Connection,
  Credentials,
  Monitor,
} from "../server/contracts.js";

const credentials: Credentials = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  clientId: "33333333-3333-4333-8333-333333333333",
  clientSecret: "discovery-secret-never-return",
  subscriptionId: "22222222-2222-4222-8222-222222222222",
  resourceGroup: "rg-test",
};
const secondId = "44444444-4444-4444-8444-444444444444";
const scope = `/subscriptions/${credentials.subscriptionId}/resourceGroups/rg-test`;
const subscription = {
  id: `/subscriptions/${credentials.subscriptionId}`,
  subscriptionId: credentials.subscriptionId,
  displayName: "Customer test",
  state: "Enabled",
};
const group = { id: scope, name: "rg-test", location: "westeurope" };
const connection: Connection = {
  id: "55555555-5555-4555-8555-555555555555",
  name: "Customer test",
  mode: "azure",
  tenantId: credentials.tenantId,
  clientId: credentials.clientId,
  subscriptionId: credentials.subscriptionId,
  resourceGroup: credentials.resourceGroup,
  createdAt: new Date().toISOString(),
  lastSync: new Date().toISOString(),
  error: null,
};
function resource(type: string, name = "test-resource"): CloudResource {
  return {
    id: `${scope}/providers/${type}/${name}`,
    name,
    type,
    location: "westeurope",
    resourceGroup: "rg-test",
    tags: {},
  };
}
function azureMock(t: TestContext) {
  const azure = new Azure();
  t.mock.method(
    azure as unknown as { credential(): unknown },
    "credential",
    () => ({ getToken: async () => ({ token: "test-access-token" }) }),
  );
  return azure;
}
const evidence = (
  properties: ResourceEvidence["properties"],
  status: ResourceEvidence["status"] = "available",
): ResourceEvidence => ({
  status,
  source: "azure-arm",
  observedAt: new Date().toISOString(),
  properties,
  warnings: [],
});
const api = (read: NonNullable<AzureAPI["resourceEvidence"]>): AzureAPI => ({
  resourceEvidence: read,
  inventory: async () => [],
  metric: async () => ({ value: null, window: "" }),
  restart: async () => {
    throw new Error("No mutations in audit");
  },
  running: async () => false,
});

test("access discovery lists only returned subscriptions/groups and handles scoped denial honestly", async (t) => {
  const azure = azureMock(t);
  const methods: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, options?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      assert.equal(url.origin, "https://management.azure.com");
      assert.equal(options?.redirect, "error");
      methods.push(options?.method || "GET");
      if (url.pathname === "/subscriptions")
        return Response.json({
          value: [
            subscription,
            {
              ...subscription,
              id: `/subscriptions/${secondId}`,
              subscriptionId: secondId,
            },
          ],
          clientSecret: credentials.clientSecret,
        });
      if (url.pathname.includes(secondId))
        return Response.json(
          { error: { message: credentials.clientSecret } },
          { status: 403 },
        );
      if (url.searchParams.has("$skiptoken"))
        return Response.json({
          value: [{ ...group, id: `${scope}-two`, name: "rg-test-two" }],
        });
      return Response.json({
        value: [group],
        nextLink: `https://management.azure.com/subscriptions/${credentials.subscriptionId}/resourcegroups?api-version=2021-04-01&$skiptoken=next`,
      });
    },
  );
  const result = await azure.discoverAccess(credentials);
  assert.equal(result.subscriptions.length, 2);
  assert.equal(result.subscriptions[0]!.resourceGroups.length, 2);
  assert.equal(result.subscriptions[1]!.resourceGroupsStatus, "unavailable");
  assert.equal(result.coverage.resourceGroups, "partial");
  assert.equal(result.coverage.subscriptions, "complete");
  assert.equal(result.coverage.scope, "accessible-only");
  assert.ok(methods.every((m) => m === "GET"));
  assert.ok(!JSON.stringify(result).includes(credentials.clientSecret));
  assert.match(result.warnings[0]!, /not proof/);
});

test("discovery never follows malformed, foreign-provider or foreign-subscription pagination URLs", async (t) => {
  const azure = azureMock(t);
  let next: unknown;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    calls++;
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === "/subscriptions")
      return Response.json({ value: [subscription] });
    return Response.json({ value: [group], nextLink: next });
  });
  for (const candidate of [
    "https://attacker.example/collect",
    "https://management.azure.com@attacker.example/collect",
    "https://user:password@management.azure.com/subscriptions?api-version=2022-12-01",
    `https://management.azure.com/subscriptions/${credentials.subscriptionId}/providers/Microsoft.Authorization/roleAssignments?api-version=2021-04-01`,
    `https://management.azure.com/subscriptions/${secondId}/resourcegroups?api-version=2021-04-01`,
    `https://management.azure.com/subscriptions/${credentials.subscriptionId}/resourcegroups?api-version=2021-04-01#$skiptoken=next`,
    `https://management.azure.com/subscriptions/${credentials.subscriptionId}/resourcegroups?api-version=2021-04-01&$filter=secret`,
    { invalid: true },
    "https://[bad",
    "/subscriptions\u0000",
  ]) {
    next = candidate;
    calls = 0;
    const result = await azure.discoverAccess(credentials);
    assert.equal(result.coverage.resourceGroups, "partial");
    assert.equal(result.coverage.resourceGroupsReturned, 1);
    assert.equal(calls, 2);
  }
});

test("discovery rejects cross-scope returned IDs, reports unavailable auth and enforces caps", async (t) => {
  const azure = azureMock(t);
  let scenario = "invalid";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    calls++;
    const url = new URL(input instanceof Request ? input.url : input);
    if (scenario === "denied")
      return new Response(credentials.clientSecret, { status: 403 });
    if (url.pathname === "/subscriptions")
      return Response.json({
        value:
          scenario === "cap"
            ? Array.from({ length: 30 }, (_, i) => ({
                ...subscription,
                id: undefined,
                subscriptionId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
              }))
            : [
                subscription,
                { ...subscription, id: `/subscriptions/${secondId}` },
              ],
      });
    if (scenario === "cap")
      return Response.json({
        value: Array.from({ length: 250 }, (_, i) => ({
          ...group,
          id: `${url.pathname.replace(/\/resourcegroups$/, "")}/resourceGroups/group${i}`,
          name: `group${i}`,
        })),
      });
    return Response.json({
      value: [
        group,
        {
          ...group,
          id: group.id.replace(credentials.subscriptionId, secondId),
        },
        { ...group, name: "../escape" },
      ],
    });
  });
  const invalid = await azure.discoverAccess(credentials);
  assert.equal(invalid.subscriptions.length, 1);
  assert.equal(invalid.coverage.subscriptions, "partial");
  assert.equal(invalid.coverage.resourceGroupsReturned, 1);
  assert.equal(invalid.coverage.resourceGroups, "partial");
  scenario = "denied";
  const denied = await azure.discoverAccess(credentials);
  assert.equal(denied.coverage.subscriptions, "unavailable");
  assert.equal(denied.subscriptions.length, 0);
  assert.ok(!JSON.stringify(denied).includes(credentials.clientSecret));
  scenario = "cap";
  calls = 0;
  const capped = await azure.discoverAccess(credentials);
  assert.equal(capped.subscriptions.length, 25);
  assert.equal(capped.coverage.resourceGroupsReturned, 500);
  assert.equal(capped.coverage.subscriptions, "partial");
  assert.equal(capped.coverage.resourceGroups, "partial");
  assert.equal(calls, 4);
});

test("resource detail reads are fixed scoped GETs and never return app settings or secrets", async (t) => {
  const azure = azureMock(t);
  const web = resource("Microsoft.Web/sites", "test-app");
  let denyConfig = false;
  const paths: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, options?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      paths.push(url.pathname);
      assert.equal(options?.method, "GET");
      assert.equal(url.searchParams.get("api-version"), "2024-11-01");
      if (url.pathname.endsWith("/config/web"))
        return denyConfig
          ? new Response(credentials.clientSecret, { status: 403 })
          : Response.json({
              id: url.pathname,
              properties: {
                minTlsVersion: "1.2",
                appSettings: [
                  { name: "PASSWORD", value: credentials.clientSecret },
                ],
                connectionStrings: [credentials.clientSecret],
              },
            });
      return Response.json({
        id: web.id,
        properties: {
          httpsOnly: true,
          publishingPassword: credentials.clientSecret,
        },
      });
    },
  );
  const result = await azure.resourceEvidence(credentials, web);
  assert.deepEqual(result.properties, {
    httpsOnly: true,
    minTlsVersion: "1.2",
  });
  assert.equal(result.status, "available");
  assert.ok(!JSON.stringify(result).includes(credentials.clientSecret));
  assert.deepEqual(paths, [web.id, `${web.id}/config/web`]);
  denyConfig = true;
  const partial = await azure.resourceEvidence(credentials, web);
  assert.equal(partial.status, "partial");
  assert.deepEqual(partial.properties, { httpsOnly: true });
  const count = paths.length;
  await assert.rejects(
    azure.resourceEvidence(credentials, {
      ...web,
      id: web.id.replace("rg-test", "other-group"),
    }),
    /outside/,
  );
  await assert.rejects(
    azure.resourceEvidence(credentials, {
      ...web,
      type: "Microsoft.Storage/storageAccounts",
    }),
    /does not match/,
  );
  assert.equal(paths.length, count);
});

test("malformed detail responses and missing properties remain unknown, including denied access", async (t) => {
  const azure = azureMock(t);
  const storage = resource("Microsoft.Storage/storageAccounts", "storetest");
  let scenario = "id";
  t.mock.method(globalThis, "fetch", async () =>
    scenario === "denied"
      ? new Response(credentials.clientSecret, { status: 403 })
      : scenario === "json"
        ? new Response("not json")
        : scenario === "empty"
          ? Response.json({ id: storage.id, properties: {} })
          : Response.json({
              id: storage.id.replace("rg-test", "other"),
              properties: { supportsHttpsTrafficOnly: true },
            }),
  );
  assert.equal(
    (await azure.resourceEvidence(credentials, storage)).status,
    "unavailable",
  );
  scenario = "denied";
  assert.equal(
    (await azure.resourceEvidence(credentials, storage)).status,
    "denied",
  );
  scenario = "json";
  assert.equal(
    (await azure.resourceEvidence(credentials, storage)).status,
    "unavailable",
  );
  scenario = "empty";
  const report = await auditConnection(
    azure,
    credentials,
    connection,
    [storage],
    [],
  );
  assert.equal(
    report.findings.filter(
      (f) => f.category === "security" && f.status === "passed",
    ).length,
    0,
  );
  assert.equal(
    report.findings.filter(
      (f) => f.category === "security" && f.status === "unknown",
    ).length,
    5,
  );
});

test("audit classifies actual security flags and distinguishes public network from public data", async () => {
  const web = resource("Microsoft.Web/sites", "app");
  const storage = resource("Microsoft.Storage/storageAccounts", "store");
  const vault = resource("Microsoft.KeyVault/vaults", "vault");
  const report = await auditConnection(
    api(async (_c, r) =>
      evidence(
        r.id === web.id
          ? { httpsOnly: false, minTlsVersion: "1.0" }
          : r.id === storage.id
            ? {
                supportsHttpsTrafficOnly: true,
                minimumTlsVersion: "TLS1_2",
                allowBlobPublicAccess: true,
                allowSharedKeyAccess: true,
                publicNetworkAccess: "Enabled",
                networkDefaultAction: "Allow",
              }
            : { enableSoftDelete: true, enablePurgeProtection: false },
      ),
    ),
    credentials,
    connection,
    [web, storage, vault],
    [],
  );
  assert.equal(report.summary.resourceCount, 3);
  assert.equal(report.summary.high, 3);
  assert.equal(report.summary.medium, 4);
  assert.equal(report.summary.low, 3);
  assert.equal(report.coverage.detailsAvailable, 3);
  assert.ok(
    report.findings.some(
      (f) =>
        f.resourceId === storage.id &&
        f.explanation.includes("does not prove any container"),
    ),
  );
  assert.ok(
    report.findings.some(
      (f) => f.category === "cost" && f.status === "unknown",
    ),
  );
  assert.equal(report.findings.filter((f) => f.status === "passed").length, 3);
  assert.ok(!JSON.stringify(report).includes(credentials.clientSecret));
});

test("audit treats denied reads and stale monitors as unknown, preserves scope and never mutates", async () => {
  const web = resource("Microsoft.Web/sites", "app");
  const monitor: Monitor = {
    id: "monitor",
    connectionId: connection.id,
    name: "app errors",
    resourceId: web.id,
    metric: "Http5xx",
    threshold: 10,
    consecutive: 2,
    breaches: 0,
    status: "healthy",
    lastChecked: "2020-01-01T00:00:00.000Z",
    lastValue: 0,
    error: null,
    enabled: true,
  };
  const readonly = api(async () => evidence({}, "denied"));
  const report = await auditConnection(
    readonly,
    credentials,
    connection,
    [web],
    [monitor],
  );
  assert.equal(report.coverage.detailsUnknown, 1);
  assert.equal(report.findings.filter((f) => f.status === "passed").length, 0);
  assert.ok(
    report.findings.some(
      (f) => f.category === "monitoring" && f.status === "unknown",
    ),
  );
  await assert.rejects(
    auditConnection(
      readonly,
      { ...credentials, clientId: secondId },
      connection,
      [web],
      [],
    ),
    /scope/,
  );
  await assert.rejects(
    auditConnection(
      readonly,
      credentials,
      connection,
      [{ ...web, id: web.id.replace("rg-test", "production") }],
      [],
    ),
    /outside/,
  );
});

test("sandbox audits label every configuration observation and capped audits expose incomplete coverage", async () => {
  let reads = 0;
  const readonly = api(async () => {
    reads++;
    throw new Error("should not read Azure in sandbox");
  });
  const inventory = Array.from({ length: 45 }, (_, i) =>
    resource("Microsoft.Storage/storageAccounts", `store${i}`),
  );
  const report = await auditConnection(
    readonly,
    null,
    { ...connection, mode: "sandbox" },
    inventory,
    [],
  );
  assert.equal(reads, 0);
  assert.equal(report.mode, "sandbox");
  assert.equal(report.coverage.detailsAttempted, 40);
  assert.equal(report.coverage.truncated, true);
  assert.match(report.coverage.limitations[0]!, /SIMULATED/);
  assert.ok(
    report.findings
      .filter((f) => f.category === "security")
      .every((f) => f.evidence.includes("SIMULATED")),
  );
});

test("audit never reports a healthy monitor pass for a pending breach or missing metric", async () => {
  const web = resource("Microsoft.Web/sites", "pending-app");
  const base: Monitor = {
    id: "monitor",
    connectionId: connection.id,
    name: "app errors",
    resourceId: web.id,
    metric: "Http5xx",
    threshold: 10,
    consecutive: 3,
    breaches: 1,
    status: "healthy",
    lastChecked: new Date().toISOString(),
    lastValue: 12,
    error: null,
    enabled: true,
  };
  const readonly = api(async () =>
    evidence({ httpsOnly: true, minTlsVersion: "1.2" }),
  );
  for (const sample of [
    base,
    { ...base, lastValue: null },
    { ...base, lastValue: Number.NaN },
    { ...base, lastValue: Infinity },
    { ...base, lastValue: 0 },
  ]) {
    const report = await auditConnection(
      readonly,
      credentials,
      connection,
      [web],
      [sample],
    );
    assert.equal(
      report.findings.filter(
        (f) => f.category === "monitoring" && f.status === "passed",
      ).length,
      0,
    );
    assert.ok(
      report.findings.some(
        (f) => f.category === "monitoring" && f.status !== "passed",
      ),
    );
  }
  const report = await auditConnection(
    readonly,
    credentials,
    connection,
    [web],
    [{ ...base, breaches: 0, lastValue: 0 }],
  );
  assert.equal(
    report.findings.filter(
      (f) => f.category === "monitoring" && f.status === "passed",
    ).length,
    1,
  );
});

test("configuration reads cancel oversized response streams instead of retaining unbounded provider data", async (t) => {
  const azure = azureMock(t);
  let cancelled = false;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(new Uint8Array(1_000_000));
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
  );
  const result = await azure.resourceEvidence(
    credentials,
    resource("Microsoft.Storage/storageAccounts", "store"),
  );
  assert.equal(result.status, "unavailable");
  assert.equal(cancelled, true);
  assert.deepEqual(result.properties, {});
});
