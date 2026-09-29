import { useState, type FormEvent } from "react";
import {
  Cloud,
  Plus,
  FlaskConical,
  RefreshCw,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import type { Connection } from "../server/contracts";
import { api } from "./api";
import { c } from "./copy";
import { date, Empty, Field, Modal, PageHeading, Panel, Spinner } from "./ui";
import { useWorkspace } from "./workspace";
export function ConnectionsPage() {
  const { data, owner, busy, act, setConnectionId } = useWorkspace();
  const [mode, setMode] = useState<"azure" | "sandbox" | null>(null);
  const [rotate, setRotate] = useState<Connection | null>(null);
  return (
    <>
      <PageHeading title={c.connections} subtitle={c.connectionsSubtitle}>
        {owner && (
          <div className="button-row">
            <button
              className="button secondary"
              onClick={() => setMode("sandbox")}
            >
              <FlaskConical size={17} />
              {c.newSandbox}
            </button>
            <button className="button primary" onClick={() => setMode("azure")}>
              <Plus size={18} />
              {c.connectAzure}
            </button>
          </div>
        )}
      </PageHeading>
      {data.connections.length ? (
        <div className="connection-list">
          {data.connections.map((connection) => (
            <Panel key={connection.id}>
              <div className="connection-card">
                <div className="connection-heading">
                  {connection.mode === "sandbox" ? (
                    <FlaskConical size={28} />
                  ) : (
                    <Cloud size={28} />
                  )}
                  <div>
                    <h2>{connection.name}</h2>
                    <p>
                      {connection.mode === "sandbox" ? c.sandbox : c.azure} ·{" "}
                      {c.verifiedScope}
                    </p>
                  </div>
                  <span className={`mode-label ${connection.mode}`}>
                    {connection.mode === "sandbox" ? c.sandbox : c.azure}
                  </span>
                </div>
                <dl className="detail-grid">
                  <div>
                    <dt>{c.resourceGroup}</dt>
                    <dd>{connection.resourceGroup}</dd>
                  </div>
                  <div>
                    <dt>{c.subscriptionId}</dt>
                    <dd className="mono">{connection.subscriptionId}</dd>
                  </div>
                  <div>
                    <dt>{c.lastSync}</dt>
                    <dd>
                      {connection.lastSync
                        ? date(connection.lastSync)
                        : c.notSynced}
                    </dd>
                  </div>
                  <div>
                    <dt>{c.created}</dt>
                    <dd>{date(connection.createdAt)}</dd>
                  </div>
                </dl>
                {connection.error && (
                  <p className="error">{connection.error}</p>
                )}
                {connection.mode === "sandbox" && (
                  <p className="helper">{c.sandboxHint}</p>
                )}
                <div className="button-row">
                  {owner && connection.mode === "azure" && (
                    <button
                      className="button secondary small"
                      disabled={busy}
                      onClick={() => setRotate(connection)}
                    >
                      <KeyRound size={15} />
                      {c.rotate}
                    </button>
                  )}
                  {data.user.role !== "viewer" && (
                    <button
                      className="button secondary small"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => api(`/connections/${connection.id}/sync`, {}),
                          c.inventorySynced,
                        )
                      }
                    >
                      <RefreshCw size={15} />
                      {c.sync}
                    </button>
                  )}
                </div>
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <Panel>
          <Empty title={c.noConnections} body={c.noConnectionsBody} />
        </Panel>
      )}
      <div className="setup-note">
        <ShieldCheck size={24} />
        <div>
          <h3>{c.setupGuide}</h3>
          <p>{c.azureHint}</p>
          <p className="helper">{c.secretsHint}</p>
          <div className="button-row">
            <a
              className="button secondary small"
              href="/api/setup/azure"
              download
            >
              {c.downloadSetup}
            </a>
            <a
              className="button secondary small"
              href="/api/setup/azure-role"
              download
            >
              {c.downloadRole}
            </a>
          </div>
        </div>
      </div>
      {rotate && (
        <RotateCredential connection={rotate} onClose={() => setRotate(null)} />
      )}{" "}
      {mode && (
        <ConnectionForm
          mode={mode}
          onClose={() => setMode(null)}
          onCreated={(connection) => {
            setConnectionId(connection.id);
            setMode(null);
          }}
        />
      )}
    </>
  );
}
function ConnectionForm({
  mode,
  onClose,
  onCreated,
}: {
  mode: "azure" | "sandbox";
  onClose: () => void;
  onCreated: (c: Connection) => void;
}) {
  const { act, busy, demoAvailable } = useWorkspace();
  const [values, setValues] = useState({
    name: "",
    tenantId: "",
    subscriptionId: "",
    clientId: "",
    clientSecret: "",
    resourceGroup: "",
  });
  async function submit(e: FormEvent) {
    e.preventDefault();
    const result = await act(
      () =>
        api<Connection>(
          mode === "sandbox" ? "/connections/sandbox" : "/connections",
          mode === "sandbox" ? { name: values.name } : values,
        ),
      c.connectionAdded,
    );
    if (result) onCreated(result);
  }
  return (
    <Modal
      title={mode === "sandbox" ? c.newSandbox : c.connectAzure}
      onClose={onClose}
    >
      <form onSubmit={submit} className="modal-body">
        <div className="info-bar">
          {mode === "sandbox" ? c.sandboxHint : c.azureHint}
        </div>
        {mode === "azure" && demoAvailable && (
          <p className="error">{c.demoAzureBlocked}</p>
        )}
        <Field
          label={c.connectionName}
          value={values.name}
          onChange={(e) => setValues({ ...values, name: e.target.value })}
          required
          maxLength={100}
        />
        {mode === "azure" && (
          <>
            {(
              [
                "tenantId",
                "subscriptionId",
                "clientId",
                "resourceGroup",
              ] as const
            ).map((key) => (
              <Field
                key={key}
                label={c[key]}
                value={values[key]}
                onChange={(e) =>
                  setValues({ ...values, [key]: e.target.value })
                }
                required
                maxLength={160}
                autoComplete="off"
              />
            ))}
            <Field
              label={c.clientSecret}
              hint={c.secretsHint}
              type="password"
              value={values.clientSecret}
              onChange={(e) =>
                setValues({ ...values, clientSecret: e.target.value })
              }
              required
              autoComplete="new-password"
            />
          </>
        )}
        <div className="form-actions">
          <button className="button secondary" type="button" onClick={onClose}>
            {c.cancel}
          </button>
          <button
            className="button primary"
            disabled={busy || (mode === "azure" && demoAvailable)}
          >
            {busy ? (
              <Spinner />
            ) : mode === "azure" ? (
              <KeyRound size={17} />
            ) : (
              <FlaskConical size={17} />
            )}{" "}
            {mode === "azure" ? c.connect : c.create}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RotateCredential({
  connection,
  onClose,
}: {
  connection: Connection;
  onClose: () => void;
}) {
  const { act, busy } = useWorkspace();
  const [secret, setSecret] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    const result = await act(
      () =>
        api(`/connections/${connection.id}/credentials`, {
          clientSecret: secret,
        }),
      c.rotated,
    );
    if (result) {
      setSecret("");
      onClose();
    }
  }
  return (
    <Modal title={c.rotateTitle} onClose={onClose}>
      <form className="modal-body" onSubmit={submit}>
        <p>{c.rotateBody}</p>
        <p>
          <strong>{connection.name}</strong>
        </p>
        <Field
          label={c.clientSecret}
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          required
          minLength={8}
          maxLength={2048}
          autoComplete="new-password"
        />
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            {c.cancel}
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? <Spinner /> : <KeyRound size={17} />} {c.rotate}
          </button>
        </div>
      </form>
    </Modal>
  );
}
