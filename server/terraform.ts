import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Change, Credentials, TerraformConfig } from "./contracts.js";
import {
  fullConfig,
  validateConfig,
  validateWebAppSettings,
} from "./policy.js";

const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_DURATION = 15 * 60 * 1000;
const MAX_PLAN_AGE = 60 * 60 * 1000;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type Context = { directory: string; runId: string; credentials: Credentials };
type Manifest = {
  version: 1;
  runId: string;
  createdAt: number;
  plan: string;
  config: string;
  lock: string;
  state: string;
  identity: string;
};
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const identity = (credentials: Credentials) =>
  digest(
    JSON.stringify([
      credentials.tenantId.toLowerCase(),
      credentials.subscriptionId.toLowerCase(),
      credentials.clientId.toLowerCase(),
      credentials.resourceGroup,
    ]),
  );

function checkContext({ directory, runId, credentials }: Context) {
  if (!isAbsolute(directory) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(runId))
    throw new Error("Invalid Terraform workspace or run ID");
  if (
    ![
      credentials.tenantId,
      credentials.subscriptionId,
      credentials.clientId,
    ].every((value) => uuid.test(value)) ||
    !credentials.clientSecret ||
    credentials.clientSecret.length > 8192 ||
    credentials.clientSecret.includes("\0")
  )
    throw new Error("Invalid Azure credentials");
}
async function regularFile(path: string, optional = false): Promise<Buffer> {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024 * 1024)
      throw new Error("Invalid Terraform artifact");
    return await readFile(path);
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === "ENOENT")
      return Buffer.from("cloudstead:no-file");
    throw error;
  }
}
async function ensureWorkspace(directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error("Invalid Terraform workspace");
  await chmod(directory, 0o700);
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink())
      throw new Error("Workspace symlinks are not permitted");
    if (
      /(?:\.tf|\.tf\.json|\.tfvars|\.tfvars\.json)$/i.test(entry.name) &&
      entry.name !== "main.tf.json"
    )
      throw new Error("Unexpected Terraform configuration in workspace");
  }
  await mkdir(join(directory, ".home"), { mode: 0o700, recursive: true });
  await writeFile(join(directory, "cli.conf"), "disable_checkpoint = true\n", {
    mode: 0o600,
  });
}
function command(args: string[], context: Context): Promise<string> {
  const { directory, credentials } = context;
  // Only deployment-controlled PATH and explicit Azure credentials enter a child process.
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: join(directory, ".home"),
    LANG: "C.UTF-8",
    TF_IN_AUTOMATION: "1",
    TF_INPUT: "0",
    CHECKPOINT_DISABLE: "1",
    TF_CLI_CONFIG_FILE: join(directory, "cli.conf"),
    TF_WORKSPACE: "default",
    ARM_TENANT_ID: credentials.tenantId,
    ARM_SUBSCRIPTION_ID: credentials.subscriptionId,
    ARM_CLIENT_ID: credentials.clientId,
    ARM_CLIENT_SECRET: credentials.clientSecret,
    ARM_USE_CLI: "false",
    ARM_USE_MSI: "false",
    ARM_USE_OIDC: "false",
    ARM_ENVIRONMENT: "public",
  };
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.TERRAFORM_BIN || "tofu", args, {
      cwd: directory,
      env,
      shell: false,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let size = 0;
    const stdout: Buffer[] = [];
    let failure: string | undefined;
    const stop = () => {
      try {
        if (process.platform !== "win32" && child.pid)
          process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        /* process already exited */
      }
    };
    const timer = setTimeout(() => {
      failure =
        "Terraform command timed out; inspect the cloud before retrying";
      stop();
    }, MAX_DURATION);
    const collect = (chunk: Buffer, retain: boolean) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) {
        failure = "Terraform output exceeded the safety limit";
        stop();
      } else if (retain) stdout.push(chunk);
    };
    child.stdout.on("data", (chunk: Buffer) =>
      collect(chunk, args[0] === "show"),
    );
    child.stderr.on("data", (chunk: Buffer) => collect(chunk, false));
    child.on("error", () => {
      clearTimeout(timer);
      reject(
        new Error("Terraform executable could not start; check TERRAFORM_BIN"),
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failure) reject(new Error(failure));
      else if (code !== 0)
        reject(
          new Error(
            `Terraform ${args[0]} failed; verify Azure permissions, resource names and provider requirements. Raw output is withheld because it may contain secrets.`,
          ),
        );
      else resolve(Buffer.concat(stdout).toString("utf8"));
    });
  });
}

