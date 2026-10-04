import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { Aws } from "../server/aws.js";
import { Gcp } from "../server/gcp.js";
import { computeReport, sandboxSnapshot } from "../server/compute.js";
import type { AwsConnection, GcpConnection } from "../server/contracts.js";
import {
  boundedFetch,
  collectService,
  MAX_BYTES,
} from "../server/compute-http.js";

const common = {
  id: "test-connection",
  name: "Test",
  simulated: false,
  createdAt: new Date().toISOString(),
  lastSync: null,
  error: null,
};
const aws: AwsConnection = {
  ...common,
  mode: "aws",
  accountId: "123456789012",
  region: "eu-west-1",
};
const gcp: GcpConnection = {
  ...common,
  mode: "gcp",
  projectId: "test-project",
};
const awsCredentials = {
  provider: "aws" as const,
  accessKeyId: "AKIA1234567890123456",
  secretAccessKey: "fake-test-secret-1234567890",
};
const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const gcpCredentials = {
  provider: "gcp" as const,
  clientEmail: "cloudstead@test-project.iam.gserviceaccount.com",
  privateKey,
};
const identity = {
  Account: aws.accountId,
  Arn: `arn:aws:iam::${aws.accountId}:user/test`,
};
function gcpResponse(input: unknown, data: Record<string, unknown>) {
  return Response.json({
    kind: String(input).includes("aggregated")
      ? "compute#instanceAggregatedList"
      : "compute#firewallList",
    ...data,
  });
}
const gcpInstance = {
  name: "sample-api",
  selfLink:
    "https://www.googleapis.com/compute/v1/projects/test-project/zones/europe-west1-b/instances/sample-api",
  labels: { owner: "platform", secret: "METADATA_SENTINEL" },
  networkInterfaces: [{ accessConfigs: [{ natIP: "203.0.113.2" }] }],
};

test("AWS account mismatch rejects before EC2 inventory", async () => {
  const calls: string[] = [];
  const adapter = new Aws(async (operation) => {
    calls.push(operation);
    return {
      Account: "999999999999",
      Arn: "arn:aws:iam::999999999999:user/test",
    };
  });
  await assert.rejects(adapter.scan(aws, awsCredentials), /account/);
  assert.deepEqual(calls, ["identity"]);
});

test("AWS partial denial preserves readable inventory and never exposes SDK secrets", async () => {
  const adapter = new Aws(async (operation) => {
    if (operation === "identity")
      return {
        Account: aws.accountId,
        Arn: `arn:aws:iam::${aws.accountId}:user/test`,
      };
    if (operation === "groups")
      throw new Error("Invalid credentials SECRET_SENTINEL");
    return {
      Reservations: [
        {
          OwnerId: aws.accountId,
          Instances: [
            {
              InstanceId: "i-1234567890abcdef0",
              Tags: [],
              PublicIpAddress: "203.0.113.1",
            },
          ],
        },
      ],
    };
  });
  const snapshot = await adapter.scan(aws, awsCredentials);
  assert.equal(snapshot.resources.length, 1);
  assert.equal(snapshot.coverage.status, "partial");
  assert.equal(snapshot.coverage.services[1].status, "unavailable");
  assert.ok(snapshot.findings.some((f) => f.title.includes("Public IP")));
  assert.ok(!JSON.stringify(snapshot).includes("SECRET_SENTINEL"));
});

test("foreign sandbox reports are explicitly simulated and scoped", () => {
  for (const connection of [aws, gcp]) {
    const sample = { ...connection, simulated: true };
    const report = computeReport(sample, sandboxSnapshot(sample));
    assert.equal(report.simulated, true);
    assert.equal(report.mode, connection.mode);
    assert.ok(
      report.coverage.limitations.some((line) => line.includes("SIMULATED")),
    );
    assert.ok(report.summary.resourceCount > 0);
  }
});

test("GCP rejects arbitrary credential configuration before authentication", async () => {
  let called = false;
  const adapter = new Gcp({
    token: async () => {
      called = true;
      return "test";
    },
  });
  await assert.rejects(
    adapter.scan(gcp, {
      provider: "gcp",
      clientEmail: "test@example.com",
      privateKey: "not-a-key",
    }),
  );
  assert.equal(called, false);
});

