import type { ComputeSnapshot, CloudResource } from "./contracts.js";
import type { DiscoveryFinding } from "./discovery.js";
import { AppError, digest } from "./security.js";

export const MAX_BYTES = 8_000_000;
export class ScopeError extends AppError {
  constructor() {
    super(
      502,
      "Cloud response does not match the selected account or project scope.",
    );
  }
}
export function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
export function shortText(value: unknown, max = 120): string | null {
  return typeof value === "string" &&
    value.length <= max &&
    !Array.from(value).some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    )
    ? value
    : null;
}
export async function boundedFetch(
  url: URL,
  init: RequestInit,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const response = await fetcher(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new AppError(502, "Cloud redirect rejected.");
  }
  if (Number(response.headers.get("content-length")) > MAX_BYTES) {
    await response.body?.cancel();
    throw new AppError(502, "Cloud response exceeds the supported size.");
  }
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (reader)
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > MAX_BYTES) {
          await reader.cancel();
          throw new AppError(502, "Cloud response exceeds the supported size.");
        }
        chunks.push(chunk.value);
      }
    } finally {
      reader.releaseLock();
    }
  // Response has already been decompressed by fetch; do not forward its encoding or size.
  const headers = new Headers(response.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  return new Response(response.status === 204 ? null : Buffer.concat(chunks), {
    status: response.status,
    headers,
  });
}
export type Page = { items: unknown[]; token?: unknown; partial?: boolean };
export async function collectService(
  name: string,
  signal: AbortSignal,
  read: (token?: string) => Promise<Page>,
) {
  const items: unknown[] = [];
  const seen = new Set<string>();
  let token: string | undefined;
  let status: "complete" | "partial" | "unavailable" = "complete";
  let truncated = false;
  let pages = 0;
  try {
    for (; pages < 20; pages++) {
      signal.throwIfAborted();
      const page = await read(token);
      if (page.partial) status = "partial";
      const remaining = 2000 - items.length;
      items.push(...page.items.slice(0, remaining));
      if (page.items.length > remaining) {
        truncated = true;
        status = "partial";
        break;
      }
      if (page.token === undefined || page.token === null || page.token === "")
        break;
      if (
        typeof page.token !== "string" ||
        page.token.length > 8192 ||
        seen.has(page.token)
      ) {
        status = "partial";
        break;
      }
      seen.add(page.token);
      token = page.token;
      if (items.length >= 2000 || pages === 19) {
        truncated = true;
        status = "partial";
        break;
      }
    }
  } catch (error) {
    if (error instanceof ScopeError) throw error;
    status = pages || items.length ? "partial" : "unavailable";
  }
  return { items, service: { name, status, count: 0 }, truncated };
}
export function finding(
  resourceId: string,
  code: string,
  fields: Omit<DiscoveryFinding, "id" | "resourceId">,
): DiscoveryFinding {
  return {
    id: digest(`${resourceId}:${code}`).slice(0, 24),
    resourceId,
    ...fields,
  };
}
export function metadataFinding(
  resource: CloudResource,
  known: boolean,
): DiscoveryFinding[] {
  const missing = ["owner", "environment"].filter(
    (name) => !resource.tags[name]?.trim(),
  );
  if (!missing.length) return [];
  return [
    finding(resource.id, "ownership", {
      severity: "low",
      category: "governance",
      status: known ? "finding" : "unknown",
      title: known
        ? "Ownership metadata is incomplete"
        : "Ownership metadata is unavailable",
      explanation:
        "Owner and environment metadata help identify responsibility and context for this resource.",
      evidence: known
        ? `Missing metadata: ${missing.join(", ")}.`
        : "The provider did not return usable ownership metadata.",
      recommendation:
        "Review owner and environment tags or labels with the resource owner.",
    }),
  ];
}
export function publicIpFinding(resource: CloudResource): DiscoveryFinding {
  return finding(resource.id, "public-ip", {
    severity: "medium",
    category: "security",
    status: "finding",
    title: "Public IP assignment observed",
    explanation:
      "The instance has an external address configuration. This does not prove internet reachability.",
    evidence: "A public address was present in the instance configuration.",
    recommendation:
      "Confirm that an external address is required; review routing and effective network policies separately.",
  });
}
export function ingressFinding(resource: CloudResource): DiscoveryFinding {
  return finding(resource.id, "broad-ingress", {
    severity: "medium",
    category: "security",
    status: "finding",
    title: "Broad ingress rule observed",
    explanation:
      "An ingress allow rule includes all IPv4 or IPv6 addresses. Effective attachment, priority, routing and reachability were not evaluated.",
    evidence: "An ingress source range is 0.0.0.0/0 or ::/0.",
    recommendation:
      "Review the rule's protocol, ports and targets and narrow sources when appropriate.",
  });
}
export function finishSnapshot(
  resources: CloudResource[],
  findings: DiscoveryFinding[],
  lists: Awaited<ReturnType<typeof collectService>>[],
): ComputeSnapshot {
  if (lists.every((list) => list.service.status === "unavailable"))
    throw new AppError(
      502,
      "Cloud inventory could not be read. Check credentials, expiry, scoped read permissions and connectivity.",
    );
  const partial = lists.some((list) => list.service.status !== "complete");
  return {
    resources,
    findings,
    checkedAt: new Date().toISOString(),
    coverage: {
      status: partial ? "partial" : "complete",
      services: lists.map((list) => list.service),
      truncated: lists.some((list) => list.truncated),
      warnings: lists
        .filter((list) => list.service.status !== "complete")
        .map(
          (list) =>
            `${list.service.name} inventory is ${list.service.status}; missing results must not be interpreted as absent or safe resources.`,
        ),
    },
  };
}