function safeSummary(
  value: unknown,
  type: string,
): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const object = value as Record<string, unknown>;
  const allowed = [
    "name",
    "location",
    "resource_group_name",
    ...(type === "azurerm_storage_account"
      ? [
          "account_tier",
          "account_replication_type",
          "https_traffic_only_enabled",
          "min_tls_version",
          "allow_nested_items_to_be_public",
          "shared_access_key_enabled",
          "public_network_access_enabled",
        ]
      : type === "azurerm_virtual_network"
        ? ["address_space"]
        : type === "azurerm_service_plan"
          ? ["os_type", "sku_name", "worker_count"]
          : type === "azurerm_linux_web_app"
            ? [
                "service_plan_id",
                "https_only",
                "public_network_access_enabled",
                "ftp_publish_basic_authentication_enabled",
                "webdeploy_publish_basic_authentication_enabled",
              ]
            : []),
  ];
  const result: Record<string, unknown> = {};
  for (const key of allowed) {
    const item = object[key];
    if (typeof item === "boolean" || typeof item === "number")
      result[key] = item;
    else if (typeof item === "string") result[key] = item.slice(0, 256);
    else if (
      key === "address_space" &&
      Array.isArray(item) &&
      item.every((part) => typeof part === "string" && part.length < 64)
    )
      result[key] = item.slice(0, 8);
  }
  if (type === "azurerm_linux_web_app") {
    const site = Array.isArray(object.site_config)
      ? object.site_config[0]
      : undefined;
    const stack = Array.isArray(site?.application_stack)
      ? site.application_stack[0]
      : undefined;
    const identity = Array.isArray(object.identity)
      ? object.identity[0]
      : undefined;
    for (const key of [
      "always_on",
      "ftps_state",
      "minimum_tls_version",
      "scm_minimum_tls_version",
      "remote_debugging_enabled",
    ])
      if (typeof site?.[key] === "boolean" || typeof site?.[key] === "string")
        result[key] =
          typeof site[key] === "string" ? site[key].slice(0, 64) : site[key];
    if (typeof identity?.type === "string")
      result.identity = identity.type.slice(0, 64);
    if (typeof stack?.node_version === "string" && stack.node_version)
      result.runtime = `Node ${stack.node_version.slice(0, 32)}`;
    if (typeof stack?.python_version === "string" && stack.python_version)
      result.runtime = `Python ${stack.python_version.slice(0, 32)}`;
  }
  return result;
}
function validateChanges(
  value: unknown,
  config: TerraformConfig,
  credentials: Credentials,
): Change[] {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid Terraform plan output");
  const plan = value as Record<string, unknown>;
  if (plan.errored === true || plan.complete === false)
    throw new Error("Terraform plan is incomplete");
  if (
    plan.resource_changes !== undefined &&
    !Array.isArray(plan.resource_changes)
  )
    throw new Error("Invalid Terraform changes");
  const expected = new Set(
    Object.entries(config.resource).flatMap(([type, instances]) =>
      Object.keys(instances).map((name) => `${type}.${name}`),
    ),
  );
  const result: Change[] = [];
  const seen = new Set<string>();
  for (const item of (plan.resource_changes ?? []) as Record<
    string,
    unknown
  >[]) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.address !== "string" ||
      typeof item.type !== "string" ||
      !expected.has(item.address) ||
      item.address !== `${item.type}.${item.name}` ||
      item.mode !== "managed" ||
      ![
        "registry.terraform.io/hashicorp/azurerm",
        "registry.opentofu.org/hashicorp/azurerm",
      ].includes(String(item.provider_name))
    )
      throw new Error("Terraform plan contains an unexpected resource");
    if (seen.has(item.address))
      throw new Error("Terraform plan contains duplicate resources");
    seen.add(item.address);
    const change = item.change as
      | {
          actions?: unknown;
          before?: Record<string, unknown> | null;
          after?: Record<string, unknown> | null;
          after_unknown?: Record<string, unknown>;
        }
      | undefined;
    if (
      !change ||
      !Array.isArray(change.actions) ||
      change.actions.length !== 1 ||
      !["create", "update", "no-op"].includes(String(change.actions[0]))
    )
      throw new Error(
        "Delete, replacement, import, and deferred changes are blocked",
      );
    if (
      Object.hasOwn(change, "importing") ||
      !change.after ||
      typeof change.after !== "object"
    )
      throw new Error("Import or incomplete changes are blocked");
    for (const values of [change.before, change.after]) {
      if (!values) continue;
      const group =
        item.type === "azurerm_resource_group"
          ? values.name
          : values.resource_group_name;
      if (group !== credentials.resourceGroup)
        throw new Error(
          "Terraform plan resource is outside the connection scope",
        );
      if (values.id !== undefined && values.id !== null && values.id !== "") {
        const prefix =
          `/subscriptions/${credentials.subscriptionId}/resourceGroups/${credentials.resourceGroup}`.toLowerCase();
        if (
          typeof values.id !== "string" ||
          !(
            values.id.toLowerCase() === prefix ||
            values.id.toLowerCase().startsWith(`${prefix}/providers/`)
          )
        )
          throw new Error(
            "Terraform plan resource ID is outside the connection scope",
          );
      }
    }
    if (item.type === "azurerm_storage_account") {
      const after = change.after;
      if (
        after.https_traffic_only_enabled !== true ||
        after.min_tls_version !== "TLS1_2" ||
        after.allow_nested_items_to_be_public !== false ||
        after.shared_access_key_enabled !== false ||
        after.public_network_access_enabled !== false
      )
        throw new Error("Terraform storage plan violates the security policy");
    }
    if (
      item.type === "azurerm_service_plan" &&
      (change.after.os_type !== "Linux" ||
        change.after.sku_name !== "B1" ||
        change.after.worker_count !== 1)
    )
      throw new Error(
        "Terraform service plan violates the Linux B1 single-worker policy",
      );
    if (item.type === "azurerm_linux_web_app") {
      const after = change.after;
      const singleton = (value: unknown): Record<string, unknown> => {
        if (
          !Array.isArray(value) ||
          value.length !== 1 ||
          !value[0] ||
          typeof value[0] !== "object" ||
          Array.isArray(value[0])
        )
          throw new Error("Terraform web app plan has an incomplete block");
        return value[0] as Record<string, unknown>;
      };
      const site = singleton(after.site_config);
      const stack = singleton(site.application_stack);
      const identity = singleton(after.identity);
      if (
        site.remote_debugging_enabled !== false ||
        (site.app_command_line != null && site.app_command_line !== "") ||
        (identity.identity_ids != null &&
          (!Array.isArray(identity.identity_ids) ||
            identity.identity_ids.length))
      )
        throw new Error(
          "Terraform web app contains unsupported debugging, startup command or assigned identities",
        );
      const projection: Record<string, unknown> = {};
      for (const key of [
        "always_on",
        "ftps_state",
        "minimum_tls_version",
        "scm_minimum_tls_version",
        "remote_debugging_enabled",
      ])
        projection[key] = site[key];
      projection.application_stack = Object.fromEntries(
        Object.entries(stack).filter(
          ([, value]) =>
            value !== null &&
            value !== undefined &&
            value !== "" &&
            value !== false,
        ),
      );
      validateWebAppSettings({
        ...after,
        identity: { type: identity.type },
        site_config: projection,
        app_settings: after.app_settings ?? {},
      });
      const configured =
        config.resource.azurerm_linux_web_app![String(item.name)]!;
      const label =
        /^\$\{azurerm_service_plan\.([A-Za-z_][A-Za-z0-9_]{0,63})\.id\}$/.exec(
          String(configured.service_plan_id),
        )?.[1];
      const servicePlan =
        label && config.resource.azurerm_service_plan?.[label];
      if (!servicePlan)
        throw new Error(
          "Terraform web app references an undeclared service plan",
        );
      const expectedId =
        `/subscriptions/${credentials.subscriptionId}/resourceGroups/${credentials.resourceGroup}/providers/Microsoft.Web/serverFarms/${servicePlan.name}`.toLowerCase();
      const planned = (
        (plan.resource_changes ?? []) as Record<string, unknown>[]
      ).find((resource) => resource.address === `azurerm_service_plan.${label}`)
        ?.change as
        | {
            actions?: string[];
            after_unknown?: Record<string, unknown>;
            after?: Record<string, unknown>;
          }
        | undefined;
      if (after.location !== planned?.after?.location)
        throw new Error("Terraform web app and service plan regions differ");
      if (typeof after.service_plan_id === "string") {
        if (
          after.service_plan_id.toLowerCase() !== expectedId ||
          change.after_unknown?.service_plan_id === true
        )
          throw new Error(
            "Terraform web app service plan is outside its declared scope",
          );
      } else if (
        after.service_plan_id != null ||
        change.after_unknown?.service_plan_id !== true ||
        planned?.actions?.[0] !== "create" ||
        planned.after_unknown?.id !== true
      )
        throw new Error(
          "Terraform web app service plan ID is unresolved without a declared creation",
        );
      if (change.before?.service_plan_id != null) {
        const prefix =
          `/subscriptions/${credentials.subscriptionId}/resourceGroups/${credentials.resourceGroup}/providers/Microsoft.Web/serverFarms/`.toLowerCase();
        if (
          typeof change.before.service_plan_id !== "string" ||
          !change.before.service_plan_id.toLowerCase().startsWith(prefix)
        )
          throw new Error(
            "Terraform web app previous service plan is outside connection scope",
          );
      }
    }
    if (change.actions[0] !== "no-op")
      result.push({
        address: item.address,
        actions: change.actions as string[],
        before: safeSummary(change.before, item.type),
        after: safeSummary(change.after, item.type),
      });
  }
  if (seen.size !== expected.size)
    throw new Error(
      "Terraform plan does not include every configured resource",
    );
  return result;
}

