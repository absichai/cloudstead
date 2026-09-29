import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  blueprint,
  fullConfig,
  validateConfig,
  AZURERM_VERSION,
} from "../server/policy.js";
import { apply, plan } from "../server/terraform.js";
import type { Credentials, TerraformConfig } from "../server/contracts.js";

const credentials: Credentials = {
  tenantId: "11111111-1111-1111-1111-111111111111",
  subscriptionId: "22222222-2222-2222-2222-222222222222",
  clientId: "33333333-3333-3333-3333-333333333333",
  clientSecret: "SECRET_NEVER_IN_ERRORS",
  resourceGroup: "pilot-rg",
};
const config = () =>
  blueprint(
    "storage",
    "pilotstorage42",
    "westeurope",
    credentials.resourceGroup,
  );

test("policy accepts secure blueprints and pins the official provider", () => {
  for (const [kind, name] of [
    ["storage", "pilotstorage42"],
    ["network", "pilot-vnet"],
    ["resource-group", "pilot-rg"],
  ] as const)
    assert.deepEqual(
      validateConfig(
        blueprint(kind, name, "westeurope", credentials.resourceGroup),
        credentials,
      ),
      blueprint(kind, name, "westeurope", credentials.resourceGroup),
    );
  const full = fullConfig(config(), credentials.subscriptionId) as {
    terraform: {
      required_providers: { azurerm: { source: string; version: string } };
    };
    provider: { azurerm: { resource_provider_registrations: string } };
  };
  assert.equal(
    full.terraform.required_providers.azurerm.source,
    "hashicorp/azurerm",
  );
  assert.equal(
    full.terraform.required_providers.azurerm.version,
    `= ${AZURERM_VERSION}`,
  );
  assert.equal(full.provider.azurerm.resource_provider_registrations, "none");
});

test("policy rejects executable constructs, unknown fields, insecure storage and out-of-scope resources", () => {
  const mutations: ((value: TerraformConfig) => unknown)[] = [
    (value) => ({
      ...value,
      provider: { azurerm: { subscription_id: "another" } },
    }),
    (value) => ({ ...value, module: { evil: { source: "/tmp" } } }),
    (value) => ({ ...value, data: { external: { evil: {} } } }),
    (value) => ({ ...value, terraform: { backend: { http: {} } } }),
    (_value) => ({ resource: { azapi_resource: { evil: {} } } }),
    (value) => {
      Object.values(value.resource.azurerm_storage_account!)[0]!.provisioner = {
        "local-exec": { command: "touch /tmp/evil" },
      };
      return value;
    },
    (value) => {
      Object.values(
        value.resource.azurerm_storage_account!,
      )[0]!.resource_group_name = "production";
      return value;
    },
    (value) => {
      Object.values(value.resource.azurerm_storage_account!)[0]!.location =
        '${file("/etc/passwd")}';
      return value;
    },
    (value) => {
      Object.values(value.resource.azurerm_storage_account!)[0]!.tags = {
        payload: "%{ if true }secret%{ endif }",
      };
      return value;
    },
    (value) => {
      Object.values(value.resource.azurerm_storage_account!)[0]!.tags = {
        payload: '${env("TOKEN")}',
      };
      return value;
    },
    (value) => {
      Object.values(
        value.resource.azurerm_storage_account!,
      )[0]!.shared_access_key_enabled = true;
      return value;
    },
    (value) => {
      Object.values(
        value.resource.azurerm_storage_account!,
      )[0]!.min_tls_version = "TLS1_0";
      return value;
    },
    (value) => {
      Object.values(
        value.resource.azurerm_storage_account!,
      )[0]!.public_network_access_enabled = true;
      return value;
    },
    (value) => {
      Object.values(
        value.resource.azurerm_storage_account!,
      )[0]!.https_traffic_only_enabled = "true";
      return value;
    },
    (value) => {
      Object.values(value.resource.azurerm_storage_account!)[0]!.lifecycle = {
        ignore_changes: ["all"],
      };
      return value;
    },
  ];
  for (const mutate of mutations)
    assert.throws(
      () => validateConfig(mutate(config()), credentials),
      /Terraform policy/,
    );
  assert.throws(
    () =>
      validateConfig(JSON.parse('{"resource":{"__proto__":{}}}'), credentials),
    /reserved/,
  );
  assert.throws(() => validateConfig({ resource: {} }, credentials), /empty/);
  const duplicate = config();
  duplicate.resource.azurerm_storage_account!.duplicate = {
    ...Object.values(duplicate.resource.azurerm_storage_account!)[0]!,
  };
  assert.throws(
    () => validateConfig(duplicate, credentials),
    /duplicate Azure/,
  );
});

