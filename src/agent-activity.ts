import type { Overview } from "./api";

export type AgentId = "provisioner" | "terraform" | "watch";

export function agentActivity(
  data: Overview,
  connectionId: string,
  id: AgentId,
) {
  const connection = data.connections.find((item) => item.id === connectionId);
  const runs = data.runs.filter(
    (run) =>
      run.connectionId === connectionId &&
      (id === "watch"
        ? run.kind === "restart"
        : id === "terraform"
          ? run.kind === "terraform"
          : run.agent === "Provisioner"),
  );
  const monitors =
    id === "watch"
      ? data.monitors.filter((item) => item.connectionId === connectionId)
      : [];
  const incidents =
    id === "watch"
      ? data.incidents.filter((item) => item.connectionId === connectionId)
      : [];
  const targets = new Set(
    [...runs, ...monitors, ...incidents].map((item) => item.id),
  );
  const audit = data.audit.filter(
    (event) =>
      targets.has(event.target) ||
      (id === "provisioner" &&
        event.target === connectionId &&
        event.action === "agent.intent_interpreted"),
  );
  const active = runs.some((run) =>
    ["queued", "planning", "applying"].includes(run.status),
  );
  const pending = runs.filter((run) => run.status === "awaiting_approval");
  const attention =
    runs.some((run) => run.status === "uncertain") ||
    ["failed", "blocked"].includes(runs[0]?.status) ||
    incidents.some((incident) => incident.status === "open") ||
    monitors.some((monitor) => monitor.enabled && !!monitor.error);
  const status = !connection
    ? "disconnected"
    : connection.error
      ? "attention"
      : active
        ? "working"
        : pending.length
          ? "approval"
          : attention
            ? "attention"
            : id === "watch"
              ? monitors.some((monitor) => monitor.enabled)
                ? "watching"
                : "idle"
              : "ready";
  return { runs, monitors, incidents, audit, pending, status };
}
