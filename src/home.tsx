import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Cloud,
  ShieldCheck,
  Plus,
  Clock3,
  Activity,
  Box,
  CodeXml,
} from "lucide-react";
import { c } from "./copy";
import { agents, RunTable } from "./overview";
import { agentActivity, type AgentId } from "./agent-activity";
import { useWorkspace } from "./workspace";
import { date, Empty, Modal, PageHeading, Status } from "./ui";
import "./home.css";

function AgentPortrait({ id }: { id: AgentId }) {
  const Icon =
    id === "provisioner" ? Box : id === "terraform" ? CodeXml : Activity;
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

export function HomePage({ onRequest }: { onRequest: () => void }) {
  const { data, connectionId, canWrite, navigate, openRun } = useWorkspace();
  const [selected, setSelected] = useState<AgentId | null>(null);
  const connection = data.connections.find((item) => item.id === connectionId);
  const runs = data.runs.filter((run) => run.connectionId === connectionId);
  const pending = runs.filter((run) => run.status === "awaiting_approval");
  return (
    <div className="agent-home">
      <PageHeading title={c.homeTitle} subtitle={c.homeSubtitle}>
        <button
          className="button primary"
          onClick={connection ? onRequest : () => navigate("connections")}
          disabled={!!connection && !canWrite}
        >
          <Plus size={18} />
          {connection ? c.newRequest : c.connectAzure}
        </button>
      </PageHeading>
      <section className="crew-workspace" aria-label={c.mapTitle}>
        <div className="crew-toolbar">
          <div>
            <span className="crew-eyebrow">{c.workflowMap}</span>
            <h2>{c.mapTitle}</h2>
          </div>
          <span className="crew-mode">
            <i />
            {connection
              ? connection.mode === "sandbox"
                ? c.sandboxMap
                : c.liveMap
              : c.noConnection}
          </span>
        </div>
        <p className="sr-only" id="crew-description">
          {c.mapDescription}
        </p>
        <div className="crew-map" aria-describedby="crew-description">
          <svg
            className="crew-wires"
            viewBox="0 0 1000 550"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="crew-arrow"
                markerWidth="7"
                markerHeight="7"
                refX="6"
                refY="3.5"
                orient="auto"
              >
                <path d="M0 0 L6 3.5 L0 7" fill="none" stroke="currentColor" />
              </marker>
            </defs>
            <path
              className="wire-build"
              d="M285 165 H715"
              markerEnd="url(#crew-arrow)"
            />
            <path
              className="wire-apply"
              d="M820 235 V290 Q820 315 790 315 H595"
              markerEnd="url(#crew-arrow)"
            />
            <path
              className="wire-watch"
              d="M500 343 V405"
              markerEnd="url(#crew-arrow)"
            />
            <path
              className="wire-recovery"
              d="M598 455 H875 Q905 455 905 425 V340 Q905 315 880 315 H820"
              markerEnd="url(#crew-arrow)"
            />
          </svg>
          <span className="wire-label label-build">{c.planConnection}</span>
          <span className="wire-label label-watch">{c.metricsConnection}</span>
          <span className="wire-label label-apply">{c.approvalConnection}</span>
          <span className="wire-label label-recovery">
            {c.restartConnection}
          </span>
          <div className="cloud-hub">
            <span className="cloud-hub-icon">
              <Cloud size={38} />
            </span>
            <strong>
              {connection?.mode === "sandbox" ? c.sandbox : c.azure}
            </strong>
            <span>{c.cloudEnvironment}</span>
          </div>
          {agents.map((agent, index) => {
            const activity = agentActivity(data, connectionId, agent.id);
            return (
              <button
                key={agent.id}
                className={`crew-node node-${agent.id}`}
                onClick={() => setSelected(agent.id)}
                aria-label={`${agent.name}: ${c.agentActivityHint}`}
                aria-haspopup="dialog"
              >
                <span className="node-number">0{index + 1}</span>
                <AgentPortrait id={agent.id} />
                <span className="node-role">{c.agentRoles[agent.id]}</span>
                <strong>{agent.name}</strong>
                <span className={`crew-status crew-status-${activity.status}`}>
                  <i />
                  {c.agentStates[activity.status]}
                </span>
                <span className="node-link">
                  {c.agentActivityHint}
                  <ArrowUpRight size={14} />
                </span>
              </button>
            );
          })}
        </div>
        <div className="crew-caption">
          <span>
            <ShieldCheck size={17} />
            {c.approvalGate}
          </span>
          <span>{c.mapHint}</span>
        </div>
        <details className="crew-flow">
          <summary>{c.workflowExplanation}</summary>
          <p>{c.mapDescription}</p>
        </details>
        <div className="crew-scope">
          <Cloud size={19} />
          <div>
            <span>{c.mapScope}</span>
            <strong>{connection?.name || c.noConnection}</strong>
          </div>
          <p>{connection?.resourceGroup || c.noScope}</p>
          <button
            className="icon-button"
            aria-label={c.connections}
            onClick={() => navigate("connections")}
          >
            <ArrowUpRight size={19} />
          </button>
        </div>
      </section>
      <div className="home-bottom">
        <section className="home-latest">
          <div className="home-section-heading">
            <div>
              <h2>{c.homeRecent}</h2>
              <p>{c.homeRecentBody}</p>
            </div>
            <button className="text-button" onClick={() => navigate("runs")}>
              {c.allRuns}
              <ArrowRight size={16} />
            </button>
          </div>
          {runs.length ? (
            <RunTable runs={runs.slice(0, 4)} compact />
          ) : (
            <Empty title={c.noRuns} body={c.noRunsBody} />
          )}
        </section>
        <section
          className={`home-approval ${pending.length ? "has-pending" : ""}`}
        >
          <span className="approval-emblem">
            {pending.length ? <Clock3 size={23} /> : <ShieldCheck size={23} />}
          </span>
          <span className="crew-eyebrow">{c.policy}</span>
          <h2>{pending.length ? c.homeAttention : c.homeClear}</h2>
          <p>{pending.length ? c.homeAttentionBody : c.homeClearBody}</p>
          {pending.length > 0 && (
            <button
              className="button secondary"
              onClick={() => openRun(pending[0].id)}
            >
              {c.needsApproval}
              <span className="approval-total">{pending.length}</span>
              <ArrowRight size={16} />
            </button>
          )}
        </section>
      </div>
      {selected && (
        <AgentActivity
          key={`${selected}-${connectionId}`}
          id={selected}
          onClose={() => setSelected(null)}
          onRequest={onRequest}
        />
      )}
    </div>
  );
}

function AgentActivity({
  id,
  onClose,
  onRequest,
}: {
  id: AgentId;
  onClose: () => void;
  onRequest: () => void;
}) {
  const { data, connectionId, canWrite, navigate, openRun } = useWorkspace();
  const [tab, setTab] = useState<"runs" | "monitoring" | "events">(
    id === "watch" ? "monitoring" : "runs",
  );
  const agent = agents.find((item) => item.id === id)!;
  const activity = agentActivity(data, connectionId, id);
  const connection = data.connections.find((item) => item.id === connectionId);
  const tabs = [
    { id: "runs", label: c.activityRuns, count: activity.runs.length },
    ...(id === "watch"
      ? [
          {
            id: "monitoring",
            label: c.activityHealth,
            count: activity.monitors.length,
          },
        ]
      : []),
    { id: "events", label: c.activityEvents, count: activity.audit.length },
  ] as const;
  return (
    <Modal title={`${agent.name} · ${c.agentActivity}`} onClose={onClose} wide>
      <div className="agent-activity-intro">
        <AgentPortrait id={id} />
        <div>
          <span className={`crew-status crew-status-${activity.status}`}>
            <i />
            {c.agentStates[activity.status]}
          </span>
          <h3>{c.agentRoles[id]}</h3>
          <p>{agent.detail}</p>
          <small>{connection?.name || c.noConnection}</small>
        </div>
      </div>
      <div className="activity-actions">
        <button
          className="button primary"
          disabled={id === "provisioner" && !!connection && !canWrite}
          onClick={() => {
            onClose();
            if (!connection) navigate("connections");
            else if (id === "provisioner") onRequest();
            else navigate(id === "terraform" ? "runs" : "monitoring");
          }}
        >
          {!connection
            ? c.connectAzure
            : id === "provisioner"
              ? c.openComposer
              : id === "terraform"
                ? c.openRuns
                : c.openMonitoring}
          <ArrowUpRight size={16} />
        </button>
      </div>
      <div className="tabs activity-tabs" aria-label={c.agentActivity}>
        {tabs.map((item) => (
          <button
            key={item.id}
            className={tab === item.id ? "active" : ""}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id as typeof tab)}
          >
            {item.label}
            <span>{item.count}</span>
          </button>
        ))}
      </div>
      <div className="activity-content">
        {tab === "runs" && (
          <>
            <p className="activity-note">{c.allActivity}</p>
            {activity.runs.length ? (
              <ul className="activity-list">
                {activity.runs.map((run) => (
                  <li key={run.id}>
                    <button
                      className="activity-run"
                      onClick={() => {
                        onClose();
                        openRun(run.id);
                      }}
                    >
                      <CodeXml size={19} />
                      <span>
                        <strong>{run.title}</strong>
                        <small>{date(run.updatedAt)}</small>
                      </span>
                      <Status value={run.status} />
                      <ArrowUpRight size={17} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title={c.noAgentRuns} body={c.noAgentRunsBody} />
            )}
          </>
        )}
        {tab === "monitoring" && (
          <>
            <p className="activity-note">{c.watchDetail}</p>
            {activity.monitors.length ? (
              <ul className="activity-list">
                {activity.monitors.map((monitor) => (
                  <li className="activity-monitor" key={monitor.id}>
                    <Activity size={19} />
                    <div>
                      <strong>{monitor.name}</strong>
                      <small>
                        {c.checked}: {date(monitor.lastChecked)} · {c.lastValue}
                        : {monitor.lastValue ?? "—"}
                      </small>
                      {monitor.error && (
                        <p className="error">{monitor.error}</p>
                      )}
                    </div>
                    <Status
                      value={monitor.enabled ? monitor.status : "paused"}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title={c.noMonitors} body={c.noMonitorsBody} />
            )}
            {activity.incidents.length > 0 && (
              <>
                <h3 className="activity-subheading">{c.incidents}</h3>
                <ul className="activity-list">
                  {activity.incidents.map((incident) => (
                    <li className="activity-incident" key={incident.id}>
                      <div>
                        <strong>{incident.title}</strong>
                        <p>{incident.evidence}</p>
                        <small>{date(incident.createdAt)}</small>
                      </div>
                      <Status value={incident.status} />
                      {incident.runId && (
                        <button
                          className="text-button"
                          onClick={() => {
                            onClose();
                            openRun(incident.runId!);
                          }}
                        >
                          {c.viewRun}
                          <ArrowUpRight size={16} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {tab === "events" && (
          <>
            <p className="activity-note">{c.recentEventsNote}</p>
            {activity.audit.length ? (
              <ol className="agent-event-list">
                {activity.audit.map((event) => (
                  <li key={event.id}>
                    <span className="event-dot" />
                    <div>
                      <strong>{event.action}</strong>
                      <small>
                        {event.actor} · {date(event.createdAt)}
                      </small>
                      {event.detail && <p>{event.detail}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty title={c.noAgentEvents} body={c.noAgentEventsBody} />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