test("AWS rejects cross-account security groups even after a successful instance read", async () => {
  const adapter = new Aws(async (operation) =>
    operation === "identity"
      ? identity
      : operation === "instances"
        ? { Reservations: [] }
        : {
            SecurityGroups: [
              { OwnerId: "999999999999", GroupId: "sg-1234567890abcdef0" },
            ],
          },
  );
  await assert.rejects(adapter.scan(aws, awsCredentials), /scope/);
});

test("AWS repeated tokens stop and malformed resource fields are never reflected", async () => {
  let reads = 0;
  const adapter = new Aws(async (operation) => {
    if (operation === "identity") return identity;
    if (operation === "groups") return { SecurityGroups: [] };
    reads++;
    return {
      Reservations: [
        {
          OwnerId: aws.accountId,
          Instances: [
            {
              InstanceId: "SECRET_SENTINEL",
              Tags: [{ Key: "secret", Value: "METADATA_SENTINEL" }],
            },
          ],
        },
      ],
      NextToken: "same",
    };
  });
  const snapshot = await adapter.scan(aws, awsCredentials);
  assert.equal(reads, 2);
  assert.equal(snapshot.resources.length, 0);
  assert.equal(snapshot.coverage.status, "partial");
  assert.ok(!JSON.stringify(snapshot).includes("SENTINEL"));
  assert.ok(!snapshot.findings.some((finding) => finding.status === "passed"));
});

test("bounded pagination marks both item and page caps as incomplete", async () => {
  const signal = AbortSignal.timeout(1000);
  const items = await collectService("items", signal, async () => ({
    items: Array.from({ length: 2001 }, (_, n) => n),
  }));
  assert.equal(items.items.length, 2000);
  assert.equal(items.truncated, true);
  let pages = 0;
  const result = await collectService("pages", signal, async () => ({
    items: [],
    token: String(++pages),
  }));
  assert.equal(pages, 20);
  assert.equal(result.service.status, "partial");
  assert.equal(result.truncated, true);
});

test("all denied AWS services fail safely instead of saving an empty healthy inventory", async () => {
  const adapter = new Aws(async (operation) => {
    if (operation === "identity") return identity;
    throw new Error("Resource SECRET_SENTINEL");
  });
  await assert.rejects(
    adapter.scan(aws, awsCredentials),
    (error: Error) =>
      /could not be read/.test(error.message) &&
      !error.message.includes("SENTINEL"),
  );
});

test("AWS official SDK signing and XML parsing use only fixed regional read endpoints", async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: URL, init: RequestInit) => {
    const action = new URLSearchParams(String(init.body)).get("Action");
    calls.push(action!);
    assert.equal(init.redirect, "error");
    assert.equal(
      input.origin,
      `https://${action === "GetCallerIdentity" ? "sts" : "ec2"}.eu-west-1.amazonaws.com`,
    );
    assert.match(
      new Headers(init.headers).get("authorization")!,
      /^AWS4-HMAC-SHA256/,
    );
    assert.equal(
      new Headers(init.headers).get("x-amz-security-token"),
      "SESSION_SENTINEL",
    );
    const xml =
      action === "GetCallerIdentity"
        ? `<GetCallerIdentityResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/"><GetCallerIdentityResult><Account>${aws.accountId}</Account><Arn>${identity.Arn}</Arn><UserId>test</UserId></GetCallerIdentityResult></GetCallerIdentityResponse>`
        : action === "DescribeInstances"
          ? `<DescribeInstancesResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><reservationSet><item><ownerId>${aws.accountId}</ownerId><instancesSet><item><instanceId>i-1234567890abcdef0</instanceId><ipAddress>203.0.113.1</ipAddress><tagSet><item><key>owner</key><value>platform</value></item><item><key>secret</key><value>METADATA_SENTINEL</value></item></tagSet></item></instancesSet></item></reservationSet></DescribeInstancesResponse>`
          : `<DescribeSecurityGroupsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><securityGroupInfo/></DescribeSecurityGroupsResponse>`;
    return new Response(xml, { headers: { "content-type": "text/xml" } });
  });
  const snapshot = await new Aws().scan(aws, {
    ...awsCredentials,
    sessionToken: "SESSION_SENTINEL",
  });
  assert.deepEqual(calls, [
    "GetCallerIdentity",
    "DescribeInstances",
    "DescribeSecurityGroups",
  ]);
  assert.equal(snapshot.coverage.status, "complete");
  assert.equal(snapshot.resources.length, 1);
  assert.deepEqual(snapshot.resources[0].tags, { owner: "platform" });
  assert.ok(!JSON.stringify(snapshot).includes("SENTINEL"));
});

