import { useState, useEffect, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  CodeXml,
  Download,
  AlertTriangle,
  Box,
  ExternalLink,
} from "lucide-react";
import type { Mission, WebAppRequest } from "../server/mission-contracts";
import type { Run } from "../server/contracts";
import { api, download } from "./api";
import { c } from "./copy";
import { cloud } from "./cloud-copy";
import { isAzureConnection } from "../server/providers";
import { m } from "./mission-copy";
import { date, Field, Modal, Spinner } from "./ui";
import { ConnectionSelect, useWorkspace } from "./workspace";
import "./missions.css";

export function MissionWizard({
  kind,
  onClose,
  onCreated,
}: {
  kind: "webapp" | "terraform-review";
  onClose: () => void;
  onCreated: (mission: Mission) => void;
}) {
  const { data, connectionId, setConnectionId, act, busy, notify } =
    useWorkspace();
  const [step, setStep] = useState(0);
  const [request, setRequest] = useState<WebAppRequest>({
    name: "",
    environment: "dev",
    location: "westeurope",
    runtime: "node22",
    owner: data.user.email,
    database: "none",
  });
  const [title, setTitle] = useState("");
  const [config, setConfig] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    const target = data.connections.find((item) => item.id === connectionId);
    if (!target || !isAzureConnection(target)) return;
    if (kind === "webapp" && step < 2) {
      setStep(step + 1);
      return;
    }
    if (kind === "webapp") {
      const mission = await act(() =>
        api<Mission>("/missions/webapp", { connectionId, ...request }),
      );
      if (mission) onCreated(mission);
    } else {
      let parsed: unknown;
      try {
        parsed = JSON.parse(config);
      } catch {
        notify(c.invalidJSON, true);
        return;
      }
      const mission = await act(() =>
        api<Mission>("/missions/review", {
          connectionId,
          title,
          config: parsed,
        }),
      );
      if (mission) onCreated(mission);
    }
  }
  const connection = data.connections.find((x) => x.id === connectionId);
  if (connection && !isAzureConnection(connection))
    return (
      <Modal title={m.missions} onClose={onClose}>
        <p className="modal-body">{cloud.readOnlyHint}</p>
      </Modal>
    );
  return (
    <Modal
      title={kind === "webapp" ? m.webapp : m.terraform}
      onClose={onClose}
      wide
    >
      <form className="modal-body mission-wizard" onSubmit={submit}>
        <div className="mission-guidance">
          <ShieldCheck size={19} />
          <span>{m.noModel}</span>
        </div>
        {kind === "webapp" && (
          <ol className="wizard-progress" aria-label={m.choices}>
            {[m.appBasics, m.appDependencies, m.reviewDecisions].map(
              (label, i) => (
                <li
                  key={label}
                  aria-current={step === i ? "step" : undefined}
                  className={step >= i ? "current" : ""}
                >
                  <span>{i + 1}</span>
                  {label}
                </li>
              ),
            )}
          </ol>
        )}
        {(kind === "terraform-review" || step === 0) && (
          <label className="field">
            <span>{c.connection}</span>
            <ConnectionSelect
              azureOnly
              value={connectionId}
              onChange={setConnectionId}
            />
          </label>
        )}
        {kind === "webapp" ? (
          step === 0 ? (
            <>
              <h3 className="wizard-question">{m.appQuestion}</h3>
              <div className="form-grid">
                <Field
                  label={m.appName}
                  hint={m.appNameHint}
                  value={request.name}
                  onChange={(e) =>
                    setRequest({ ...request, name: e.target.value })
                  }
                  pattern="[a-z][a-z0-9-]{2,35}[a-z0-9]"
                  minLength={4}
                  maxLength={37}
                  required
                />
                <Field
                  label={m.region}
                  value={request.location}
                  onChange={(e) =>
                    setRequest({ ...request, location: e.target.value })
                  }
                  pattern="[a-z]+[0-9]?"
                  required
                />
              </div>
              <fieldset className="choice-field">
                <legend>{m.runtime}</legend>
                <div className="choice-grid">
                  {(
                    [
                      { value: "node22", label: m.node },
                      { value: "python312", label: m.python },
                    ] as const
                  ).map((option) => (
                    <label
                      className={`choice ${request.runtime === option.value ? "selected" : ""}`}
                      key={option.value}
                    >
                      <input
                        type="radio"
                        name="runtime"
                        value={option.value}
                        checked={request.runtime === option.value}
                        onChange={() =>
                          setRequest({ ...request, runtime: option.value })
                        }
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="choice-field">
                <legend>{m.environment}</legend>
                <div className="choice-grid">
                  {(
                    [
                      { value: "dev", label: m.development },
                      { value: "test", label: m.testing },
                    ] as const
                  ).map((option) => (
                    <label
                      className={`choice ${request.environment === option.value ? "selected" : ""}`}
                      key={option.value}
                    >
                      <input
                        type="radio"
                        name="environment"
                        value={option.value}
                        checked={request.environment === option.value}
                        onChange={() =>
                          setRequest({ ...request, environment: option.value })
                        }
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="helper">{m.pilotOnly}</p>
            </>
          ) : step === 1 ? (
            <>
              <h3 className="wizard-question">{m.dependenciesQuestion}</h3>
              <Field
                label={m.owner}
                value={request.owner}
                onChange={(e) =>
                  setRequest({ ...request, owner: e.target.value })
                }
                required
                maxLength={100}
              />
              <fieldset className="choice-field">
                <legend>{m.database}</legend>
                <div className="choice-grid">
                  {(
                    [
                      { value: "none", label: m.noDatabase },
                      { value: "existing-postgres", label: m.existingPostgres },
                    ] as const
                  ).map((option) => (
                    <label
                      className={`choice ${request.database === option.value ? "selected" : ""}`}
                      key={option.value}
                    >
                      <input
                        type="radio"
                        name="database"
                        value={option.value}
                        checked={request.database === option.value}
                        onChange={() =>
                          setRequest({
                            ...request,
                            database: option.value,
                            databaseHost: undefined,
                            databaseName: undefined,
                          })
                        }
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {request.database === "existing-postgres" && (
                <>
                  <div className="form-grid">
                    <Field
                      label={m.databaseHost}
                      value={request.databaseHost || ""}
                      onChange={(e) =>
                        setRequest({ ...request, databaseHost: e.target.value })
                      }
                      required
                      maxLength={253}
                    />
                    <Field
                      label={m.databaseName}
                      value={request.databaseName || ""}
                      onChange={(e) =>
                        setRequest({ ...request, databaseName: e.target.value })
                      }
                      required
                      maxLength={63}
                    />
                  </div>
                  <p className="info-bar">{m.databaseBoundary}</p>
                </>
              )}
              <div className="mission-defaults">
                <h4>{m.defaults}</h4>
                <ul>
                  <li>{m.computeDefault}</li>
                  <li>{m.securityDefault}</li>
                  <li>{m.appHandoff}</li>
                </ul>
              </div>
            </>
          ) : (
            <>
              <h3 className="wizard-question">{m.reviewDecisions}</h3>
              <RequestSummary
                request={request}
                connectionName={connection?.name || c.noConnection}
              />
              <p className="info-bar">{m.reviewBeforePlan}</p>
              <p className="helper">{m.costNote}</p>
            </>
          )
        ) : (
          <>
            <Field
              label={c.runTitle}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={160}
            />
            <p className="helper">{m.reviewBoundary}</p>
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
                aria-label={c.config}
                value={config}
                onChange={(e) => setConfig(e.target.value)}
                required
                rows={11}
                className="code-input"
                spellCheck={false}
              />
            </label>
          </>
        )}
        <div className="form-actions split">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => (step > 0 ? setStep(step - 1) : onClose())}
          >
            {step > 0 ? <ArrowLeft size={16} /> : null}
            {step > 0 ? m.back : c.cancel}
          </button>
          <button className="button primary" disabled={busy || !connectionId}>
            {busy ? (
              <Spinner />
            ) : kind === "webapp" && step < 2 ? (
              <ArrowRight size={16} />
            ) : (
              <ShieldCheck size={16} />
            )}{" "}
            {kind === "webapp" ? (step < 2 ? m.next : m.draft) : m.review}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function RequestSummary({
  request,
  connectionName,
}: {
  request: WebAppRequest;
  connectionName: string;
}) {
  const facts = [
    [c.connection, connectionName],
    [m.appName, request.name],
    [m.runtime, request.runtime === "node22" ? m.node : m.python],
    [m.environment, request.environment === "dev" ? m.development : m.testing],
    [m.region, request.location],
    [m.owner, request.owner],
    [
      m.database,
      request.database === "none"
        ? m.noDatabase
        : `${request.databaseHost} / ${request.databaseName}`,
    ],
  ];
  return (
    <dl className="detail-grid mission-decisions">
      {facts.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function MissionDetail({
  initial,
  onClose,
}: {
  initial: Mission;
  onClose: () => void;
}) {
  const { data, act, busy, openRun, canWrite } = useWorkspace();
  const [mission, setMission] = useState(initial);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    let current = true;
    api<Mission>(`/missions/${initial.id}`)
      .then((latest) => {
        if (current) {
          setMission(latest);
          setLoadError("");
        }
      })
      .catch((error) => {
        if (current) setLoadError(error.message);
      });
    return () => {
      current = false;
    };
  }, [initial.id, data.runs]);
  const connection = data.connections.find(
    (x) => x.id === mission.connectionId,
  );
  async function plan() {
    if (!connection || !isAzureConnection(connection)) return;
    const run = await act(
      () => api<Run>(`/missions/${mission.id}/plan`, {}),
      c.planCreated,
    );
    if (run) {
      setMission({ ...mission, status: "planned", runId: run.id });
      onClose();
      openRun(run.id);
    }
  }
  return (
    <Modal title={mission.title} onClose={onClose} wide>
      <div className="modal-body mission-result">
        {loadError && (
          <p role="alert" className="error">
            {loadError}
          </p>
        )}
        <div className="run-status-line">
          <span className={`mission-status mission-status-${mission.status}`}>
            {m.statusLabels[mission.status] ||
              c.statuses[mission.status] ||
              mission.status}
          </span>
          <span className="connection-chip">
            {connection?.name} ·{" "}
            {mission.mode === "sandbox" ? c.sandbox : c.azure}
          </span>
        </div>
        {mission.mode === "sandbox" && (
          <div className="info-bar">{c.sandboxBody}</div>
        )}
        <ol className="mission-steps">
          {mission.steps.map((step, i) => (
            <li key={i} className={`step-${step.status}`}>
              <span className="step-symbol">
                {step.status === "done" ? (
                  <CheckCircle2 size={18} />
                ) : step.status === "blocked" ? (
                  <AlertTriangle size={18} />
                ) : (
                  <Box size={18} />
                )}
              </span>
              <div>
                <small>{step.agent}</small>
                <h3>{step.title}</h3>
                <p>{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
        {mission.request && (
          <details>
            <summary>{m.choices}</summary>
            <RequestSummary
              request={mission.request}
              connectionName={connection?.name || c.noConnection}
            />
          </details>
        )}
        <h3 className="result-heading">{m.devopsReview}</h3>
        <div className="review-summary">
          <ShieldCheck size={21} />
          <strong>
            {mission.review.verdict === "ready"
              ? m.reviewReady
              : m.reviewBlocked}
          </strong>
          <span>
            {mission.review.resourceCount} {m.resourcesReviewed}
          </span>
        </div>
        <div className="review-checks">
          {mission.review.checks.map((check) => (
            <article
              className={`review-check check-${check.status}`}
              key={check.id}
            >
              <div>
                <span className="severity-label">
                  {m.checkLabels[check.status]}
                </span>
                <h4>{check.title}</h4>
              </div>
              <p>{check.detail}</p>
            </article>
          ))}
        </div>
        {mission.config && (
          <details>
            <summary>{m.architecture}</summary>
            <div className="architecture-resources">
              {Object.entries(mission.config.resource).flatMap(
                ([type, items]) =>
                  Object.entries(items).map(([key, value]) => (
                    <div key={`${type}.${key}`}>
                      <Box size={18} />
                      <span>
                        <strong>{String(value.name || key)}</strong>
                        <code>
                          {type}.{key}
                        </code>
                      </span>
                    </div>
                  )),
              )}
            </div>
            <pre>{JSON.stringify(mission.config, null, 2)}</pre>
          </details>
        )}
        {mission.handoff.length > 0 && (
          <section className="mission-handoff">
            <h3>{m.handoff}</h3>
            <ul>
              {mission.handoff.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </section>
        )}
        <div className="report-meta">
          <span>
            {date(mission.createdAt)} · {mission.requestedBy}
          </span>
          <span>
            {m.policyVersion}: {mission.review.policyVersion}
          </span>
        </div>
        <div className="form-actions split">
          <div className="button-row">
            <button
              className="button secondary small"
              onClick={() =>
                download(`cloudstead-review-${mission.id}.json`, mission.review)
              }
            >
              <Download size={15} />
              {m.exportReport}
            </button>
            {mission.config && (
              <>
                <button
                  className="button secondary small"
                  disabled={busy}
                  onClick={() =>
                    void act(async () =>
                      download(
                        `${mission.id}.tf.json`,
                        await api(`/missions/${mission.id}/config`),
                      ),
                    )
                  }
                >
                  <CodeXml size={15} />
                  {m.exportTerraform}
                </button>
                <button
                  className="button secondary small"
                  disabled={busy}
                  onClick={() =>
                    void act(async () =>
                      download(
                        `cloudstead-devops-${mission.id}.json`,
                        await api(`/missions/${mission.id}/devops`),
                      ),
                    )
                  }
                >
                  <Download size={15} />
                  {m.devopsKit}
                </button>
              </>
            )}
          </div>
          {mission.runId ? (
            <button
              className="button primary"
              onClick={() => {
                onClose();
                openRun(mission.runId!);
              }}
            >
              {c.viewRun}
              <ExternalLink size={15} />
            </button>
          ) : (
            mission.review.verdict === "ready" &&
            canWrite &&
            connection &&
            isAzureConnection(connection) && (
              <button
                className="button primary"
                disabled={busy}
                onClick={() => void plan()}
              >
                {busy ? <Spinner /> : <ArrowRight size={16} />} {m.plan}
              </button>
            )
          )}
        </div>
        {mission.config && <p className="helper export-hint">{m.kitHint}</p>}
      </div>
    </Modal>
  );
}
