import { useState, useEffect } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Cloud,
  ShieldCheck,
  Plus,
  Clock3,
  Activity,
  CodeXml,
} from "lucide-react";
import { c } from "./copy";
import { cloud } from "./cloud-copy";
import { isAzureConnection } from "../server/providers";
import { agents, RunTable } from "./overview";
import { agentActivity, type AgentId } from "./agent-activity";
import {
  AgentNetwork,
  AgentPortrait,
  type SpecialistId,
} from "./agent-network";
import { useWorkspace } from "./workspace";
import { date, Empty, Modal, PageHeading, Status } from "./ui";
import "./home.css";
import "./missions.css";
import type { Mission } from "../server/mission-contracts";
import { api } from "./api";
import { m } from "./mission-copy";
import { CloudAudit } from "./discovery";
import { MissionWizard, MissionDetail } from "./missions";

export function HomePage({ onRequest }: { onRequest: () => void }) {
  const { data, connectionId, canWrite, navigate, openRun } = useWorkspace();
  const [selected, setSelected] = useState<AgentId | null>(null);
  const [missionKind, setMissionKind] = useState<
    "webapp" | "terraform-review" | null
  >(null);
  const [audit, setAudit] = useState<"latest" | "run" | null>(null);
  const [coreOpen, setCoreOpen] = useState(false);
  const [specialist, setSpecialist] = useState<Exclude<
    SpecialistId,
    "scout"
  > | null>(null);
  const [mission, setMission] = useState<Mission | null>(null);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [missionError, setMissionError] = useState("");
  useEffect(() => {
    let current = true;
    if (
      !connectionId ||
      data.connections.some(
        (item) => item.id === connectionId && !isAzureConnection(item),
      )
    ) {
      setMissions([]);
      setMissionError("");
      return;
    }
    api<Mission[]>(`/missions?connectionId=${encodeURIComponent(connectionId)}`)
      .then((items) => {
        if (current) {
          setMissions(items);
          setMissionError("");
        }
      })
      .catch((error) => {
        if (current) setMissionError(error.message);
      });
    return () => {
      current = false;
    };
  }, [connectionId, data.runs, data.connections]);
  const connection = data.connections.find((item) => item.id === connectionId);
  const readOnly = !!connection && !isAzureConnection(connection);
  const runs = data.runs.filter((run) => run.connectionId === connectionId);
  const pending = runs.filter((run) => run.status === "awaiting_approval");
  const visibleMissions = missions.filter(
    (item) => item.connectionId === connectionId,
  );
  const specialistMissions =
    specialist === "architect"
      ? visibleMissions.filter((item) => item.kind === "webapp")
      : visibleMissions;
  const missionActions = (
    <section className="mission-entry" aria-label={m.missions}>
      {(
        [
          {
            id: "audit",
            title: m.audit,
            body: m.auditBody,
            Icon: ShieldCheck,
          },
          { id: "webapp", title: m.webapp, body: m.webappBody, Icon: Cloud },
          {
            id: "terraform-review",
            title: m.terraform,
            body: m.terraformBody,
            Icon: CodeXml,
          },
        ] as const
      ).map((item) => (
        <button
          key={item.id}
          className={`mission-card mission-card-${item.id}`}
          disabled={
            !!connection && (!canWrite || readOnly) && item.id !== "audit"
          }
          onClick={() => {
            setCoreOpen(false);
            if (!connection) {
              navigate("connections");
              return;
            }
            if (item.id === "audit") setAudit("run");
            else setMissionKind(item.id);
          }}
        >
          <span className="mission-card-icon">
            <item.Icon size={24} />
          </span>
          <strong>{item.title}</strong>
          <p>
            {readOnly && item.id !== "audit" ? cloud.azureOnlyHint : item.body}
          </p>
          <ArrowRight size={19} />
        </button>
      ))}
    </section>
  );
  return (
    <div className="agent-home">
      <PageHeading title={m.title} subtitle={m.subtitle}>
        <button
          className="button primary"
          onClick={
            connection
              ? readOnly
                ? () => setAudit(canWrite ? "run" : "latest")
                : onRequest
              : () => navigate("connections")
          }
          disabled={!!connection && !canWrite && !readOnly}
        >
          <Plus size={18} />
          {connection ? (readOnly ? m.audit : c.newRequest) : cloud.connect}
        </button>
      </PageHeading>
      <AgentNetwork
        missions={visibleMissions}
        missionError={missionError}
        onCore={() => setCoreOpen(true)}
        onAgent={(id) => {
          if (id === "scout") {
            if (connection) setAudit("latest");
            else navigate("connections");
          } else if (id === "architect" || id === "reviewer") setSpecialist(id);
          else setSelected(id);
        }}
      />
      {missionActions}
      {!readOnly && (
        <>
          <section className="mission-history">
            <div className="home-section-heading">
              <h2>{m.missions}</h2>
              <span className="helper">{m.historyHint}</span>
            </div>
            {missionError && (
              <p className="error" role="alert">
                {missionError}
              </p>
            )}
            {visibleMissions.length ? (
              <div className="mission-history-list">
                {visibleMissions.slice(0, 5).map((item) => (
                  <button key={item.id} onClick={() => setMission(item)}>
                    <span className="mission-history-icon">
                      {item.kind === "webapp" ? (
                        <Cloud size={20} />
                      ) : (
                        <CodeXml size={20} />
                      )}
                    </span>
                    <span>
                      <strong>{item.title}</strong>
                      <small>{date(item.createdAt)}</small>
                    </span>
                    <span
                      className={`mission-status mission-status-${item.status}`}
                    >
                      {m.statusLabels[item.status] || c.statuses[item.status]}
                    </span>
                    <ArrowUpRight size={16} />
                  </button>
                ))}
              </div>
            ) : (
              !missionError && (
                <Empty title={m.noMissions} body={m.noMissionsBody} />
              )
            )}
          </section>
          <div className="home-bottom">
            <section className="home-latest">
              <div className="home-section-heading">
                <div>
                  <h2>{c.homeRecent}</h2>
                  <p>{c.homeRecentBody}</p>
                </div>
                <button
                  className="text-button"
                  onClick={() => navigate("runs")}
                >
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
                {pending.length ? (
                  <Clock3 size={23} />
                ) : (
                  <ShieldCheck size={23} />
                )}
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
        </>
      )}
      {readOnly && <p className="helper">{cloud.readOnlyHint}</p>}
      {coreOpen && (
        <Modal title={m.core} onClose={() => setCoreOpen(false)} wide>
          <div className="modal-body core-control">
            <span className="crew-eyebrow">{m.orchestrator}</span>
            <p>{readOnly ? cloud.readOnlyHint : m.coreBody}</p>
            {missionActions}
            {pending.length > 0 && (
              <button
                className="button secondary"
                onClick={() => {
                  setCoreOpen(false);
                  openRun(pending[0].id);
                }}
              >
                {c.needsApproval} · {pending.length}
                <ArrowRight size={16} />
              </button>
            )}
            {!readOnly && (
              <>
                <h3>{m.missions}</h3>
                {missionError ? (
                  <p role="alert" className="error">
                    {missionError}
                  </p>
                ) : visibleMissions.length ? (
                  <MissionActivityList
                    missions={visibleMissions.slice(0, 5)}
                    onSelect={(item) => {
                      setCoreOpen(false);
                      setMission(item);
                    }}
                  />
                ) : (
                  <Empty title={m.noMissions} body={m.noMissionsBody} />
                )}
              </>
            )}
          </div>
        </Modal>
      )}
      {specialist && (
        <Modal
          title={`${m[specialist]} · ${c.agentActivity}`}
          onClose={() => setSpecialist(null)}
          wide
        >
          <div className="modal-body">
            <p className="activity-note">
              {readOnly ? cloud.readOnlyHint : m.specialistHistory}
            </p>
            <button
              className="button primary"
              disabled={!!connection && (!canWrite || readOnly)}
              onClick={() => {
                setSpecialist(null);
                if (!connection) navigate("connections");
                else
                  setMissionKind(
                    specialist === "architect" ? "webapp" : "terraform-review",
                  );
              }}
            >
              {!connection
                ? cloud.connect
                : specialist === "architect"
                  ? m.webapp
                  : m.terraform}
              <ArrowRight size={16} />
            </button>
            {missionError ? (
              <p role="alert" className="error">
                {missionError}
              </p>
            ) : specialistMissions.length ? (
              <MissionActivityList
                missions={specialistMissions}
                onSelect={(item) => {
                  setSpecialist(null);
                  setMission(item);
                }}
              />
            ) : (
              <Empty title={m.noAgentMissions} body={m.noAgentMissionsBody} />
            )}
          </div>
        </Modal>
      )}
      {audit && connection && (
        <CloudAudit
          connectionId={connection.id}
          autoRun={audit === "run" && canWrite}
          onClose={() => setAudit(null)}
        />
      )}
      {missionKind && (
        <MissionWizard
          kind={missionKind}
          onClose={() => setMissionKind(null)}
          onCreated={(item) => {
            setMissionKind(null);
            setMission(item);
            setMissions((previous) => [
              item,
              ...previous.filter((existing) => existing.id !== item.id),
            ]);
          }}
        />
      )}
      {mission && (
        <MissionDetail initial={mission} onClose={() => setMission(null)} />
      )}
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

function MissionActivityList({
  missions,
  onSelect,
}: {
  missions: Mission[];
  onSelect: (mission: Mission) => void;
}) {
  return (
    <ul className="activity-list">
      {missions.map((item) => (
        <li key={item.id}>
          <button className="activity-run" onClick={() => onSelect(item)}>
            <span>
              <strong>{item.title}</strong>
              <small>{date(item.createdAt)}</small>
            </span>
            <span className={`mission-status mission-status-${item.status}`}>
              {m.statusLabels[item.status]}
            </span>
            <ArrowUpRight size={16} />
          </button>
        </li>
      ))}
    </ul>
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
  const readOnly = !!connection && !isAzureConnection(connection);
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
          <span
            className={`crew-status crew-status-${readOnly ? "idle" : activity.status}`}
          >
            <i />
            {readOnly ? cloud.azureOnly : c.agentStates[activity.status]}
          </span>
          <h3>{c.agentRoles[id]}</h3>
          <p>{readOnly ? cloud.readOnlyHint : agent.detail}</p>
          <small>{connection?.name || c.noConnection}</small>
        </div>
      </div>
      <div className="activity-actions">
        <button
          className="button primary"
          disabled={
            id === "provisioner" && !!connection && (!canWrite || readOnly)
          }
          onClick={() => {
            onClose();
            if (!connection) navigate("connections");
            else if (id === "provisioner") onRequest();
            else navigate(id === "terraform" ? "runs" : "monitoring");
          }}
        >
          {!connection
            ? cloud.connect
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