test("GCP paginates selected fields, retains only metadata allowlist and records partial denied firewall reads", async () => {
  const calls: URL[] = [];
  const adapter = new Gcp({
    token: async () => "TOKEN_SENTINEL",
    fetch: async (input, init) => {
      const url = new URL(String(input));
      calls.push(url);
      assert.equal(url.origin, "https://compute.googleapis.com");
      assert.equal(init?.redirect, "error");
      assert.ok(!url.searchParams.get("fields")?.includes("metadata"));
      if (url.pathname.endsWith("firewalls"))
        return new Response("SECRET_SENTINEL", { status: 403 });
      assert.equal(url.searchParams.get("returnPartialSuccess"), "true");
      return gcpResponse(
        input,
        url.searchParams.has("pageToken")
          ? {
              items: {
                "zones/europe-west1-c": {
                  warning: { code: "NO_RESULTS_ON_PAGE" },
                },
              },
            }
          : {
              items: { "zones/europe-west1-b": { instances: [gcpInstance] } },
              nextPageToken: "second",
            },
      );
    },
  });
  const snapshot = await adapter.scan(gcp, gcpCredentials);
  assert.equal(calls.length, 3);
  assert.equal(snapshot.coverage.status, "partial");
  assert.equal(snapshot.resources.length, 1);
  assert.deepEqual(snapshot.resources[0].tags, { owner: "platform" });
  assert.ok(!JSON.stringify(snapshot).includes("SENTINEL"));
  const report = computeReport(gcp, snapshot);
  assert.ok(
    report.findings.some(
      (finding) =>
        finding.category === "coverage" && finding.status === "unknown",
    ),
  );
});

test("GCP rejects cross-project and hostile self-links instead of accepting partial foreign resources", async () => {
  for (const link of [
    gcpInstance.selfLink.replace("test-project", "other-project"),
    gcpInstance.selfLink.replace("www.googleapis.com", "attacker.example"),
    gcpInstance.selfLink.replace("sample-api", "sample-api?secret=value"),
  ]) {
    const adapter = new Gcp({
      token: async () => "test",
      fetch: async (input) =>
        gcpResponse(input, {
          items: {
            "zones/europe-west1-b": {
              instances: [{ ...gcpInstance, selfLink: link }],
            },
          },
        }),
    });
    await assert.rejects(adapter.scan(gcp, gcpCredentials), /scope/);
  }
});

test("GCP supports multi-digit region zone names", async () => {
  const adapter = new Gcp({
    token: async () => "test",
    fetch: async (input) =>
      gcpResponse(
        input,
        String(input).includes("aggregated")
          ? {
              items: {
                "zones/europe-west10-a": {
                  instances: [
                    {
                      ...gcpInstance,
                      selfLink: gcpInstance.selfLink.replace(
                        "europe-west1-b",
                        "europe-west10-a",
                      ),
                    },
                  ],
                },
              },
            }
          : {},
      ),
  });
  const snapshot = await adapter.scan(gcp, gcpCredentials);
  assert.equal(snapshot.resources[0].location, "europe-west10-a");
  assert.equal(snapshot.coverage.status, "complete");
});

