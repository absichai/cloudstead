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
import { ConnectionForm } from "./connect-form";
import { CloudAudit } from "./discovery";
import { m } from "./mission-copy";
export function ConnectionsPage() {
  const { data, owner, busy, act, setConnectionId } = useWorkspace();
  const [mode, setMode] = useState<"azure" | "sandbox" | null>(null);
  const [auditId, setAuditId] = useState<string | null>(null);
  const [auditAuto, setAuditAuto] = useState(false);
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
                  <button
                    className="button secondary small"
                    onClick={() => {
                      setAuditAuto(false);
                      setAuditId(connection.id);
                    }}
                  >
                    <ShieldCheck size={15} />
                    {m.latestAudit}
                  </button>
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
      {auditId && (
        <CloudAudit
          connectionId={auditId}
          autoRun={auditAuto}
          onClose={() => setAuditId(null)}
        />
      )}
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
            setAuditAuto(true);
            setAuditId(connection.id);
          }}
        />
      )}
    </>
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
