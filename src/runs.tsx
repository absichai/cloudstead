import { useEffect, useState, type FormEvent } from "react";
import {
  Plus,
  Download,
  ShieldCheck,
  AlertTriangle,
  Search,
} from "lucide-react";
import type { Run, TerraformConfig } from "../server/contracts";
import { api, download } from "./api";
import { c } from "./copy";
import { cloud, connectionLabel } from "./cloud-copy";
import {
  isAzureConnection,
  isSimulated,
  scopeLabel,
} from "../server/providers";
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
import { RunTable } from "./overview";
export function RunsPage() {
  const { data, canWrite, connectionId } = useWorkspace();
  const selected = data.connections.find((item) => item.id === connectionId);
  const readOnly = !!selected && !isAzureConnection(selected);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [create, setCreate] = useState(false);
  const runs = data.runs.filter(
    (r) =>
      (status === "all" || r.status === status) &&
      `${r.title} ${r.agent}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <PageHeading title={c.runs} subtitle={c.runsSubtitle}>
        {canWrite && (
          <button
            className="button primary"
            disabled={readOnly}
            onClick={() => setCreate(true)}
          >
            <Plus size={18} />
            {c.importConfig}
          </button>
        )}
      </PageHeading>
      {readOnly && <p className="info-bar">{cloud.readOnlyHint}</p>}
      <div className="toolbar">
        <label className="search">
          <Search size={17} />
          <input
            aria-label={c.searchRuns}
            placeholder={c.searchRuns}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label={c.status}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">{c.allRuns}</option>
          {[
            "awaiting_approval",
            "queued",
            "planning",
            "applying",
            "succeeded",
            "failed",
            "blocked",
            "uncertain",
            "rejected",
          ].map((s) => (
            <option key={s} value={s}>
              {c.statuses[s]}
            </option>
          ))}
        </select>
      </div>
      <Panel>
        {runs.length ? (
          <RunTable runs={runs} />
        ) : (
          <Empty title={c.noRuns} body={c.noRunsBody} />
        )}
      </Panel>
      {create && <RunForm onClose={() => setCreate(false)} />}
    </>
  );
}
function RunForm({ onClose }: { onClose: () => void }) {
  const { data, connectionId, setConnectionId, busy, act, openRun, notify } =
    useWorkspace();
  const [title, setTitle] = useState("");
  const [config, setConfig] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    const target = data.connections.find((item) => item.id === connectionId);
    if (!target || !isAzureConnection(target)) return;
    let parsed: TerraformConfig;
    try {
      parsed = JSON.parse(config);
    } catch {
      notify(c.invalidJSON, true);
      return;
    }
    const run = await act(
      () => api<Run>("/runs", { connectionId, title, config: parsed }),
      c.planCreated,
    );
    if (run) {
      onClose();
      openRun(run.id);
    }
  }
  return (
    <Modal title={c.importConfig} onClose={onClose} wide>
      <form onSubmit={submit} className="modal-body">
        <div className="form-grid">
          <Field
            label={c.runTitle}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={160}
          />
          <label className="field">
            <span>{c.connection}</span>
            <ConnectionSelect
              azureOnly
              value={connectionId}
              onChange={setConnectionId}
            />
          </label>
        </div>
        <p className="helper">{c.configHint}</p>
        <label className="field">
          <span>{c.upload}</span>
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                if (file.size > 262144) {
                  notify(c.fileLarge, true);
                  return;
                }
                setConfig(await file.text());
              }
            }}
          />
        </label>
        <label className="field">
          <span>{c.config}</span>
          <textarea
            className="code-input"
            rows={12}
            value={config}
            onChange={(e) => setConfig(e.target.value)}
            required
            placeholder={
              '{\n  "resource": {\n    "azurerm_resource_group": {\n      "example": { "name": "example-rg", "location": "westeurope" }\n    }\n  }\n}'
            }
          />
        </label>
        <div className="form-actions">
          <button className="button secondary" type="button" onClick={onClose}>
            {c.cancel}
          </button>
          <button className="button primary" disabled={busy || !connectionId}>
            {busy ? <Spinner /> : <Plus size={17} />} {c.plan}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function RunDetail({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { data, act, busy, owner } = useWorkspace();
  const [run, setRun] = useState<Run | null>(
    data.runs.find((r) => r.id === id) || null,
  );
  const [loadError, setLoadError] = useState("");
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    const found = data.runs.find((r) => r.id === id);
    if (found) setRun(found);
  }, [data.runs, id]);
  useEffect(() => {
    let current = true;
    api<Run>(`/runs/${encodeURIComponent(id)}`)
      .then((r) => {
        if (current) setRun(r);
      })
      .catch((e) => {
        if (current) setLoadError(e.message);
      });
    return () => {
      current = false;
    };
  }, [id]);
  const connection = data.connections.find((c) => c.id === run?.connectionId);
  async function approve() {
    if (!run?.planHash || !connection || !isAzureConnection(connection)) return;
    const updated = await act(
      () => api<Run>(`/runs/${id}/approve`, { planHash: run.planHash }),
      c.applied,
    );
    if (updated) {
      setRun(updated);
      setConfirm(false);
    }
  }
  return (
    <Modal title={run?.title || c.runDetails} onClose={onClose} wide>
      <div className="modal-body">
        {loadError && (
          <p className="error" role="alert">
            {loadError}
          </p>
        )}
        {!run ? (
          <p>{c.loading}</p>
        ) : (
          <>
            <div className="run-status-line">
              <Status value={run.status} />
              <span className="connection-chip">
                {connection?.name} ·{" "}
                {connection ? connectionLabel(connection) : c.noConnection}
              </span>
            </div>
            {connection && isSimulated(connection) && (
              <div className="info-bar">{c.sandboxBody}</div>
            )}
            {run.status === "uncertain" && (
              <div className="error">
                <AlertTriangle size={18} />
                {c.uncertain}
              </div>
            )}
            <p>{run.summary}</p>
            {run.error && (
              <p className="error" role="alert">
                {run.error}
              </p>
            )}
            <dl className="detail-grid">
              <div>
                <dt>{c.agent}</dt>
                <dd>{run.agent}</dd>
              </div>
              <div>
                <dt>{c.created}</dt>
                <dd>{date(run.createdAt)}</dd>
              </div>
              <div>
                <dt>{c.requestedBy}</dt>
                <dd>{run.requestedBy}</dd>
              </div>
              <div>
                <dt>{c.approvedBy}</dt>
                <dd>{run.approvedBy || c.none}</dd>
              </div>
            </dl>
            <h3>{c.changes}</h3>
            {run.changes.length ? (
              <div className="changes">
                {run.changes.map((change, i) => (
                  <div className="change" key={`${change.address}-${i}`}>
                    <div className="change-heading">
                      <code>{change.address}</code>
                      <span className="change-action">
                        {change.actions.join(", ")}
                      </span>
                    </div>
                    <div className="change-values">
                      {change.before != null && (
                        <pre>{JSON.stringify(change.before, null, 2)}</pre>
                      )}
                      {change.after != null && (
                        <pre>{JSON.stringify(change.after, null, 2)}</pre>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">{c.noChanges}</p>
            )}
            {run.planHash && (
              <div className="digest">
                <strong>{c.digest}</strong>
                <code>{run.planHash}</code>
                <span>
                  {c.expires}: {date(run.expiresAt)}
                </span>
              </div>
            )}
            {run.config && (
              <details>
                <summary>{c.config}</summary>
                <pre>{JSON.stringify(run.config, null, 2)}</pre>
              </details>
            )}
            <div className="form-actions split">
              {run.config && (
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const config = await api(`/runs/${id}/config`);
                      download(`${id}.tf.json`, config);
                    })
                  }
                >
                  <Download size={16} />
                  {c.downloadConfig}
                </button>
              )}
              <div className="button-row">
                {run.status === "awaiting_approval" &&
                  (owner && connection && isAzureConnection(connection) ? (
                    <>
                      <button
                        className="button secondary danger"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => api<Run>(`/runs/${id}/reject`, {}),
                            c.rejected,
                          ).then((r) => {
                            if (r) setRun(r);
                          })
                        }
                      >
                        {c.reject}
                      </button>
                      <button
                        className="button primary"
                        disabled={busy || !run.planHash}
                        onClick={() => setConfirm(true)}
                      >
                        <ShieldCheck size={17} />
                        {c.approve}
                      </button>
                    </>
                  ) : (
                    <p className="helper">{c.approvalRequired}</p>
                  ))}
              </div>
            </div>
            {confirm && connection && isAzureConnection(connection) && (
              <div className="approval-confirm" role="alert">
                <h3>{c.approvalTitle}</h3>
                <p>{c.approvalBody}</p>
                <p>
                  <strong>{connection?.name}</strong> ·{" "}
                  {connection ? connectionLabel(connection) : c.noConnection} ·{" "}
                  {connection ? scopeLabel(connection) : ""}
                </p>
                <div className="button-row">
                  <button
                    className="button secondary"
                    onClick={() => setConfirm(false)}
                    disabled={busy}
                  >
                    {c.cancel}
                  </button>
                  <button
                    className="button primary"
                    onClick={() => void approve()}
                    disabled={busy}
                  >
                    {busy ? <Spinner /> : <ShieldCheck size={17} />}{" "}
                    {c.confirmApply}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
