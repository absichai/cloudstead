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
import { cloud, connectionLabel } from "./cloud-copy";
import { isAzureConnection } from "../server/providers";
import { m } from "./mission-copy";

export type SpecialistId = "scout" | "architect" | "reviewer";

export function AgentPortrait({ id }: { id: AgentId | SpecialistId | "core" }) {
  const Icon = {
    provisioner: Box,
    terraform: CodeXml,
    watch: Activity,
    scout: Radar,
    architect: Layers3,
    reviewer: ShieldCheck,
    core: Cpu,
  }[id];
  return (
    <span className={`agent-portrait portrait-${id}`} aria-hidden="true">
      <span className="portrait-orbit" />
      <span className="robot-antenna" />
      <span className="robot-head">
        <span className="robot-visor">
          <i />
          <i />
        </span>
      </span>
      <span className="robot-body">
        <Icon size={21} />
      </span>
      <span className="robot-arm arm-left" />
      <span className="robot-arm arm-right" />
      <span className="portrait-shadow" />
    </span>
  );
}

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
  const readOnly = !!connection && !isAzureConnection(connection);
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
      status: connection ? m.onDemand : c.noConnection,
      tone: "idle",
    },
    {
      id: "provisioner" as const,
      name: c.provisioner,
    },
    {
      id: "architect" as const,
      name: m.architect,
      status: specialistStatus,
      tone: "idle",
    },
    {
      id: "terraform" as const,
      name: c.terraform,
    },
    {
      id: "reviewer" as const,
      name: m.reviewer,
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
          <h2>{m.networkHeading}</h2>
        </div>
        <span className="network-mode">
          {connection ? connectionLabel(connection) : c.noConnection}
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
            <path d="M200 106 C360 106 330 220 460 260" />
            <path d="M800 106 C640 106 670 220 540 260" />
            <path d="M200 280 H460" />
            <path d="M800 280 H540" />
            <path d="M200 454 C360 454 330 340 460 300" />
            <path d="M800 454 C640 454 670 340 540 300" />
          </g>
        </svg>
        <button
          className="network-core"
          onClick={onCore}
          aria-label={`${m.core}: ${m.openCore}`}
          aria-haspopup="dialog"
        >
          <AgentPortrait id="core" />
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
              <AgentPortrait id={node.id} />
              <strong>{node.name}</strong>
              <span
                className={`network-status network-status-${readOnly && node.id !== "scout" ? "idle" : activity?.status || node.tone}`}
              >
                <i />
                {readOnly && node.id !== "scout"
                  ? cloud.azureOnly
                  : activity
                    ? c.agentStates[activity.status]
                    : node.status}
              </span>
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
          <span>{connection?.name || cloud.connect}</span>
          <ArrowUpRight size={14} />
        </button>
        <span>
          <ShieldCheck size={14} />
          {readOnly ? cloud.readOnly : m.networkApproval}
        </span>
      </footer>
    </section>
  );
}
