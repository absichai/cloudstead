import { createPrivateKey } from "node:crypto";
import { isIP } from "node:net";
import { JWT } from "google-auth-library";
import type {
  CloudResource,
  ComputeCredentials,
  ComputeSnapshot,
  GcpConnection,
} from "./contracts.js";
import type { DiscoveryFinding } from "./discovery.js";
import { AppError } from "./security.js";
import {
  boundedFetch,
  collectService,
  finishSnapshot,
  ingressFinding,
  metadataFinding,
  object,
  publicIpFinding,
  ScopeError,
  shortText,
} from "./compute-http.js";

type GcpCredentials = Extract<ComputeCredentials, { provider: "gcp" }>;
type Options = {
  token?: (credentials: GcpCredentials, signal: AbortSignal) => Promise<string>;
  fetch?: typeof fetch;
};
const ORIGIN = "https://compute.googleapis.com";
const PROJECT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const NAME = /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

async function accessToken(credentials: GcpCredentials, signal: AbortSignal) {
  const client = new JWT({
    email: credentials.clientEmail,
    key: credentials.privateKey,
    scopes: ["https://www.googleapis.com/auth/compute.readonly"],
    transporterOptions: {
      timeout: 25_000,
      retry: false,
      signal,
      fetchImplementation: async (input, init) => {
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url,
        );
        if (url.href !== "https://oauth2.googleapis.com/token")
          throw new ScopeError();
        return boundedFetch(url, init || {}, signal);
      },
    },
  });
  const result = await client.authorize();
  if (!result.access_token) throw new Error("Token unavailable");
  return result.access_token;
}
function validateCredentials(
  input: ComputeCredentials,
): asserts input is GcpCredentials {
  if (
    input.provider !== "gcp" ||
    typeof input.clientEmail !== "string" ||
    !/^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(
      input.clientEmail,
    ) ||
    typeof input.privateKey !== "string" ||
    input.privateKey.length > 16384 ||
    !input.privateKey.startsWith("-----BEGIN PRIVATE KEY-----")
  )
    throw new AppError(
      400,
      "Google Cloud requires a service-account email and an RSA private key.",
    );
  try {
    const key = createPrivateKey(input.privateKey);
    if (
      key.asymmetricKeyType !== "rsa" ||
      (key.asymmetricKeyDetails?.modulusLength || 0) < 2048
    )
      throw new Error("Unsupported key");
  } catch {
    throw new AppError(
      400,
      "Google Cloud requires a valid RSA private key of at least 2048 bits.",
    );
  }
}
function resourceIdentity(
  value: unknown,
  connection: GcpConnection,
  instance: boolean,
) {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ScopeError();
  }
  if (
    ![ORIGIN, "https://www.googleapis.com"].includes(url.origin) ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    /[%\\]/.test(value)
  )
    throw new ScopeError();
  const match = url.pathname.match(
    /^\/compute\/v1\/projects\/([^/]+)\/(?:zones\/([^/]+)\/instances|global\/firewalls)\/([^/]+)$/,
  );
  if (!match || match[1] !== connection.projectId || !!match[2] !== instance)
    throw new ScopeError();
  if (
    !NAME.test(match[3]) ||
    (match[2] && !/^[a-z][a-z0-9-]{0,60}[a-z0-9]$/.test(match[2]))
  )
    return null;
  return {
    id: `//compute.googleapis.com${url.pathname.slice("/compute/v1".length)}`,
    name: match[3],
    location: match[2] || "global",
  };
}
function labels(value: unknown) {
  const source = object(value);
  const result: Record<string, string> = {};
  for (const key of ["owner", "environment"]) {
    const text = shortText(source?.[key]);
    if (text !== null) result[key] = text;
  }
  return { values: result, known: !!source };
}
function publicAddress(item: Record<string, unknown>) {
  return (
    Array.isArray(item.networkInterfaces) &&
    item.networkInterfaces.some((value) => {
      const nic = object(value);
      return [nic?.accessConfigs, nic?.ipv6AccessConfigs].some(
        (configs) =>
          Array.isArray(configs) &&
          configs.some((value) => {
            const config = object(value);
            return [config?.natIP, config?.externalIpv6].some(
              (ip) => typeof ip === "string" && isIP(ip) > 0,
            );
          }),
      );
    })
  );
}