test("only declared exact resource-group references and valid network ranges are accepted", () => {
  const value = config();
  value.resource.azurerm_resource_group = {
    scope: { name: credentials.resourceGroup, location: "westeurope" },
  };
  const storage = Object.values(value.resource.azurerm_storage_account!)[0]!;
  storage.resource_group_name = "${azurerm_resource_group.scope.name}";
  storage.location = "${azurerm_resource_group.scope.location}";
  assert.deepEqual(validateConfig(value, credentials), value);
  for (const ref of [
    "${azurerm_resource_group.missing.name}",
    "${azurerm_resource_group.scope.location}",
    "prefix-${azurerm_resource_group.scope.name}",
    "${azurerm_resource_group.scope.name}/other",
  ]) {
    storage.resource_group_name = ref;
    assert.throws(() => validateConfig(value, credentials));
  }
  const network = blueprint(
    "network",
    "pilot-vnet",
    "westeurope",
    credentials.resourceGroup,
  );
  const props = Object.values(network.resource.azurerm_virtual_network!)[0]!;
  for (const ranges of [
    ["10.1.0.0/33"],
    ["10.1.0.0/-1"],
    ["bad/16"],
    [],
    ["10.0.0.1"],
    ['${file("/etc/passwd")}'],
  ]) {
    props.address_space = ranges;
    assert.throws(() => validateConfig(network, credentials), /CIDRs/);
  }
  props.address_space = ["10.0.0.0/16", "fd00::/64"];
  assert.doesNotThrow(() => validateConfig(network, credentials));
});

async function fixture(action: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "cloudstead-terraform-"));
  const binary = join(directory, "mock-tofu");
  const previous = process.env.TERRAFORM_BIN;
  const previousArgs = process.env.TF_CLI_ARGS;
  const source = `#!${process.execPath}\nconst fs = require('node:fs');
if (process.env.TF_CLI_ARGS || process.env.AZURE_CLIENT_SECRET || process.env.ARM_ACCESS_KEY) throw new Error('Leaked ambient credentials');
const args = process.argv.slice(2);
if (args[0] === 'init') fs.writeFileSync('.terraform.lock.hcl', 'pinned-provider');
if (args[0] === 'plan') fs.writeFileSync(args.find(x => x.startsWith('-out=')).slice(5), 'immutable saved binary plan');
if (args[0] === 'show') {
  const config = JSON.parse(fs.readFileSync('main.tf.json'));
  const changes = Object.entries(config.resource).flatMap(([type, instances]) => Object.entries(instances).map(([name, values]) => ({ address: type+'.'+name, type, name, mode: 'managed', provider_name: 'registry.opentofu.org/hashicorp/azurerm', change: { actions: ['create'], before: null, after: { ...values, primary_access_key: 'SECRET_NEVER_IN_ERRORS', primary_connection_string: 'SECRET_NEVER_IN_ERRORS' } } })));
  console.log(fs.existsSync('mock-output.json') ? fs.readFileSync('mock-output.json','utf8') : JSON.stringify({resource_changes: changes}));
}
if (args[0] === 'apply') { fs.writeFileSync('apply-called', JSON.stringify(args)); fs.writeFileSync('terraform.tfstate', 'new-state'); }
`;
  await writeFile(binary, source, { mode: 0o700 });
  await chmod(binary, 0o700);
  process.env.TERRAFORM_BIN = binary;
  process.env.TF_CLI_ARGS = "-destroy";
  try {
    await action(directory);
  } finally {
    if (previous === undefined) delete process.env.TERRAFORM_BIN;
    else process.env.TERRAFORM_BIN = previous;
    if (previousArgs === undefined) delete process.env.TF_CLI_ARGS;
    else process.env.TF_CLI_ARGS = previousArgs;
    await rm(directory, { recursive: true, force: true });
  }
}

