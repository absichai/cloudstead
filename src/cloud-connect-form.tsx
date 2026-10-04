import { useState, type FormEvent } from "react";
import { KeyRound, Cloud } from "lucide-react";
import type { Connection, ComputeConnection } from "../server/contracts";
import { api } from "./api";
import { c } from "./copy";
import { cloud } from "./cloud-copy";
import { Field, Modal, Spinner } from "./ui";
import { useWorkspace } from "./workspace";

export function CloudConnectionForm({
  provider,
  connection,
  onClose,
  onCreated,
}: {
  provider: "aws" | "gcp";
  connection?: ComputeConnection;
  onClose: () => void;
  onCreated: (connection: Connection) => void;
}) {
  const { act, busy, demoAvailable } = useWorkspace();
  const [name, setName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [region, setRegion] = useState("us-east-1");
  const [projectId, setProjectId] = useState("");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const title = connection
    ? c.rotateTitle
    : provider === "aws"
      ? cloud.connectAws
      : cloud.connectGcp;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (demoAvailable) return;
    const credentials =
      provider === "aws"
        ? {
            accessKeyId,
            secretAccessKey,
            ...(sessionToken ? { sessionToken } : {}),
          }
        : { clientEmail, privateKey };
    const input = connection
      ? credentials
      : {
          name,
          ...credentials,
          ...(provider === "aws" ? { accountId, region } : { projectId }),
        };
    const result = await act(
      () =>
        api<Connection>(
          connection
            ? `/connections/${connection.id}/cloud-credentials`
            : `/connections/${provider}`,
          input,
        ),
      connection ? c.rotated : c.connectionAdded,
    );
    if (result) {
      setAccessKeyId("");
      setSecretAccessKey("");
      setSessionToken("");
      setClientEmail("");
      setPrivateKey("");
      onCreated(result);
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form className="modal-body" onSubmit={submit}>
        <div className="info-bar">
          {cloud.readOnly} ·{" "}
          {provider === "aws" ? cloud.awsScope : cloud.gcpScope}
        </div>
        <p className="helper">
          {connection ? cloud.rotateHint : cloud.credentialsHint}
        </p>
        <a className="text-button" href={`/api/setup/${provider}`} download>
          {cloud.setup}
        </a>
        {demoAvailable ? (
          <p className="error" role="alert">
            {cloud.demoBlocked}
          </p>
        ) : (
          <>
            {!connection && (
              <>
                <Field
                  label={c.connectionName}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                  maxLength={80}
                />
                {provider === "aws" ? (
                  <div className="form-grid">
                    <Field
                      label={cloud.accountId}
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      required
                      pattern="[0-9]{12}"
                      minLength={12}
                      maxLength={12}
                      autoComplete="off"
                    />
                    <Field
                      label={cloud.region}
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      required
                      maxLength={40}
                      autoComplete="off"
                    />
                  </div>
                ) : (
                  <Field
                    label={cloud.projectId}
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    required
                    maxLength={63}
                    autoComplete="off"
                  />
                )}
              </>
            )}
            {provider === "aws" ? (
              <>
                <Field
                  label={cloud.accessKeyId}
                  value={accessKeyId}
                  onChange={(e) => setAccessKeyId(e.target.value)}
                  required
                  maxLength={128}
                  autoComplete="off"
                />
                <Field
                  label={cloud.secretAccessKey}
                  type="password"
                  value={secretAccessKey}
                  onChange={(e) => setSecretAccessKey(e.target.value)}
                  required
                  maxLength={256}
                  autoComplete="new-password"
                />
                <Field
                  label={cloud.sessionToken}
                  type="password"
                  value={sessionToken}
                  onChange={(e) => setSessionToken(e.target.value)}
                  maxLength={16384}
                  autoComplete="new-password"
                />
              </>
            ) : (
              <>
                <Field
                  label={cloud.clientEmail}
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  required
                  maxLength={254}
                  autoComplete="off"
                />
                <label className="field">
                  <span>{cloud.privateKey}</span>
                  <textarea
                    aria-label={cloud.privateKey}
                    value={privateKey}
                    onChange={(e) => setPrivateKey(e.target.value)}
                    required
                    maxLength={16384}
                    rows={5}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
              </>
            )}
          </>
        )}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            {c.cancel}
          </button>
          <button className="button primary" disabled={busy || demoAvailable}>
            {busy ? (
              <Spinner />
            ) : connection ? (
              <KeyRound size={17} />
            ) : (
              <Cloud size={17} />
            )}
            {connection ? c.rotate : c.connect}
          </button>
        </div>
      </form>
    </Modal>
  );
}
