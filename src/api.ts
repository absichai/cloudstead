import type {
  AuditEvent,
  CloudResource,
  Connection,
  Incident,
  Monitor,
  Run,
  User,
} from "../server/contracts";
export type Session = {
  user: User | null;
  demoAvailable: boolean;
  modelConfigured: boolean;
  workspaceName: string;
};
export type Overview = {
  connections: Connection[];
  resources: CloudResource[];
  runs: Run[];
  monitors: Monitor[];
  incidents: Incident[];
  audit: AuditEvent[];
  user: User;
  modelConfigured: boolean;
  workspaceName: string;
};
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response
    .json()
    .catch(() => ({ error: `Request failed (${response.status})` }));
  if (!response.ok)
    throw new Error(result.error || `Request failed (${response.status})`);
  return result as T;
}
export function download(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