test("runner executes saved plans with redacted summaries and one-time artifact claims", async () =>
  fixture(async (directory) => {
    const context = {
      directory,
      runId: "run-1",
      credentials,
      config: config(),
    };
    const result = await plan(context);
    assert.equal(result.changes.length, 1);
    assert.equal(result.planHash.length, 64);
    assert.ok(!JSON.stringify(result).includes("SECRET_NEVER_IN_ERRORS"));
    assert.match(result.summary, /1 to create/);
    await apply({ ...context, planHash: result.planHash });
    assert.deepEqual(
      JSON.parse(await readFile(join(directory, "apply-called"), "utf8")),
      [
        "apply",
        "-input=false",
        "-no-color",
        "-lock-timeout=30s",
        "run-1.tfplan",
      ],
    );
    await assert.rejects(apply({ ...context, planHash: result.planHash }));
  }));

test("runner rejects tampering of every approved artifact and changed connection identity", async () => {
  for (const artifact of [
    "run-1.tfplan",
    "main.tf.json",
    ".terraform.lock.hcl",
    "terraform.tfstate",
    "run-1.manifest.json",
  ]) {
    await fixture(async (directory) => {
      const context = {
        directory,
        runId: "run-1",
        credentials,
        config: config(),
      };
      const result = await plan(context);
      await writeFile(join(directory, artifact), "tampered");
      await assert.rejects(
        apply({ ...context, planHash: result.planHash }),
        /changed|digest/,
      );
      await assert.rejects(readFile(join(directory, "apply-called")));
    });
  }
  await fixture(async (directory) => {
    const context = {
      directory,
      runId: "run-1",
      credentials,
      config: config(),
    };
    const result = await plan(context);
    await assert.rejects(
      apply({
        ...context,
        credentials: { ...credentials, resourceGroup: "other" },
        planHash: result.planHash,
      }),
      /connection changed/,
    );
    await assert.rejects(
      apply({ ...context, planHash: "0".repeat(64) }),
      /digest/,
    );
  });
});

test("runner blocks deletes, replacements, unknown resources and scope violations in provider plans", async () => {
  const properties = Object.values(
    config().resource.azurerm_storage_account!,
  )[0]!;
  const normal = {
    address: "azurerm_storage_account.r_pilotstorage42",
    type: "azurerm_storage_account",
    name: "r_pilotstorage42",
    mode: "managed",
    provider_name: "registry.opentofu.org/hashicorp/azurerm",
    change: { actions: ["create"], before: null, after: properties },
  };
  for (const change of [
    { ...normal, change: { ...normal.change, actions: ["delete"] } },
    { ...normal, change: { ...normal.change, actions: ["delete", "create"] } },
    { ...normal, address: "azurerm_role_assignment.admin" },
    {
      ...normal,
      change: {
        ...normal.change,
        after: { ...properties, resource_group_name: "production" },
      },
    },
    {
      ...normal,
      change: {
        ...normal.change,
        after: {
          ...properties,
          id: "/subscriptions/other/resourceGroups/pilot-rg/providers/Microsoft.Storage/storageAccounts/x",
        },
      },
    },
    {
      ...normal,
      change: {
        ...normal.change,
        after: { ...properties, shared_access_key_enabled: true },
      },
    },
  ])
    await fixture(async (directory) => {
      await writeFile(
        join(directory, "mock-output.json"),
        JSON.stringify({ resource_changes: [change] }),
      );
      await assert.rejects(
        plan({ directory, runId: "run-1", credentials, config: config() }),
      );
      await assert.rejects(readFile(join(directory, "run-1.manifest.json")));
    });
});

test("runner rejects traversal and unexpected workspace configuration before starting the CLI", async () =>
  fixture(async (directory) => {
    await assert.rejects(
      plan({ directory, runId: "../escape", credentials, config: config() }),
      /Invalid/,
    );
    await assert.rejects(
      plan({ directory, runId: "--help", credentials, config: config() }),
      /Invalid/,
    );
    await writeFile(
      join(directory, "evil.tf"),
      'resource "null_resource" "evil" {}',
    );
    await assert.rejects(
      plan({ directory, runId: "run-1", credentials, config: config() }),
      /Unexpected/,
    );
  }));
