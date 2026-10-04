import { useState, type FormEvent } from "react";
import {
  Activity,
  Plus,
  RefreshCw,
  Pause,
  Play,
  FlaskConical,
  ArrowUpRight,
} from "lucide-react";
import type { Monitor, Run } from "../server/contracts";
import { api } from "./api";
import { c } from "./copy";
import { cloud, connectionLabel } from "./cloud-copy";
import { isAzureConnection } from "../server/providers";
import {
  date,
  Empty,
  Field,
  Modal,
  PageHeading,
  Panel,
  Spinner,
  Status,
} from "./ui";
import { ConnectionSelect, useWorkspace } from "./workspace";
export function MonitoringPage() {
  const { data, connectionId, canWrite, act, busy, openRun } = useWorkspace();
  const selected = data.connections.find((item) => item.id === connectionId);
  const readOnly = !!selected && !isAzureConnection(selected);
  const [create, setCreate] = useState(false);
  return (
    <>
      <PageHeading title={c.monitoring} subtitle={c.monitoringSubtitle}>
        {canWrite && (
          <button
            className="button primary"
            disabled={readOnly}
            onClick={() => setCreate(true)}
          >
            <Plus size={18} />
            {c.newMonitor}
          </button>
        )}
      </PageHeading>
      {readOnly && <p className="info-bar">{cloud.readOnlyHint}</p>}
      <Panel title={c.monitors}>
        {data.monitors.length ? (
          <div className="monitor-list">
            {data.monitors.map((m) => {
              const connection = data.connections.find(
                (x) => x.id === m.connectionId,
              );
              return (
                <article className="monitor-row" key={m.id}>
                  <div className="monitor-heading">
                    <Activity size={22} />
                    <div>
                      <h3>{m.name}</h3>
                      <p>
                        {connection?.name} ·{" "}
                        {connection
                          ? connectionLabel(connection)
                          : c.noConnection}
                      </p>
                    </div>
                    <Status value={m.enabled ? m.status : c.paused} />
                  </div>
                  <p className="resource-path">{m.resourceId}</p>
                  <div className="monitor-stats">
                    <span>
                      {c.lastValue}
                      <strong>
                        {m.lastValue === null ? "—" : m.lastValue}
                      </strong>
                    </span>
                    <span>
                      {c.threshold}
                      <strong>{m.threshold}</strong>
                    </span>
                    <span>
                      {c.breaches}
                      <strong>
                        {m.breaches} / {m.consecutive}
                      </strong>
                    </span>
                    <span>
                      {c.checked}
                      <strong>{date(m.lastChecked)}</strong>
                    </span>
                  </div>
                  {m.error && <p className="error">{m.error}</p>}
                  {canWrite && connection && isAzureConnection(connection) && (
                    <div className="button-row">
                      <button
                        className="button secondary small"
                        disabled={busy || !m.enabled}
                        onClick={() =>
                          void act(() => api(`/monitors/${m.id}/check`, {}))
                        }
                      >
                        <RefreshCw size={15} />
                        {c.checkNow}
                      </button>
                      <button
                        className="button secondary small"
                        disabled={busy}
                        onClick={() =>
                          void act(() =>
                            api(`/monitors/${m.id}/toggle`, {
                              enabled: !m.enabled,
                            }),
                          )
                        }
                      >
                        {m.enabled ? <Pause size={15} /> : <Play size={15} />}{" "}
                        {m.enabled ? c.pause : c.enable}
                      </button>
                      {connection?.mode === "sandbox" && (
                        <button
                          className="button secondary small"
                          disabled={busy || !m.enabled}
                          onClick={() =>
                            void act(() =>
                              api(`/monitors/${m.id}/simulate`, {}),
                            )
                          }
                        >
                          <FlaskConical size={15} />
                          {c.simulate}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <Empty title={c.noMonitors} body={c.noMonitorsBody} />
        )}
      </Panel>
      <Panel title={c.incidents} className="section-gap">
        {data.incidents.length ? (
          <div>
            {data.incidents.map((incident) => (
              <article className="incident" key={incident.id}>
                <div className="incident-heading">
                  <div>
                    <h3>{incident.title}</h3>
                    <p>{date(incident.createdAt)}</p>
                  </div>
                  <Status value={incident.status} />
                </div>
                <p>{incident.evidence}</p>
                {incident.runId ? (
                  <button
                    className="button secondary small"
                    onClick={() => openRun(incident.runId!)}
                  >
                    {c.viewRun}
                    <ArrowUpRight size={15} />
                  </button>
                ) : (
                  canWrite &&
                  data.connections.some(
                    (item) =>
                      item.id === incident.connectionId &&
                      isAzureConnection(item),
                  ) &&
                  incident.status === "open" && (
                    <button
                      className="button secondary small"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () =>
                            api<Run>(`/incidents/${incident.id}/restart`, {}),
                          c.restartProposed,
                        ).then((run) => {
                          if (run) openRun(run.id);
                        })
                      }
                    >
                      {c.proposeRestart}
                      <ArrowUpRight size={15} />
                    </button>
                  )
                )}
              </article>
            ))}
          </div>
        ) : (
          <Empty title={c.noIncidents} body={c.noIncidentsBody} />
        )}
      </Panel>
      {create && <MonitorForm onClose={() => setCreate(false)} />}
    </>
  );
}
function MonitorForm({ onClose }: { onClose: () => void }) {
  const { connectionId, setConnectionId, act, busy, data } = useWorkspace();
  const [name, setName] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [threshold, setThreshold] = useState(5);
  const [consecutive, setConsecutive] = useState(2);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const target = data.connections.find((item) => item.id === connectionId);
    if (!target || !isAzureConnection(target)) return;
    const result = await act(
      () =>
        api<Monitor>("/monitors", {
          connectionId,
          name,
          resourceId,
          threshold,
          consecutive,
        }),
      c.monitorAdded,
    );
    if (result) onClose();
  }
  return (
    <Modal title={c.newMonitor} onClose={onClose}>
      <form onSubmit={submit} className="modal-body">
        <p className="helper">{c.monitorHint}</p>
        <label className="field">
          <span>{c.connection}</span>
          <ConnectionSelect
            azureOnly
            value={connectionId}
            onChange={setConnectionId}
          />
        </label>
        <Field
          label={c.monitorName}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={100}
        />
        <Field
          label={c.resourceId}
          value={resourceId}
          onChange={(e) => setResourceId(e.target.value)}
          list="app-resources"
          required
          maxLength={2048}
        />
        <datalist id="app-resources">
          {data.resources
            .filter(
              (r, i, all) =>
                r.type.toLowerCase() === "microsoft.web/sites" &&
                all.findIndex((x) => x.id === r.id) === i,
            )
            .map((r) => (
              <option value={r.id} key={r.id}>
                {r.name}
              </option>
            ))}
        </datalist>
        <div className="form-grid">
          <Field
            label={c.threshold}
            type="number"
            min={1}
            max={1000000}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            required
          />
          <Field
            label={c.consecutive}
            type="number"
            min={1}
            max={10}
            value={consecutive}
            onChange={(e) => setConsecutive(Number(e.target.value))}
            required
          />
        </div>
        <div className="form-actions">
          <button className="button secondary" type="button" onClick={onClose}>
            {c.cancel}
          </button>
          <button className="button primary" disabled={busy || !connectionId}>
            {busy ? <Spinner /> : <Plus size={17} />} {c.create}
          </button>
        </div>
      </form>
    </Modal>
  );
}
