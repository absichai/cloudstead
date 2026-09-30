import { ClientSecretCredential } from "@azure/identity";
import type { CloudResource, Credentials } from "./contracts.js";
import { AppError, digest } from "./security.js";
import type {
  AccessDiscovery,
  AccessStatus,
  AzureIdentity,
  ResourceEvidence,
} from "./discovery.js";
const ARM = "https://management.azure.com";
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function scopePath(
  c: Pick<Credentials, "subscriptionId" | "resourceGroup">,
) {
  return `/subscriptions/${c.subscriptionId}/resourceGroups/${c.resourceGroup}`;
}
export function assertResourceScope(
  resourceId: string,
  c: Pick<Credentials, "subscriptionId" | "resourceGroup">,
  webOnly = false,
) {
  const prefix = scopePath(c).toLowerCase() + "/providers/";
  if (
    !resourceId.toLowerCase().startsWith(prefix) ||
    /[%?#\\]|\.\./.test(resourceId) ||
    !/^\/[a-zA-Z0-9_./()-]+$/.test(resourceId)
  )
    throw new AppError(400, "Resource is outside the connection scope.");
  if (
    webOnly &&
    !new RegExp(
      `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}microsoft\\.web/sites/[a-z0-9-]+$`,
      "i",
    ).test(resourceId)
  )
    throw new AppError(
      400,
      "Only App Service sites in this resource group can be monitored or restarted.",
    );
}
export interface AzureAPI {
  discoverAccess?(identity: AzureIdentity): Promise<AccessDiscovery>;
  resourceEvidence?(
    c: Credentials,
    resource: CloudResource,
    signal?: AbortSignal,
  ): Promise<ResourceEvidence>;
  inventory(c: Credentials): Promise<CloudResource[]>;
  metric(
    c: Credentials,
    resourceId: string,
  ): Promise<{ value: number | null; window: string }>;
  restart(c: Credentials, resourceId: string): Promise<void>;
  running(c: Credentials, resourceId: string): Promise<boolean>;
}
export class Azure implements AzureAPI {
  private clients = new Map<string, ClientSecretCredential>();
  private credential(c: AzureIdentity) {
    // Rotated secrets use a new credential instance; cache keys never contain plaintext secrets.
    const key = `${c.tenantId}/${c.clientId}/${digest(c.clientSecret)}`;
    let client = this.clients.get(key);
    if (!client) {
      client = new ClientSecretCredential(
        c.tenantId,
        c.clientId,
        c.clientSecret,
        { retryOptions: { maxRetries: 2 }, additionallyAllowedTenants: [] },
      );
      this.clients.set(key, client);
    }
    return client;
  }
  private async request(
    c: AzureIdentity & { subscriptionId?: string },
    path: string,
    method = "GET",
    signal?: AbortSignal,
  ): Promise<{ data: any; status: number }> {
    if (
      !UUID.test(c.tenantId) ||
      (c.subscriptionId !== undefined && !UUID.test(c.subscriptionId)) ||
      !UUID.test(c.clientId)
    )
      throw new AppError(400, "Azure identifiers must be valid UUIDs.");
    const url = new URL(path, ARM);
    if (url.origin !== ARM || url.username || url.password || url.hash)
      throw new AppError(400, "Untrusted Azure response URL rejected.");
    let token;
    try {
      token = await this.credential(c).getToken(
        "https://management.azure.com/.default",
        {
          abortSignal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(20_000)])
            : AbortSignal.timeout(20_000),
        },
      );
    } catch {
      throw new AppError(
        502,
        "Azure authentication failed. Check tenant, application credentials and expiry.",
      );
    }
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token.token}`,
          "Content-Type": "application/json",
        },
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(25_000)])
          : AbortSignal.timeout(25_000),
        redirect: "error",
      });
    } catch {
      throw new AppError(
        502,
        method === "GET"
          ? "Azure could not be reached. Retry this read later."
          : "Azure mutation response was lost. Inspect the resource before any retry.",
      );
    }
    if (!response.ok) {
      try {
        await response.body?.cancel();
      } catch {
        /* Discard provider error bodies without exposing them. */
      }
      const hint =
        response.status === 403
          ? "Azure denied this action. Check the scoped role assignment."
          : response.status === 429
            ? "Azure throttled the request. Wait before retrying."
            : response.status === 404
              ? "Azure resource was not found. Check the subscription and resource group."
              : `Azure returned HTTP ${response.status}. Inspect Azure activity logs.`;
      throw Object.assign(
        new AppError(response.status === 404 ? 404 : 502, hint),
        { azureStatus: response.status },
      );
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 8_000_000) {
            await reader.cancel();
            throw new AppError(
              502,
              "Azure response exceeded the supported size. Narrow the resource group scope.",
            );
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    const text = Buffer.concat(chunks).toString("utf8");
    try {
      return { status: response.status, data: text ? JSON.parse(text) : {} };
    } catch {
      throw new AppError(502, "Azure returned an invalid JSON response.");
    }
  }
  async discoverAccess(identity: AzureIdentity): Promise<AccessDiscovery> {
    if (
      !UUID.test(identity.tenantId) ||
      !UUID.test(identity.clientId) ||
      typeof identity.clientSecret !== "string" ||
      identity.clientSecret.length < 8 ||
      identity.clientSecret.length > 2048
    )
      throw new AppError(
        400,
        "Azure discovery requires valid tenant and application identifiers and a client secret.",
      );
    const result: AccessDiscovery = {
      capturedAt: new Date().toISOString(),
      subscriptions: [],
      warnings: [
        "Only scopes returned by Azure for this identity are listed. A completed list is not proof of access to every group, resource or operation in a subscription.",
      ],
      coverage: {
        scope: "accessible-only",
        subscriptions: "complete",
        resourceGroups: "complete",
        subscriptionsReturned: 0,
        resourceGroupsReturned: 0,
      },
    };
    const signal = AbortSignal.timeout(120_000);
    let requests = 0;
    const readList = async (
      initial: string,
      limit: number,
    ): Promise<{ values: Record<string, unknown>[]; status: AccessStatus }> => {
      if (limit <= 0) return { values: [], status: "unavailable" };
      const initialUrl = new URL(initial, ARM);
      let path = initialUrl.href;
      const seen = new Set<string>();
      const values: Record<string, unknown>[] = [];
      let status: AccessStatus = "complete";
      for (let page = 0; path; page++) {
        if (page >= 10 || requests >= 40 || signal.aborted) {
          status = values.length ? "partial" : "unavailable";
          break;
        }
        if (seen.has(path)) {
          status = "partial";
          break;
        }
        seen.add(path);
        let data;
        try {
          requests++;
          ({ data } = await this.request(identity, path, "GET", signal));
        } catch {
          status = values.length ? "partial" : "unavailable";
          break;
        }
        if (!data || !Array.isArray(data.value)) {
          status = values.length ? "partial" : "unavailable";
          break;
        }
        for (const item of data.value) {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            status = "partial";
            continue;
          }
          if (values.length >= limit) {
            status = "partial";
            break;
          }
          values.push(item as Record<string, unknown>);
        }
        if (values.length >= limit) {
          if (data.nextLink || data.value.length > limit) status = "partial";
          break;
        }
        if (
          data.nextLink === undefined ||
          data.nextLink === null ||
          data.nextLink === ""
        )
          break;
        try {
          if (
            typeof data.nextLink !== "string" ||
            data.nextLink.length > 8192 ||
            data.nextLink.includes("\\") ||
            [...data.nextLink].some(
              (character) => character.charCodeAt(0) <= 32,
            )
          )
            throw new Error();
          const next = new URL(data.nextLink, initialUrl);
          if (
            next.origin !== ARM ||
            next.username ||
            next.password ||
            next.hash ||
            next.pathname.toLowerCase() !== initialUrl.pathname.toLowerCase() ||
            next.searchParams.get("api-version") !==
              initialUrl.searchParams.get("api-version") ||
            [...next.searchParams.keys()].some(
              (key) =>
                ![
                  "api-version",
                  "$skiptoken",
                  "$skipToken",
                  "skiptoken",
                ].includes(key),
            )
          )
            throw new Error();
          path = next.href;
        } catch {
          status = "partial";
          break;
        }
      }
      return { values, status };
    };
    try {
      const subscriptions = await readList(
        "/subscriptions?api-version=2022-12-01",
        25,
      );
      result.coverage.subscriptions = subscriptions.status;
      const seen = new Set<string>();
      for (const value of subscriptions.values) {
        const subscriptionId = value.subscriptionId;
        if (
          typeof subscriptionId !== "string" ||
          !UUID.test(subscriptionId) ||
          (value.id !== undefined &&
            (typeof value.id !== "string" ||
              value.id.toLowerCase() !==
                `/subscriptions/${subscriptionId}`.toLowerCase()))
        ) {
          result.coverage.subscriptions = "partial";
          continue;
        }
        if (seen.has(subscriptionId.toLowerCase())) continue;
        seen.add(subscriptionId.toLowerCase());
        const groups = await readList(
          `/subscriptions/${subscriptionId}/resourcegroups?api-version=2021-04-01`,
          Math.min(200, 500 - result.coverage.resourceGroupsReturned),
        );
        const resourceGroups: Array<{ name: string; location: string }> = [];
        const names = new Set<string>();
        for (const group of groups.values) {
          if (
            typeof group.name !== "string" ||
            !/^[a-zA-Z0-9_()-][a-zA-Z0-9_.()-]{0,89}$/.test(group.name) ||
            group.name.endsWith(".") ||
            typeof group.id !== "string" ||
            group.id.toLowerCase() !==
              `/subscriptions/${subscriptionId}/resourceGroups/${group.name}`.toLowerCase() ||
            typeof group.location !== "string" ||
            !/^[a-z0-9]{1,50}$/i.test(group.location)
          ) {
            groups.status = "partial";
            continue;
          }
          if (names.has(group.name.toLowerCase())) continue;
          names.add(group.name.toLowerCase());
          resourceGroups.push({ name: group.name, location: group.location });
        }
        result.subscriptions.push({
          id: subscriptionId,
          name:
            typeof value.displayName === "string"
              ? value.displayName.slice(0, 120)
              : subscriptionId,
          state:
            typeof value.state === "string"
              ? value.state.slice(0, 40)
              : "Unknown",
          resourceGroups,
          resourceGroupsStatus: groups.status,
        });
        result.coverage.resourceGroupsReturned += resourceGroups.length;
        if (groups.status !== "complete")
          result.warnings.push(
            `Resource-group discovery for subscription ${subscriptionId} is ${groups.status}; access may be scoped, denied, unavailable or limited by safety caps.`,
          );
      }
      result.coverage.subscriptionsReturned = result.subscriptions.length;
      result.coverage.resourceGroups = !result.subscriptions.length
        ? "unavailable"
        : result.subscriptions.every(
              (s) => s.resourceGroupsStatus === "complete",
            ) && result.coverage.subscriptions === "complete"
          ? "complete"
          : result.subscriptions.every(
                (s) => s.resourceGroupsStatus === "unavailable",
              )
            ? "unavailable"
            : "partial";
      if (result.coverage.subscriptions !== "complete")
        result.warnings.push(
          "Subscription discovery is incomplete. An empty result does not prove the identity has no scoped resource access; manually connect a known resource group if necessary.",
        );
      if (
        result.coverage.subscriptions === "complete" &&
        !result.subscriptions.length
      )
        result.warnings.push(
          "Azure returned no visible subscriptions. The selected identity may still require a known scope supplied manually.",
        );
      return result;
    } finally {
      // Onboarding credentials are ephemeral; do not retain their credential object after discovery.
      this.clients.delete(
        `${identity.tenantId}/${identity.clientId}/${digest(identity.clientSecret)}`,
      );
    }
  }
  async resourceEvidence(
    c: Credentials,
    resource: CloudResource,
    signal?: AbortSignal,
  ): Promise<ResourceEvidence> {
    assertResourceScope(resource.id, c);
    const type = resource.type.toLowerCase();
    const versions: Record<string, string> = {
      "microsoft.web/sites": "2024-11-01",
      "microsoft.storage/storageaccounts": "2023-05-01",
      "microsoft.keyvault/vaults": "2024-11-01",
    };
    const result: ResourceEvidence = {
      status: "available",
      source: "azure-arm",
      observedAt: new Date().toISOString(),
      properties: {},
      warnings: [],
    };
    if (!Object.hasOwn(versions, type))
      return { ...result, status: "unsupported" };
    const expectedType = resource.id
      .slice(scopePath(c).length + "/providers/".length)
      .split("/")
      .slice(0, 2)
      .join("/")
      .toLowerCase();
    if (
      expectedType !== type ||
      resource.id.slice(scopePath(c).length + "/providers/".length).split("/")
        .length !== 3
    )
      throw new AppError(
        400,
        "Resource ID does not match its supported audit type.",
      );
    const read = async (
      path: string,
    ): Promise<Record<string, unknown> | null> => {
      try {
        const { data } = await this.request(c, path, "GET", signal);
        if (
          !data ||
          typeof data !== "object" ||
          !data.properties ||
          typeof data.properties !== "object" ||
          Array.isArray(data.properties)
        )
          throw new Error();
        if (
          typeof data.id !== "string" ||
          data.id.toLowerCase() !== path.split("?")[0]!.toLowerCase()
        )
          throw new Error();
        return data.properties as Record<string, unknown>;
      } catch (error) {
        const denied = (error as { azureStatus?: number })?.azureStatus === 403;
        result.status = Object.keys(result.properties).length
          ? "partial"
          : denied
            ? "denied"
            : "unavailable";
        result.warnings.push(
          denied
            ? "Azure denied this configuration read."
            : "Azure configuration read was unavailable or malformed.",
        );
        return null;
      }
    };
    const pick = (properties: Record<string, unknown>, keys: string[]) => {
      for (const key of keys) {
        const value = properties[key];
        const stringValues: Record<string, string[]> = {
          minTlsVersion: ["1.0", "1.1", "1.2", "1.3"],
          minimumTlsVersion: ["TLS1_0", "TLS1_1", "TLS1_2", "TLS1_3"],
          publicNetworkAccess: ["Enabled", "Disabled", "SecuredByPerimeter"],
        };
        if (
          typeof value === "string" &&
          Object.hasOwn(stringValues, key) &&
          stringValues[key]!.includes(value)
        )
          result.properties[key] = value;
        else if (
          typeof value === "boolean" &&
          !Object.hasOwn(stringValues, key)
        )
          result.properties[key] = value;
      }
    };
    const properties = await read(
      `${resource.id}?api-version=${versions[type]}`,
    );
    if (!properties) return result;
    if (type === "microsoft.web/sites") {
      pick(properties, ["httpsOnly"]);
      const configuration = await read(
        `${resource.id}/config/web?api-version=${versions[type]}`,
      );
      if (configuration) pick(configuration, ["minTlsVersion"]);
    } else if (type === "microsoft.storage/storageaccounts") {
      pick(properties, [
        "supportsHttpsTrafficOnly",
        "minimumTlsVersion",
        "allowBlobPublicAccess",
        "allowSharedKeyAccess",
        "publicNetworkAccess",
      ]);
      const network = properties.networkAcls;
      if (network && typeof network === "object" && !Array.isArray(network)) {
        const action = (network as Record<string, unknown>).defaultAction;
        if (action === "Allow" || action === "Deny")
          result.properties.networkDefaultAction = action;
      }
    } else pick(properties, ["enableSoftDelete", "enablePurgeProtection"]);
    const expected =
      type === "microsoft.web/sites"
        ? ["httpsOnly", "minTlsVersion"]
        : type === "microsoft.storage/storageaccounts"
          ? [
              "supportsHttpsTrafficOnly",
              "minimumTlsVersion",
              "allowBlobPublicAccess",
              "allowSharedKeyAccess",
              "publicNetworkAccess",
              "networkDefaultAction",
            ]
          : ["enableSoftDelete", "enablePurgeProtection"];
    if (expected.some((key) => !Object.hasOwn(result.properties, key))) {
      result.status = Object.keys(result.properties).length
        ? "partial"
        : "unavailable";
      result.warnings.push(
        "One or more audited properties were missing or unsupported; those checks remain unknown.",
      );
    }
    return result;
  }
  async inventory(c: Credentials) {
    let path = `${scopePath(c)}/resources?api-version=2021-04-01`;
    const result: CloudResource[] = [];
    const visited = new Set<string>();
    for (let page = 0; path && page < 100; page++) {
      if (visited.has(path))
        throw new AppError(
          502,
          "Azure pagination repeated. Retry discovery later.",
        );
      visited.add(path);
      let data;
      try {
        ({ data } = await this.request(c, path));
      } catch (e) {
        if (page === 0 && e instanceof AppError && e.statusCode === 404) {
          await this.request(
            c,
            `/subscriptions/${c.subscriptionId}?api-version=2022-12-01`,
          );
          return [];
        }
        throw e;
      }
      if (!Array.isArray(data.value))
        throw new AppError(502, "Unexpected Azure inventory response.");
      for (const value of data.value) {
        assertResourceScope(value.id, c);
        result.push({
          id: value.id,
          name: String(value.name),
          type: String(value.type),
          location: String(value.location || "global"),
          resourceGroup: c.resourceGroup,
          tags: typeof value.tags === "object" && value.tags ? value.tags : {},
        });
      }
      path = data.nextLink || "";
      if (path) {
        const next = new URL(path, ARM);
        if (
          next.origin !== ARM ||
          next.pathname.toLowerCase() !==
            `${scopePath(c)}/resources`.toLowerCase()
        )
          throw new AppError(
            502,
            "Azure pagination left the selected resource group.",
          );
      }
      if (result.length > 10_000)
        throw new AppError(
          502,
          "Resource group exceeds the 10,000 resource limit.",
        );
    }
    if (path) throw new AppError(502, "Azure pagination limit reached.");
    return result;
  }
  async metric(c: Credentials, resourceId: string) {
    assertResourceScope(resourceId, c, true);
    const end = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);
    const start = new Date(end.getTime() - 5 * 60_000);
    const query = new URLSearchParams({
      "api-version": "2023-10-01",
      metricnames: "Http5xx",
      aggregation: "Total",
      interval: "PT1M",
      timespan: `${start.toISOString()}/${end.toISOString()}`,
    });
    const { data } = await this.request(
      c,
      `${resourceId}/providers/Microsoft.Insights/metrics?${query}`,
    );
    const metric = data.value?.find(
      (item: any) => item.name?.value === "Http5xx",
    );
    if (metric?.errorCode && metric.errorCode !== "Success")
      throw new AppError(
        502,
        "Azure returned a metric error. Check resource metric availability and permissions.",
      );
    const series = metric?.timeseries;
    if (!Array.isArray(series) || series.length !== 1)
      return { value: null, window: end.toISOString() };
    const points = series[0]?.data;
    const expected = new Set(
      Array.from({ length: 5 }, (_, i) => start.getTime() + i * 60_000),
    );
    let total = 0;
    if (!Array.isArray(points))
      return { value: null, window: end.toISOString() };
    for (const point of points) {
      const stamp = Date.parse(point.timeStamp);
      if (
        !expected.has(stamp) ||
        typeof point.total !== "number" ||
        !Number.isFinite(point.total) ||
        point.total < 0
      )
        return { value: null, window: end.toISOString() };
      expected.delete(stamp);
      total += point.total;
    }
    return {
      value: expected.size === 0 ? total : null,
      window: end.toISOString(),
    };
  }
  async restart(c: Credentials, resourceId: string) {
    assertResourceScope(resourceId, c, true);
    const { status } = await this.request(
      c,
      `${resourceId}/restart?api-version=2024-11-01`,
      "POST",
    );
    if (status === 202)
      throw new AppError(
        502,
        "Azure accepted an asynchronous restart. Completion is uncertain; inspect the Activity Log.",
      );
  }
  async running(c: Credentials, resourceId: string) {
    assertResourceScope(resourceId, c, true);
    const { data } = await this.request(
      c,
      `${resourceId}?api-version=2024-11-01`,
    );
    return data.properties?.state === "Running";
  }
}
