import { test } from "node:test";
import assert from "node:assert/strict";
import { Azure } from "../server/azure.js";
import type { Credentials } from "../server/contracts.js";
const credentials: Credentials = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  subscriptionId: "22222222-2222-4222-8222-222222222222",
  clientId: "33333333-3333-4333-8333-333333333333",
  clientSecret: "test-only-secret",
  resourceGroup: "rg-test",
};
const scope = `/subscriptions/${credentials.subscriptionId}/resourceGroups/${credentials.resourceGroup}`;
const resource = {
  id: `${scope}/providers/Microsoft.Web/sites/test-app`,
  name: "test-app",
  type: "Microsoft.Web/sites",
  location: "westeurope",
  tags: {},
};
test("Azure inventory paginates only in scope and never follows an untrusted token destination", async (t) => {
  const azure = new Azure();
  t.mock.method(
    azure as unknown as { credential(): unknown },
    "credential",
    () => ({ getToken: async () => ({ token: "fake-access-token" }) }),
  );
  let calls = 0,
    attack = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, options?: RequestInit) => {
      calls++;
      const url = new URL(input instanceof Request ? input.url : input);
      assert.equal(url.origin, "https://management.azure.com");
      assert.equal(options?.redirect, "error");
      assert.equal(
        (options?.headers as Record<string, string>).Authorization,
        "Bearer fake-access-token",
      );
      return Response.json(
        url.searchParams.has("$skiptoken")
          ? {
              value: [
                { ...resource, name: "second", id: resource.id + "-two" },
              ],
            }
          : {
              value: [resource],
              nextLink: attack
                ? "https://attacker.example/exfiltrate"
                : `https://management.azure.com${scope}/resources?api-version=2021-04-01&$skiptoken=abc`,
            },
      );
    },
  );
  const list = await azure.inventory(credentials);
  assert.equal(list.length, 2);
  assert.equal(calls, 2);
  attack = true;
  await assert.rejects(() => azure.inventory(credentials), /pagination left/);
  assert.equal(calls, 3);
});
test("Azure bootstrap treats missing group as empty only after subscription access verification", async (t) => {
  const azure = new Azure();
  t.mock.method(
    azure as unknown as { credential(): unknown },
    "credential",
    () => ({ getToken: async () => ({ token: "fake" }) }),
  );
  const urls: string[] = [];
  let deny = false;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    urls.push(url.pathname);
    return url.pathname.endsWith("/resources")
      ? new Response("{}", { status: 404 })
      : new Response("{}", { status: deny ? 403 : 200 });
  });
  assert.deepEqual(await azure.inventory(credentials), []);
  assert.deepEqual(urls, [
    `${scope}/resources`,
    `/subscriptions/${credentials.subscriptionId}`,
  ]);
  deny = true;
  await assert.rejects(() => azure.inventory(credentials), /denied/);
});
test("restart uses fixed scoped POST, rejects async uncertainty, and checks running state", async (t) => {
  const azure = new Azure();
  t.mock.method(
    azure as unknown as { credential(): unknown },
    "credential",
    () => ({ getToken: async () => ({ token: "fake" }) }),
  );
  let status = 200;
  let posts = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, options?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      assert.equal(url.origin, "https://management.azure.com");
      assert.equal(url.searchParams.get("api-version"), "2024-11-01");
      if (options?.method === "POST") {
        posts++;
        assert.equal(url.pathname, resource.id + "/restart");
        return new Response("{}", { status });
      }
      return Response.json({ properties: { state: "Running" } });
    },
  );
  await azure.restart(credentials, resource.id);
  assert.equal(posts, 1);
  assert.equal(await azure.running(credentials, resource.id), true);
  status = 202;
  await assert.rejects(
    () => azure.restart(credentials, resource.id),
    /uncertain/,
  );
  assert.equal(posts, 2);
  await assert.rejects(
    () =>
      azure.restart(
        credentials,
        resource.id.replace("rg-test", "another-group"),
      ),
    /outside/,
  );
  assert.equal(posts, 2);
});
