import { isIP } from "node:net";
import { createHash } from "node:crypto";
import type { TerraformConfig } from "./contracts.js";

export const AZURERM_VERSION = "4.50.0";
const types = [
  "azurerm_resource_group",
  "azurerm_storage_account",
  "azurerm_virtual_network",
  "azurerm_service_plan",
  "azurerm_linux_web_app",
] as const;
const label = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const groupName = /^[A-Za-z0-9_()\-.]{1,90}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const reference =
  /^\$\{azurerm_resource_group\.([A-Za-z_][A-Za-z0-9_]{0,63})\.(name|location)\}$/;
const forbidden = new Set(["__proto__", "constructor", "prototype"]);

function fail(message: string): never {
  throw new Error(`Terraform policy: ${message}`);
}
function record(input: unknown, message: string): Record<string, unknown> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input))
  )
    fail(message);
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some((key) => forbidden.has(key)))
    fail("reserved object key");
  return value;
}
function keys(
  value: Record<string, unknown>,
  allowed: string[],
  required: string[],
) {
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    fail("unsupported property");
  if (required.some((key) => !Object.hasOwn(value, key)))
    fail("missing required property");
}
function literal(value: unknown, pattern?: RegExp): string {
  // Reject control characters at the configuration trust boundary.
  // eslint-disable-next-line no-control-regex
  const forbiddenLiteral = /[\x00-\x1f\x7f]|\$\{|%\{/;
  if (
    typeof value !== "string" ||
    !value ||
    value.length > 256 ||
    forbiddenLiteral.test(value) ||
    (pattern && !pattern.test(value))
  )
    fail("invalid literal value");
  return value;
}
function cidr(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const parts = value.split("/");
  if (parts.length !== 2 || !/^(0|[1-9][0-9]*)$/.test(parts[1]!)) return false;
  const family = isIP(parts[0]!);
  return family !== 0 && Number(parts[1]) <= (family === 4 ? 32 : 128);
}

export function validateWebAppSettings(properties: Record<string, unknown>) {
  if (
    properties.https_only !== true ||
    properties.public_network_access_enabled !== true ||
    properties.ftp_publish_basic_authentication_enabled !== false ||
    properties.webdeploy_publish_basic_authentication_enabled !== false
  )
    fail("web apps require HTTPS and disabled basic publishing authentication");
  const identity = record(
    properties.identity,
    "web app identity must be an object",
  );
  keys(identity, ["type"], ["type"]);
  if (identity.type !== "SystemAssigned")
    fail("web app identity must be SystemAssigned");
  const site = record(properties.site_config, "site_config must be an object");
  const required = [
    "always_on",
    "ftps_state",
    "minimum_tls_version",
    "scm_minimum_tls_version",
    "application_stack",
  ];
  keys(
    site,
    [...required, "http2_enabled", "remote_debugging_enabled"],
    required,
  );
  if (
    site.always_on !== true ||
    site.ftps_state !== "Disabled" ||
    site.minimum_tls_version !== "1.2" ||
    site.scm_minimum_tls_version !== "1.2" ||
    (site.http2_enabled !== undefined && site.http2_enabled !== true) ||
    (site.remote_debugging_enabled !== undefined &&
      site.remote_debugging_enabled !== false)
  )
    fail("web apps require Always On, TLS 1.2 and disabled FTP/debugging");
  const stack = record(
    site.application_stack,
    "application_stack must be an object",
  );
  keys(stack, ["node_version", "python_version"], []);
  if (
    Object.keys(stack).length !== 1 ||
    !(stack.node_version === "22-lts" || stack.python_version === "3.12")
  )
    fail("select exactly Node 22 LTS or Python 3.12");
  if (properties.app_settings !== undefined) {
    const settings = record(
      properties.app_settings,
      "app_settings must be an object",
    );
    keys(
      settings,
      ["DATABASE_HOST", "DATABASE_NAME", "DATABASE_AUTH"],
      Object.keys(settings).length
        ? ["DATABASE_HOST", "DATABASE_NAME", "DATABASE_AUTH"]
        : [],
    );
    if (Object.keys(settings).length) {
      const host = literal(
        settings.DATABASE_HOST,
        /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z][a-zA-Z0-9-]{0,61}[a-zA-Z0-9]$/,
      );
      if (
        isIP(host) ||
        /(?:^|\.)(?:localhost|local|internal|home|lan)$/i.test(host)
      )
        fail("database handoff requires a non-local DNS hostname");
      literal(settings.DATABASE_NAME, /^[a-zA-Z0-9_]{1,63}$/);
      if (settings.DATABASE_AUTH !== "managed_identity")
        fail(
          "database handoff must use managed_identity; passwords are not accepted",
        );
    }
  }
}

export function validateConfig(
  input: unknown,
  scope: { resourceGroup: string },
): TerraformConfig {
  const scopeName = literal(scope.resourceGroup, groupName);
  if (scopeName.endsWith(".")) fail("invalid resource group");
  const root = record(input, "configuration must be an object");
  keys(root, ["resource"], ["resource"]);
  const resources = record(root.resource, "resource must be an object");
  if (
    !Object.keys(resources).length ||
    Object.keys(resources).some(
      (type) => !types.includes(type as (typeof types)[number]),
    )
  )
    fail("unsupported or empty resource types");
  const groups =
    resources.azurerm_resource_group === undefined
      ? {}
      : record(resources.azurerm_resource_group, "invalid resource groups");
  const plans =
    resources.azurerm_service_plan === undefined
      ? {}
      : record(resources.azurerm_service_plan, "invalid service plans");
  function scopedValue(value: unknown, attribute: "name" | "location"): string {
    if (typeof value !== "string") fail("invalid resource reference");
    const match = reference.exec(value);
    if (match) {
      if (match[2] !== attribute || !Object.hasOwn(groups, match[1]!))
        fail("reference must target a declared resource group attribute");
      const group = record(
        groups[match[1]!],
        "invalid referenced resource group",
      );
      return literal(
        group[attribute],
        attribute === "name" ? groupName : /^[a-z][a-z0-9]{1,39}$/,
      );
    }
    return literal(
      value,
      attribute === "name" ? groupName : /^[a-z][a-z0-9]{1,39}$/,
    );
  }
  let count = 0;
  const azureNames = new Set<string>();
  for (const [type, block] of Object.entries(resources)) {
    const instances = record(block, "invalid resource instances");
    if (!Object.keys(instances).length) fail("resource block cannot be empty");
    for (const [name, inputProperties] of Object.entries(instances)) {
      if (!label.test(name)) fail("invalid resource label");
      if (++count > 30) fail("maximum 30 resources per workspace");
      const properties = record(inputProperties, "invalid resource properties");
      const required =
        type === "azurerm_resource_group"
          ? ["name", "location"]
          : type === "azurerm_virtual_network"
            ? ["name", "location", "resource_group_name", "address_space"]
            : type === "azurerm_service_plan"
              ? [
                  "name",
                  "location",
                  "resource_group_name",
                  "os_type",
                  "sku_name",
                  "worker_count",
                ]
              : type === "azurerm_linux_web_app"
                ? [
                    "name",
                    "location",
                    "resource_group_name",
                    "service_plan_id",
                    "https_only",
                    "public_network_access_enabled",
                    "ftp_publish_basic_authentication_enabled",
                    "webdeploy_publish_basic_authentication_enabled",
                    "identity",
                    "site_config",
                  ]
                : [
                    "name",
                    "location",
                    "resource_group_name",
                    "account_tier",
                    "account_replication_type",
                    "https_traffic_only_enabled",
                    "min_tls_version",
                    "allow_nested_items_to_be_public",
                    "shared_access_key_enabled",
                    "public_network_access_enabled",
                  ];
      keys(
        properties,
        [
          ...required,
          "tags",
          ...(type === "azurerm_storage_account"
            ? ["account_kind", "access_tier"]
            : type === "azurerm_linux_web_app"
              ? ["app_settings"]
              : []),
        ],
        required,
      );
      literal(
        properties.name,
        type === "azurerm_storage_account"
          ? /^[a-z0-9]{3,24}$/
          : type === "azurerm_resource_group"
            ? groupName
            : type === "azurerm_linux_web_app"
              ? /^[a-zA-Z0-9][a-zA-Z0-9-]{0,58}[a-zA-Z0-9]$/
              : /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/,
      );
      const azureName = `${type}:${String(properties.name).toLowerCase()}`;
      if (azureNames.has(azureName)) fail("duplicate Azure resource name");
      azureNames.add(azureName);
      if (type === "azurerm_resource_group") {
        literal(properties.location, /^[a-z][a-z0-9]{1,39}$/);
        if (properties.name !== scopeName)
          fail("resource group is outside connection scope");
      } else {
        scopedValue(properties.location, "location");
        if (scopedValue(properties.resource_group_name, "name") !== scopeName)
          fail("resource is outside connection scope");
      }
      if (properties.tags !== undefined) {
        const tags = record(properties.tags, "tags must be an object");
        if (Object.keys(tags).length > 20) fail("maximum 20 tags");
        for (const [key, value] of Object.entries(tags)) {
          literal(key, /^[A-Za-z0-9_. -]{1,128}$/);
          literal(value);
        }
      }
      if (
        type === "azurerm_service_plan" &&
        (properties.os_type !== "Linux" ||
          properties.sku_name !== "B1" ||
          properties.worker_count !== 1)
      )
        fail("service plans must use Linux B1 with one worker");
      if (type === "azurerm_linux_web_app") {
        validateWebAppSettings(properties);
        const match =
          typeof properties.service_plan_id === "string" &&
          /^\$\{azurerm_service_plan\.([A-Za-z_][A-Za-z0-9_]{0,63})\.id\}$/.exec(
            properties.service_plan_id,
          );
        if (!match || !Object.hasOwn(plans, match[1]!))
          fail("service_plan_id must reference a declared service plan");
        const plan = record(
          plans[match[1]!],
          "invalid referenced service plan",
        );
        if (
          scopedValue(plan.resource_group_name, "name") !== scopeName ||
          scopedValue(plan.location, "location") !==
            scopedValue(properties.location, "location")
        )
          fail(
            "web app and service plan must share the selected resource group and region",
          );
      }
      if (type === "azurerm_storage_account") {
        if (
          properties.account_tier !== "Standard" ||
          !["LRS", "ZRS", "GRS", "RAGRS", "GZRS", "RAGZRS"].includes(
            String(properties.account_replication_type),
          )
        )
          fail("unsupported storage tier or replication");
        if (
          properties.https_traffic_only_enabled !== true ||
          properties.min_tls_version !== "TLS1_2" ||
          properties.allow_nested_items_to_be_public !== false ||
          properties.shared_access_key_enabled !== false ||
          properties.public_network_access_enabled !== false
        )
          fail(
            "storage must use HTTPS, TLS 1.2, Entra authorization and private access",
          );
        if (
          properties.account_kind !== undefined &&
          properties.account_kind !== "StorageV2"
        )
          fail("only StorageV2 is supported");
        if (
          properties.access_tier !== undefined &&
          !["Hot", "Cool", "Cold"].includes(String(properties.access_tier))
        )
          fail("unsupported access tier");
      }
      if (
        type === "azurerm_virtual_network" &&
        (!Array.isArray(properties.address_space) ||
          properties.address_space.length < 1 ||
          properties.address_space.length > 8 ||
          !properties.address_space.every(cidr))
      )
        fail("address_space must contain 1 to 8 valid CIDRs");
    }
  }
  if (Object.keys(groups).length > 1)
    fail("only one resource group resource is supported per connection");
  return JSON.parse(JSON.stringify(root)) as TerraformConfig;
}

export function blueprint(
  kind: "resource-group" | "storage" | "network",
  name: string,
  location: string,
  resourceGroup: string,
): TerraformConfig {
  const common = { name, location, tags: { managed_by: "cloudstead" } };
  let resource: TerraformConfig["resource"];
  if (kind === "resource-group")
    resource = { azurerm_resource_group: { [safeLabel(name)]: common } };
  else if (kind === "storage")
    resource = {
      azurerm_storage_account: {
        [safeLabel(name)]: {
          ...common,
          resource_group_name: resourceGroup,
          account_tier: "Standard",
          account_replication_type: "LRS",
          account_kind: "StorageV2",
          https_traffic_only_enabled: true,
          min_tls_version: "TLS1_2",
          allow_nested_items_to_be_public: false,
          shared_access_key_enabled: false,
          public_network_access_enabled: false,
        },
      },
    };
  else if (kind === "network")
    resource = {
      azurerm_virtual_network: {
        [safeLabel(name)]: {
          ...common,
          resource_group_name: resourceGroup,
          address_space: ["10.40.0.0/16"],
        },
      },
    };
  else fail("unsupported blueprint");
  return validateConfig({ resource }, { resourceGroup });
}
function safeLabel(name: string): string {
  if (/^[A-Za-z0-9_]{1,62}$/.test(name)) return `r_${name}`;
  return `r_${name.replace(/[^A-Za-z0-9_]/g, "_").slice(0, 53)}_${createHash("sha256").update(name).digest("hex").slice(0, 8)}`;
}

export function fullConfig(
  config: TerraformConfig,
  subscriptionId: string,
): object {
  if (!uuid.test(subscriptionId)) fail("invalid subscription ID");
  return {
    terraform: {
      required_providers: {
        azurerm: {
          source: "hashicorp/azurerm",
          version: `= ${AZURERM_VERSION}`,
        },
      },
    },
    provider: {
      azurerm: {
        features: {
          resource_group: { prevent_deletion_if_contains_resources: true },
          storage: { data_plane_available: false },
        },
        subscription_id: subscriptionId,
        resource_provider_registrations: "none",
        storage_use_azuread: true,
        use_cli: false,
        use_msi: false,
        use_oidc: false,
      },
    },
    resource: config.resource,
  };
}