test("GCP JWT authentication uses fixed token host, read-only scope and explicit RSA key", async (t) => {
  let exchanges = 0;
  t.mock.method(globalThis, "fetch", async (input: URL, init: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin === "https://oauth2.googleapis.com") {
      exchanges++;
      assert.equal(url.pathname, "/token");
      const assertion = new URLSearchParams(String(init.body)).get(
        "assertion",
      )!;
      const claims = JSON.parse(
        Buffer.from(assertion.split(".")[1], "base64url").toString(),
      );
      assert.equal(
        claims.scope,
        "https://www.googleapis.com/auth/compute.readonly",
      );
      assert.equal(claims.iss, gcpCredentials.clientEmail);
      assert.equal(claims.sub, undefined);
      return Response.json({
        access_token: "TOKEN_SENTINEL",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    assert.equal(url.origin, "https://compute.googleapis.com");
    return gcpResponse(input, {});
  });
  const snapshot = await new Gcp().scan(gcp, gcpCredentials);
  assert.equal(exchanges, 1);
  assert.equal(snapshot.coverage.status, "complete");
  assert.ok(!JSON.stringify(snapshot).includes("SENTINEL"));
});

test("GCP broad ingress requires observed ingress allow evidence; unknown fields never pass", async () => {
  const base = {
    name: "allow-web",
    selfLink:
      "https://www.googleapis.com/compute/v1/projects/test-project/global/firewalls/allow-web",
  };
  for (const fields of [
    {},
    {
      direction: "EGRESS",
      allowed: [{ IPProtocol: "tcp" }],
      sourceRanges: ["0.0.0.0/0"],
    },
    {
      direction: "INGRESS",
      disabled: true,
      allowed: [{ IPProtocol: "tcp" }],
      sourceRanges: ["0.0.0.0/0"],
    },
    {
      direction: "INGRESS",
      disabled: false,
      allowed: [{ IPProtocol: "tcp" }],
      sourceRanges: ["0.0.0.0/0"],
    },
  ]) {
    const adapter = new Gcp({
      token: async () => "test",
      fetch: async (input) =>
        gcpResponse(
          input,
          String(input).includes("aggregated")
            ? {}
            : { items: [{ ...base, ...fields }] },
        ),
    });
    const snapshot = await adapter.scan(gcp, gcpCredentials);
    const expected = "disabled" in fields && fields.disabled === false;
    assert.equal(
      snapshot.findings.some((finding) =>
        finding.title.includes("Broad ingress"),
      ),
      expected,
    );
    assert.ok(
      !snapshot.findings.some((finding) => finding.status === "passed"),
    );
  }
});

test("bounded HTTP reads reject redirects, declared excess and streaming excess", async () => {
  const signal = AbortSignal.timeout(1000);
  for (const response of [
    new Response(null, { status: 302 }),
    new Response("small", {
      headers: { "content-length": String(MAX_BYTES + 1) },
    }),
    new Response(new Uint8Array(MAX_BYTES + 1)),
  ]) {
    await assert.rejects(
      boundedFetch(
        new URL("https://compute.googleapis.com"),
        {},
        signal,
        async () => response,
      ),
    );
  }
});

test("GCP distinguishes valid empty inventory from malformed success responses", async () => {
  for (const payload of [
    {},
    { unexpected: true },
    { error: { message: "SECRET_SENTINEL" } },
    { kind: "wrong" },
  ]) {
    const adapter = new Gcp({
      token: async () => "test",
      fetch: async () => Response.json(payload),
    });
    await assert.rejects(
      adapter.scan(gcp, gcpCredentials),
      (error: Error) =>
        /could not be read/.test(error.message) &&
        !error.message.includes("SENTINEL"),
    );
  }
  for (const payload of [
    { warning: null },
    { warning: {} },
    { unreachables: "malformed" },
  ]) {
    const adapter = new Gcp({
      token: async () => "test",
      fetch: async (input) => gcpResponse(input, payload),
    });
    assert.equal(
      (await adapter.scan(gcp, gcpCredentials)).coverage.status,
      "partial",
    );
  }
  const valid = new Gcp({
    token: async () => "test",
    fetch: async (input) => gcpResponse(input, {}),
  });
  const snapshot = await valid.scan(gcp, gcpCredentials);
  assert.equal(snapshot.coverage.status, "complete");
  assert.deepEqual(snapshot.resources, []);
});
