import {
  Activity,
  ArrowUpRight,
  Box,
  Cloud,
  CodeXml,
  Cpu,
  Layers3,
  Radar,
  ShieldCheck,
} from "lucide-react";
import type { Mission } from "../server/mission-contracts";
import { agentActivity, type AgentId } from "./agent-activity";
import { agents } from "./overview";
import { useWorkspace } from "./workspace";
import { c } from "./copy";
import { m } from "./mission-copy";

export type SpecialistId = "scout" | "architect" | "reviewer";

export function AgentNetwork({
  missions,
  missionError,
  onAgent,
  onCore,
}: {
  missions: Mission[];
  missionError: string;
  onAgent: (id: AgentId | SpecialistId) => void;
  onCore: () => void;
}) {
  const { data, connectionId, navigate } = useWorkspace();
  const connection = data.connections.find((item) => item.id === connectionId);
  const runs = data.runs.filter((item) => item.connectionId === connectionId);
  const pending = runs.filter(
    (item) => item.status === "awaiting_approval",
  ).length;
  const active = runs.filter((item) =>
    ["queued", "planning", "applying"].includes(item.status),
  ).length;
  const specialistStatus = !connection
    ? c.noConnection
    : missionError
      ? m.activityUnavailable
      : m.onDemand;
  const nodes = [
    {
      id: "scout" as const,
      name: m.scout,
      role: m.networkRoles.scout,
      Icon: Radar,
      status: connection ? m.onDemand : c.noConnection,
      tone: "idle",
    },
    {
      id: "provisioner" as const,
      name: c.provisioner,
      role: m.networkRoles.provisioner,
      Icon: Box,
    },
    {
      id: "architect" as const,
      name: m.architect,
      role: m.networkRoles.architect,
      Icon: Layers3,
      status: specialistStatus,
      tone: "idle",
    },
    {
      id: "terraform" as const,
      name: c.terraform,
      role: m.networkRoles.terraform,
      Icon: CodeXml,
    },
    {
      id: "reviewer" as const,
      name: m.reviewer,
      role: m.networkRoles.reviewer,
      Icon: ShieldCheck,
      status: missionError
        ? m.activityUnavailable
        : !connection
          ? c.noConnection
          : missions[0]?.review.verdict === "blocked"
            ? m.networkReviewBlocked
            : m.onDemand,
      tone: missions[0]?.review.verdict === "blocked" ? "attention" : "idle",
    },
    {
      id: "watch" as const,
      name: c.watch,
      role: m.networkRoles.watch,
      Icon: Activity,
    },
  ];
  return (
    <section
      className="agent-network"
      aria-label={m.network}
      aria-describedby="network-description"
    >
      <div className="network-toolbar">
        <div>
          <span className="network-kicker">{m.network}</span>
          <h2>{m.networkHeading}</h2>
        </div>
        <span className="network-mode">
          {connection?.mode === "sandbox"
            ? c.sandboxMap
            : connection
              ? c.liveMap
              : c.noConnection}
        </span>
      </div>
      <p id="network-description" className="sr-only">
        {m.networkDescription}
      </p>
      <div className="network-canvas">
        <svg
          className="network-wires"
          viewBox="0 0 1000 560"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g className="network-traces">
            <path d="M200 106 H342 L402 166 V236 L460 280" />
            <path d="M800 106 H658 L598 166 V236 L540 280" />
            <path d="M200 280 H460" />
            <path d="M800 280 H540" />
            <path d="M200 454 H342 L402 394 V324 L460 280" />
            <path d="M800 454 H658 L598 394 V324 L540 280" />
          </g>
          <g className="network-terminal-points">
            <circle cx="342" cy="106" r="3" />
            <circle cx="658" cy="106" r="3" />
            <circle cx="342" cy="454" r="3" />
            <circle cx="658" cy="454" r="3" />
            <circle cx="402" cy="280" r="3" />
            <circle cx="598" cy="280" r="3" />
          </g>
        </svg>
        <div className="core-orbit" aria-hidden="true" />
        <button
          className="network-core"
          onClick={onCore}
          aria-label={`${m.core}: ${m.openCore}`}
          aria-haspopup="dialog"
        >
          <span className="core-chip" aria-hidden="true">
            <Cpu />
            <span className="core-leds">
              <i />
              <i />
              <i />
            </span>
          </span>
          <small>{m.orchestrator}</small>
          <strong>{m.core}</strong>
          <span className="core-action">
            {m.openCore}
            <ArrowUpRight size={13} />
          </span>
        </button>
        {nodes.map((node, index) => {
          const existing = agents.find((agent) => agent.id === node.id);
          const activity = existing
            ? agentActivity(data, connectionId, existing.id)
            : null;
          return (
            <button
              key={node.id}
              className={`network-agent network-slot-${index} network-agent-${node.id}`}
              onClick={() => onAgent(node.id)}
              aria-label={`${node.name}: ${c.agentActivityHint}`}
              aria-haspopup="dialog"
            >
              <span className="agent-circuit-avatar" aria-hidden="true">
                <node.Icon size={27} />
                <i />
              </span>
              <small>{node.role}</small>
              <strong>{node.name}</strong>
              <span
                className={`network-status network-status-${activity?.status || node.tone}`}
              >
                <i />
                {activity ? c.agentStates[activity.status] : node.status}
              </span>
              <ArrowUpRight
                className="network-node-arrow"
                size={14}
                aria-hidden="true"
              />
            </button>
          );
        })}
        <div className="network-queue">
          <span>
            {active} {m.activeRuns}
          </span>
          <span>
            {pending} {m.awaitingApproval}
          </span>
        </div>
      </div>
      <footer className="network-footer">
        <button
          className="network-scope"
          onClick={() => navigate("connections")}
        >
          <Cloud size={17} />
          <span>{connection?.name || c.connectAzure}</span>
          <ArrowUpRight size={14} />
        </button>
        <span>
          <ShieldCheck size={14} />
          {m.networkApproval}
        </span>
      </footer>
    </section>
  );
}
