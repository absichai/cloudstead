import { ClientSecretCredential } from "@azure/identity";
import type { CloudResource, Credentials } from "./contracts.js";
import { AppError, digest } from "./security.js";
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
  private credential(c: Credentials) {
    // Connection secrets are immutable in v1. The key contains no secret values.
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
    c: Credentials,
    path: string,
    method = "GET",
  ): Promise<{ data: any; status: number }> {
    if (
      !UUID.test(c.tenantId) ||
      !UUID.test(c.subscriptionId) ||
      !UUID.test(c.clientId)
    )
      throw new AppError(400, "Azure identifiers must be valid UUIDs.");
    const url = new URL(path, ARM);
    if (url.origin !== ARM || url.username || url.password)
      throw new AppError(400, "Untrusted Azure response URL rejected.");
    let token;
    try {
      token = await this.credential(c).getToken(
        "https://management.azure.com/.default",
        { abortSignal: AbortSignal.timeout(20_000) },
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
        signal: AbortSignal.timeout(25_000),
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
      const hint =
        response.status === 403
          ? "Azure denied this action. Check the scoped role assignment."
          : response.status === 429
            ? "Azure throttled the request. Wait before retrying."
            : response.status === 404
              ? "Azure resource was not found. Check the subscription and resource group."
              : `Azure returned HTTP ${response.status}. Inspect Azure activity logs.`;
      throw new AppError(response.status === 404 ? 404 : 502, hint);
    }
    const text = await response.text();
    if (text.length > 8_000_000)
      throw new AppError(
        502,
        "Azure response exceeded the supported size. Narrow the resource group scope.",
      );
    return { status: response.status, data: text ? JSON.parse(text) : {} };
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
