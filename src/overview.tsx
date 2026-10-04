import { useState, useEffect, type FormEvent } from "react";
import {
  Activity,
  Box,
  CodeXml,
  Send,
  ShieldCheck,
  ArrowUpRight,
  ChevronRight,
} from "lucide-react";
import type { Run } from "../server/contracts";
import { c } from "./copy";
import { cloud } from "./cloud-copy";
import { isAzureConnection, scopeLabel } from "../server/providers";
import { api } from "./api";
import { date, PageHeading, Panel, Spinner, Status, Field } from "./ui";
import { ConnectionSelect, useWorkspace } from "./workspace";
export const agents = [
  {
    id: "provisioner",
    name: c.provisioner,
    body: c.provisionerBody,
    detail: c.provisionerDetail,
    Icon: Box,
  },
  {
    id: "terraform",
    name: c.terraform,
    body: c.terraformBody,
    detail: c.terraformDetail,
    Icon: CodeXml,
  },
  {
    id: "watch",
    name: c.watch,
    body: c.watchBody,
    detail: c.watchDetail,
    Icon: Activity,
  },
] as const;
export function RunTable({
  runs,
  compact = false,
}: {
  runs: Run[];
  compact?: boolean;
}) {
  const { openRun } = useWorkspace();
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>{c.task}</th>
            {!compact && <th>{c.agent}</th>}
            <th>{c.status}</th>
            <th>{c.time}</th>
            <th>
              <span className="sr-only">{c.actions}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td>
                <button className="table-link" onClick={() => openRun(run.id)}>
                  {run.title}
                </button>
              </td>
              {!compact && <td>{run.agent}</td>}
              <td>
                <Status value={run.status} />
              </td>
              <td className="muted nowrap">{date(run.createdAt)}</td>
              <td>
                <button
                  className="icon-button"
                  onClick={() => openRun(run.id)}
                  aria-label={`${c.runDetails}: ${run.title}`}
                >
                  <ChevronRight size={16} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Composer({ onDone }: { onDone?: () => void }) {
  const {
    data,
    connectionId,
    setConnectionId,
    canWrite,
    busy,
    act,
    openRun,
    notify,
  } = useWorkspace();
  const [prompt, setPrompt] = useState("");
  const [guided, setGuided] = useState(false);
  const [blueprint, setBlueprint] = useState("resource-group");
  const [name, setName] = useState("");
  const [location, setLocation] = useState("westeurope");
  const connection = data.connections.find((c) => c.id === connectionId);
  const readOnly = !!connection && !isAzureConnection(connection);
  const scope = connection ? scopeLabel(connection) : "";
  useEffect(() => {
    setName(blueprint === "resource-group" ? scope : "");
  }, [blueprint, scope]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    const result = await act(() =>
      api<{ run: Run | null; message: string }>("/agent", {
        connectionId,
        prompt: guided ? `${blueprint}: ${name}` : prompt,
        ...(guided ? { blueprint, name, location } : {}),
      }),
    );
    if (result) {
      notify(result.message || c.requestSubmitted);
      setPrompt("");
      onDone?.();
      if (result.run) openRun(result.run.id);
    }
  }
  return (
    <section className="composer" id="request-composer">
      <h2>{c.composer}</h2>
      {!canWrite || readOnly ? (
        <p>{readOnly ? cloud.readOnlyHint : c.viewerHint}</p>
      ) : (
        <form onSubmit={submit}>
          <div className="composer-options">
            <label className="field">
              <span>{c.connection}</span>
              <ConnectionSelect
                azureOnly
                value={connectionId}
                onChange={setConnectionId}
              />
            </label>
            <label className="field">
              <span>{c.type}</span>
              <select
                aria-label={c.type}
                value={guided ? "guided" : "intent"}
                onChange={(e) => setGuided(e.target.value === "guided")}
              >
                <option value="intent">{c.intent}</option>
                <option value="guided">{c.guided}</option>
              </select>
            </label>
          </div>
          {guided ? (
            <div className="form-grid">
              <label className="field">
                <span>{c.blueprint}</span>
                <select
                  aria-label={c.blueprint}
                  value={blueprint}
                  onChange={(e) => setBlueprint(e.target.value)}
                >
                  <option value="resource-group">{c.group}</option>
                  <option value="storage">{c.storage}</option>
                  <option value="network">{c.network}</option>
                </select>
              </label>
              <Field
                label={c.resourceName}
                hint={
                  blueprint === "resource-group" ? c.groupScopeHint : undefined
                }
                readOnly={blueprint === "resource-group"}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={80}
              />
              <Field
                label={c.location}
                hint={c.locationHint}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                required
                maxLength={40}
              />
            </div>
          ) : (
            <label className="field">
              <span className="sr-only">{c.prompt}</span>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={c.promptPlaceholder}
                required
                rows={3}
                maxLength={2000}
              />
            </label>
          )}
          <div className="composer-bottom">
            <div className="examples">
              <span>{c.tryExample}</span>
              <button
                type="button"
                className="button small secondary"
                onClick={() => {
                  setGuided(true);
                  setBlueprint("resource-group");
                }}
              >
                {c.createGroup}
              </button>
              <button
                type="button"
                className="button small secondary"
                onClick={() => {
                  setGuided(false);
                  setPrompt("review resources");
                }}
              >
                {c.reviewResources}
              </button>
            </div>
            <button className="button primary" disabled={busy || !connectionId}>
              {busy ? <Spinner /> : <Send size={17} />}
              <span>{c.send}</span>
            </button>
          </div>
          <p className="helper">{c.requestHint}</p>
        </form>
      )}
    </section>
  );
}
export function ApprovalPolicy() {
  return (
    <Panel title={c.policy}>
      <div className="policy-body">
        <ShieldCheck size={34} />
        <div>
          <h3>{c.policyTitle}</h3>
          <p>{c.policyBody}</p>
        </div>
      </div>
      <dl className="policy-facts">
        <div>
          <dt>{c.destructive}</dt>
          <dd className="warning">{c.blocked}</dd>
        </div>
        <div>
          <dt>{c.credentials}</dt>
          <dd>{c.credentialsBody}</dd>
        </div>
      </dl>
    </Panel>
  );
}
export function AgentsPage() {
  const { data, navigate } = useWorkspace();
  return (
    <>
      <PageHeading title={c.agents} subtitle={c.agentsSubtitle} />
      <div className="info-bar">
        <ShieldCheck size={18} />
        {data.modelConfigured ? c.modelReady : c.modelOff}
      </div>
      <div className="stack">
        {agents.map(({ name, detail, Icon }, i) => (
          <Panel key={name}>
            <div className="agent-detail">
              <Icon size={34} />
              <div>
                <h2>{name}</h2>
                <p>{detail}</p>
              </div>
              <button
                className="button secondary"
                onClick={() =>
                  navigate(
                    i === 0 ? "overview" : i === 1 ? "runs" : "monitoring",
                  )
                }
              >
                {i === 0
                  ? c.openComposer
                  : i === 1
                    ? c.openRuns
                    : c.openMonitoring}
                <ArrowUpRight size={16} />
              </button>
            </div>
          </Panel>
        ))}
      </div>
      <div className="agents-policy">
        <ApprovalPolicy />
      </div>
    </>
  );
}