export async function plan(
  context: Context & { config: TerraformConfig },
): Promise<{ changes: Change[]; planHash: string; summary: string }> {
  checkContext(context);
  const { directory, runId, credentials } = context;
  const config = validateConfig(context.config, credentials);
  await ensureWorkspace(directory);
  const planPath = join(directory, `${runId}.tfplan`);
  try {
    await lstat(planPath);
    throw new Error("Terraform run already has a saved plan");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await writeFile(
    join(directory, "main.tf.json"),
    JSON.stringify(fullConfig(config, credentials.subscriptionId), null, 2),
    { mode: 0o600 },
  );
  await command(["init", "-input=false", "-no-color"], context);
  await command(["validate", "-no-color"], context);
  await command(
    [
      "plan",
      "-input=false",
      "-no-color",
      "-lock-timeout=30s",
      `-out=${runId}.tfplan`,
    ],
    context,
  );
  await chmod(planPath, 0o600);
  const output = await command(["show", "-json", `${runId}.tfplan`], context);
  let json: unknown;
  try {
    json = JSON.parse(output);
  } catch {
    throw new Error("Terraform returned invalid plan JSON");
  }
  const changes = validateChanges(json, config, credentials);
  const manifest: Manifest = {
    version: 1,
    runId,
    createdAt: Date.now(),
    plan: digest(await regularFile(planPath)),
    config: digest(await regularFile(join(directory, "main.tf.json"))),
    lock: digest(await regularFile(join(directory, ".terraform.lock.hcl"))),
    state: digest(
      await regularFile(join(directory, "terraform.tfstate"), true),
    ),
    identity: identity(credentials),
  };
  const encoded = JSON.stringify(manifest);
  await writeFile(join(directory, `${runId}.manifest.json`), encoded, {
    mode: 0o600,
    flag: "wx",
  });
  return {
    changes,
    planHash: digest(encoded),
    summary: changes.length
      ? `${changes.filter((item) => item.actions.includes("create")).length} to create, ${changes.filter((item) => item.actions.includes("update")).length} to update; no deletions.`
      : "No infrastructure changes.",
  };
}

export async function apply(
  context: Context & { planHash: string },
): Promise<void> {
  checkContext(context);
  const { directory, runId, planHash, credentials } = context;
  if (!/^[a-f0-9]{64}$/.test(planHash))
    throw new Error("Invalid approved plan digest");
  await ensureWorkspace(directory);
  const manifestPath = join(directory, `${runId}.manifest.json`);
  const encoded = await regularFile(manifestPath);
  if (
    !timingSafeEqual(
      Buffer.from(digest(encoded), "hex"),
      Buffer.from(planHash, "hex"),
    )
  )
    throw new Error("Approved Terraform plan digest does not match");
  let manifest: Manifest;
  try {
    manifest = JSON.parse(encoded.toString("utf8")) as Manifest;
  } catch {
    throw new Error("Invalid saved Terraform manifest");
  }
  if (
    manifest.version !== 1 ||
    manifest.runId !== runId ||
    manifest.identity !== identity(credentials) ||
    !Number.isFinite(manifest.createdAt) ||
    Date.now() - manifest.createdAt > MAX_PLAN_AGE ||
    manifest.createdAt > Date.now() + 5000
  )
    throw new Error("Saved Terraform plan expired or its connection changed");
  const files = [
    [`${runId}.tfplan`, manifest.plan, false],
    ["main.tf.json", manifest.config, false],
    [".terraform.lock.hcl", manifest.lock, false],
    ["terraform.tfstate", manifest.state, true],
  ] as const;
  for (const [name, expected, optional] of files)
    if (digest(await regularFile(join(directory, name), optional)) !== expected)
      throw new Error(
        "Terraform plan, configuration, provider lock or state changed; generate a new plan",
      );
  // Claim before mutation: failures require reconciliation and never reuse this approval.
  await rename(manifestPath, join(directory, `${runId}.applying.json`));
  await command(
    [
      "apply",
      "-input=false",
      "-no-color",
      "-lock-timeout=30s",
      `${runId}.tfplan`,
    ],
    context,
  );
  for (const name of ["terraform.tfstate", "terraform.tfstate.backup"]) {
    try {
      await chmod(join(directory, name), 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  await rename(
    join(directory, `${runId}.applying.json`),
    join(directory, `${runId}.applied.json`),
  );
}