export class Gcp {
  constructor(private readonly options: Options = {}) {}
  async scan(
    connection: GcpConnection,
    credentials: ComputeCredentials,
  ): Promise<ComputeSnapshot> {
    if (!PROJECT.test(connection.projectId))
      throw new AppError(400, "Google Cloud requires a valid project ID.");
    validateCredentials(credentials);
    const signal = AbortSignal.timeout(120_000);
    let token: string;
    try {
      token = await (this.options.token || accessToken)(credentials, signal);
    } catch {
      throw new AppError(
        502,
        "Google Cloud authentication failed. Check the service account, key and connectivity.",
      );
    }
    if (typeof token !== "string" || !token || /[\r\n]/.test(token))
      throw new AppError(502, "Google Cloud authentication failed.");
    const read = async (instances: boolean, pageToken?: string) => {
      const url = new URL(
        `/compute/v1/projects/${connection.projectId}/${instances ? "aggregated/instances" : "global/firewalls"}`,
        ORIGIN,
      );
      url.searchParams.set("maxResults", "100");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      if (instances) url.searchParams.set("returnPartialSuccess", "true");
      url.searchParams.set(
        "fields",
        instances
          ? "kind,items/*/instances(name,selfLink,labels,networkInterfaces(accessConfigs/natIP,ipv6AccessConfigs/externalIpv6)),items/*/warning,nextPageToken,warning,unreachables"
          : "kind,items(name,selfLink,direction,disabled,sourceRanges,allowed(IPProtocol,ports)),nextPageToken,warning",
      );
      const response = await boundedFetch(
        url,
        { headers: { Authorization: `Bearer ${token}` } },
        signal,
        this.options.fetch,
      );
      if (!response.ok) throw new Error("Provider read unavailable");
      const data = object(await response.json());
      if (
        !data ||
        data.error !== undefined ||
        data.kind !==
          (instances
            ? "compute#instanceAggregatedList"
            : "compute#firewallList")
      )
        throw new Error("Invalid response");
      const noResults = object(data.warning)?.code === "NO_RESULTS_ON_PAGE";
      let partial =
        (data.warning !== undefined && !noResults) ||
        (data.unreachables !== undefined &&
          (!Array.isArray(data.unreachables) || data.unreachables.length > 0));
      const items: unknown[] = [];
      if (instances) {
        const scopes = object(data.items);
        if (data.items !== undefined && !scopes)
          throw new Error("Invalid response");
        for (const [scope, value] of Object.entries(scopes || {})) {
          const group = object(value);
          if (!group) {
            partial = true;
            continue;
          }
          if (
            group.warning !== undefined &&
            object(group.warning)?.code !== "NO_RESULTS_ON_PAGE"
          )
            partial = true;
          if (group.instances === undefined && group.warning === undefined)
            partial = true;
          if (
            group.instances !== undefined &&
            !Array.isArray(group.instances)
          ) {
            partial = true;
            continue;
          }
          for (const value of Array.isArray(group.instances)
            ? group.instances
            : []) {
            const item = object(value);
            const identity = resourceIdentity(item?.selfLink, connection, true);
            if (identity && scope !== `zones/${identity.location}`)
              throw new ScopeError();
            items.push(value);
          }
        }
      } else {
        if (data.items !== undefined && !Array.isArray(data.items))
          throw new Error("Invalid response");
        items.push(...(Array.isArray(data.items) ? data.items : []));
      }
      return { items, token: data.nextPageToken, partial };
    };
    const instances = await collectService(
      "Compute Engine instances",
      signal,
      (page) => read(true, page),
    );
    const firewalls = await collectService(
      "VPC firewall rules",
      signal,
      (page) => read(false, page),
    );
    const resources: CloudResource[] = [];
    const findings: DiscoveryFinding[] = [];
    const seen = new Set<string>();
    for (const list of [instances, firewalls])
      for (const value of list.items) {
        const item = object(value);
        const isInstance = list === instances;
        const identity = resourceIdentity(
          item?.selfLink,
          connection,
          isInstance,
        );
        if (!item || !identity || item.name !== identity.name) {
          list.service.status = "partial";
          continue;
        }
        if (seen.has(identity.id)) {
          list.service.status = "partial";
          continue;
        }
        seen.add(identity.id);
        const metadata = labels(item.labels);
        const resource: CloudResource = {
          ...identity,
          type: isInstance ? "GCP.Compute/Instance" : "GCP.Compute/Firewall",
          resourceGroup: connection.projectId,
          tags: metadata.values,
        };
        resources.push(resource);
        list.service.count++;
        if (isInstance)
          findings.push(...metadataFinding(resource, metadata.known));
        if (isInstance && publicAddress(item))
          findings.push(publicIpFinding(resource));
        if (
          !isInstance &&
          item.direction === "INGRESS" &&
          item.disabled !== true &&
          Array.isArray(item.allowed) &&
          item.allowed.some(
            (rule) => typeof object(rule)?.IPProtocol === "string",
          ) &&
          Array.isArray(item.sourceRanges) &&
          item.sourceRanges.some(
            (source) => source === "0.0.0.0/0" || source === "::/0",
          )
        )
          findings.push(ingressFinding(resource));
      }
    return finishSnapshot(resources, findings, [instances, firewalls]);
  }
}
