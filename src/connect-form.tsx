import { useState, type FormEvent } from "react";
import { KeyRound, FlaskConical, Search, ArrowRight } from "lucide-react";
import type { Connection } from "../server/contracts";
import type { AccessDiscovery } from "../server/discovery";
import { api } from "./api";
import { c } from "./copy";
import { m } from "./mission-copy";
import { cloud } from "./cloud-copy";
import { Field, Modal, Spinner } from "./ui";
import { useWorkspace } from "./workspace";

const emptyValues = {
  name: "",
  tenantId: "",
  subscriptionId: "",
  clientId: "",
  clientSecret: "",
  resourceGroup: "",
};
export function ConnectionForm({
  mode,
  onClose,
  onCreated,
}: {
  mode: "azure" | "sandbox";
  onClose: () => void;
  onCreated: (connection: Connection) => void;
}) {
  const { act, busy, demoAvailable } = useWorkspace();
  const [values, setValues] = useState(emptyValues);
  const [provider, setProvider] = useState<"azure" | "aws" | "gcp">("azure");
  const [discovery, setDiscovery] = useState<AccessDiscovery | null>(null);
  const [manual, setManual] = useState(false);
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState("");
  const selectedSubscription = discovery?.subscriptions.find(
    (s) => s.id === values.subscriptionId,
  );
  function parseCredentials() {
    try {
      const json = JSON.parse(pasted);
      const tenantId = json.tenantId || json.tenant;
      const clientId = json.clientId || json.appId;
      const clientSecret = json.clientSecret || json.password;
      if (
        typeof tenantId !== "string" ||
        typeof clientId !== "string" ||
        typeof clientSecret !== "string"
      )
        throw new Error();
      setValues({ ...values, tenantId, clientId, clientSecret });
      setPasted("");
      setDiscovery(null);
      setError("");
    } catch {
      setError(m.invalidCredentials);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (mode === "azure" && !manual && !discovery) {
      const found = await act(() =>
        api<AccessDiscovery>("/discovery/azure", {
          tenantId: values.tenantId,
          clientId: values.clientId,
          clientSecret: values.clientSecret,
        }),
      );
      if (found) {
        setDiscovery(found);
        const only =
          found.subscriptions.length === 1 ? found.subscriptions[0] : null;
        setValues({
          ...values,
          name: only?.name || "",
          subscriptionId: only?.id || "",
          resourceGroup:
            only?.resourceGroups.length === 1
              ? only.resourceGroups[0].name
              : "",
        });
      }
      return;
    }
    const result = await act(
      () =>
        api<Connection>(
          mode === "sandbox" ? "/connections/sandbox" : "/connections",
          mode === "sandbox" ? { name: values.name, provider } : values,
        ),
      c.connectionAdded,
    );
    if (result) {
      setValues(emptyValues);
      setPasted("");
      onCreated(result);
    }
  }
  return (
    <Modal
      title={mode === "sandbox" ? c.newSandbox : c.connectAzure}
      onClose={onClose}
      wide={mode === "azure"}
    >
      <form className="modal-body" onSubmit={submit}>
        <div className="info-bar">
          {mode === "sandbox" ? cloud.sampleHint : m.connectIntro}
        </div>
        {demoAvailable && mode === "azure" && (
          <p className="error">{c.demoAzureBlocked}</p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {mode === "sandbox" ? (
          <>
            <label className="field">
              <span>{cloud.provider}</span>
              <select
                aria-label={cloud.provider}
                value={provider}
                onChange={(e) =>
                  setProvider(e.target.value as "azure" | "aws" | "gcp")
                }
              >
                {Object.entries(cloud.providers).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label={c.connectionName}
              value={values.name}
              onChange={(e) => setValues({ ...values, name: e.target.value })}
              required
              maxLength={80}
            />
          </>
        ) : (
          <>
            {!discovery && (
              <>
                <details className="credential-paste">
                  <summary>{m.pasteJson}</summary>
                  <p className="helper">{m.pasteHint}</p>
                  <label className="field">
                    <span className="sr-only">{m.pasteJson}</span>
                    <textarea
                      aria-label={m.pasteJson}
                      autoComplete="off"
                      value={pasted}
                      onChange={(e) => setPasted(e.target.value)}
                      rows={4}
                      spellCheck={false}
                    />
                  </label>
                  <button
                    className="button secondary small"
                    type="button"
                    onClick={parseCredentials}
                  >
                    {m.applyJson}
                  </button>
                </details>
                <div className="form-grid">
                  <Field
                    label={c.tenantId}
                    value={values.tenantId}
                    onChange={(e) =>
                      setValues({ ...values, tenantId: e.target.value })
                    }
                    required
                    autoComplete="off"
                  />
                  <Field
                    label={c.clientId}
                    value={values.clientId}
                    onChange={(e) =>
                      setValues({ ...values, clientId: e.target.value })
                    }
                    required
                    autoComplete="off"
                  />
                </div>
                <Field
                  label={c.clientSecret}
                  hint={c.secretsHint}
                  value={values.clientSecret}
                  onChange={(e) =>
                    setValues({ ...values, clientSecret: e.target.value })
                  }
                  type="password"
                  required
                  autoComplete="new-password"
                />
              </>
            )}
            {discovery && (
              <>
                <div className="report-meta">
                  <h3>{m.discovered}</h3>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      setDiscovery(null);
                      setValues({
                        ...values,
                        subscriptionId: "",
                        resourceGroup: "",
                      });
                    }}
                  >
                    {m.discoverAgain}
                  </button>
                </div>
                <p className="helper">{m.accessibleOnly}</p>
                {discovery.warnings.length > 0 && (
                  <details className="coverage-details">
                    <summary>{m.discoveryWarnings}</summary>
                    <ul>
                      {discovery.warnings.map((warning, i) => (
                        <li key={i}>{warning}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {!discovery.subscriptions.length && (
                  <p className="error">{m.discoverNone}</p>
                )}
                {selectedSubscription && (
                  <p className="helper">
                    {m.enumeration[selectedSubscription.resourceGroupsStatus]}
                  </p>
                )}
                {!manual && (
                  <div className="form-grid">
                    <label className="field">
                      <span>{m.subscription}</span>
                      <select
                        aria-label={m.subscription}
                        required
                        value={values.subscriptionId}
                        onChange={(e) =>
                          setValues({
                            ...values,
                            subscriptionId: e.target.value,
                            resourceGroup: "",
                          })
                        }
                      >
                        <option value="" disabled>
                          {m.selectSubscription}
                        </option>
                        {discovery.subscriptions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} · {s.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{m.group}</span>
                      <select
                        aria-label={m.group}
                        required
                        value={values.resourceGroup}
                        onChange={(e) =>
                          setValues({
                            ...values,
                            resourceGroup: e.target.value,
                          })
                        }
                      >
                        <option value="" disabled>
                          {m.selectGroup}
                        </option>
                        {selectedSubscription?.resourceGroups.map((group) => (
                          <option key={group.name} value={group.name}>
                            {group.name} · {group.location}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </>
            )}
            <details
              className="manual-scope"
              open={manual}
              onToggle={(e) => setManual(e.currentTarget.open)}
            >
              <summary>{m.manual}</summary>
              <p className="helper">{m.manualHint}</p>
              {manual && (
                <div className="form-grid">
                  <Field
                    label={c.subscriptionId}
                    value={values.subscriptionId}
                    onChange={(e) =>
                      setValues({ ...values, subscriptionId: e.target.value })
                    }
                    required
                    autoComplete="off"
                  />
                  <Field
                    label={c.resourceGroup}
                    value={values.resourceGroup}
                    onChange={(e) =>
                      setValues({ ...values, resourceGroup: e.target.value })
                    }
                    required
                    autoComplete="off"
                  />
                </div>
              )}
              <p className="helper">{m.newScope}</p>
            </details>
            {(discovery || manual) && (
              <Field
                label={c.connectionName}
                value={values.name}
                onChange={(e) => setValues({ ...values, name: e.target.value })}
                required
                maxLength={80}
              />
            )}
          </>
        )}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            {c.cancel}
          </button>
          <button
            className="button primary"
            disabled={busy || (mode === "azure" && demoAvailable)}
          >
            {busy ? (
              <Spinner />
            ) : mode === "sandbox" ? (
              <FlaskConical size={17} />
            ) : discovery || manual ? (
              <KeyRound size={17} />
            ) : (
              <Search size={17} />
            )}{" "}
            {mode === "sandbox"
              ? c.create
              : discovery || manual
                ? c.connect
                : m.discover}
            {!busy && mode === "azure" && <ArrowRight size={15} />}
          </button>
        </div>
      </form>
    </Modal>
  );
}
