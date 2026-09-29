import { useEffect, useState, type FormEvent } from "react";
import { Download, Plus, Search, KeyRound } from "lucide-react";
import type { Role, User } from "../server/contracts";
import { api, download } from "./api";
import { c } from "./copy";
import { date, Empty, Field, Modal, PageHeading, Panel, Spinner } from "./ui";
import { useWorkspace } from "./workspace";
export function AuditPage() {
  const { data } = useWorkspace();
  const [query, setQuery] = useState("");
  const events = data.audit.filter((e) =>
    `${e.actor} ${e.action} ${e.target} ${e.detail}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <>
      <PageHeading title={c.audit} subtitle={c.auditSubtitle}>
        <button
          className="button secondary"
          onClick={() =>
            download(
              `cloudstead-audit-${new Date().toISOString().slice(0, 10)}.json`,
              events,
            )
          }
        >
          <Download size={17} />
          {c.export}
        </button>
      </PageHeading>
      <div className="toolbar">
        <label className="search">
          <Search size={17} />
          <input
            aria-label={c.searchAudit}
            placeholder={c.searchAudit}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <Panel>
        {events.length ? (
          <div className="table-scroll">
            <table className="audit-table">
              <thead>
                <tr>
                  <th>{c.time}</th>
                  <th>{c.actor}</th>
                  <th>{c.action}</th>
                  <th>{c.target}</th>
                  <th>{c.detail}</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap muted">{date(e.createdAt)}</td>
                    <td>{e.actor}</td>
                    <td>
                      <code>{e.action}</code>
                    </td>
                    <td className="break-word">{e.target}</td>
                    <td>{e.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={c.noAudit} body={c.noAuditBody} />
        )}
      </Panel>
    </>
  );
}
export function SettingsPage() {
  const { data, owner, act, busy } = useWorkspace();
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState("");
  const [add, setAdd] = useState(false);
  const [revoke, setRevoke] = useState<User | null>(null);
  const [password, setPassword] = useState({
    currentPassword: "",
    newPassword: "",
  });
  useEffect(() => {
    if (owner)
      void api<User[]>("/users")
        .then(setUsers)
        .catch((e) => setError(e.message));
  }, [owner]);
  async function change(e: FormEvent) {
    e.preventDefault();
    const result = await act(
      () => api("/password", password),
      c.passwordChanged,
    );
    if (result) setPassword({ currentPassword: "", newPassword: "" });
  }
  return (
    <>
      <PageHeading title={c.settings} subtitle={c.settingsSubtitle} />
      <div className="settings-grid">
        <div className="stack">
          <Panel title={c.access}>
            <div className="panel-body">
              <p className="helper">{c.roleHint}</p>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              {owner ? (
                <>
                  <div className="user-list">
                    {users.map((u) => (
                      <div className="user-row" key={u.id}>
                        <span className="avatar">
                          {u.email.slice(0, 2).toUpperCase()}
                        </span>
                        <span>{u.email}</span>
                        <span className="role-label">{c[u.role]}</span>
                        {u.id !== data.user.id && (
                          <button
                            className="button small secondary danger"
                            onClick={() => setRevoke(u)}
                          >
                            {c.revoke}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <button
                    className="button secondary"
                    onClick={() => setAdd(true)}
                  >
                    <Plus size={17} />
                    {c.addUser}
                  </button>
                </>
              ) : (
                <div className="user-row">
                  <span>{data.user.email}</span>
                  <span className="role-label">{c[data.user.role]}</span>
                </div>
              )}
            </div>
          </Panel>
          <Panel title={c.deployment}>
            <div className="panel-body">
              <p>{c.deploymentBody}</p>
              <p className="helper">
                {data.modelConfigured ? c.modelReady : c.modelOff}
              </p>
            </div>
          </Panel>
        </div>
        <Panel title={c.changePassword}>
          <form className="panel-body" onSubmit={change}>
            <Field
              label={c.currentPassword}
              type="password"
              autoComplete="current-password"
              value={password.currentPassword}
              onChange={(e) =>
                setPassword({ ...password, currentPassword: e.target.value })
              }
              required
            />
            <Field
              label={c.newPassword}
              hint={c.minPassword}
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              value={password.newPassword}
              onChange={(e) =>
                setPassword({ ...password, newPassword: e.target.value })
              }
              required
            />
            <button className="button primary" disabled={busy}>
              {busy ? <Spinner /> : <KeyRound size={17} />} {c.changePassword}
            </button>
          </form>
        </Panel>
      </div>
      {revoke && (
        <Modal title={c.revokeTitle} onClose={() => setRevoke(null)}>
          <div className="modal-body">
            <p>{c.revokeBody}</p>
            <p>
              <strong>{revoke.email}</strong>
            </p>
            <div className="form-actions">
              <button
                className="button secondary"
                onClick={() => setRevoke(null)}
              >
                {c.cancel}
              </button>
              <button
                className="button secondary danger"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => api(`/users/${revoke.id}/revoke`, {}),
                    c.revoked,
                  ).then((result) => {
                    if (result) {
                      setUsers(users.filter((u) => u.id !== revoke.id));
                      setRevoke(null);
                    }
                  })
                }
              >
                {busy ? <Spinner /> : null}
                {c.revoke}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {add && (
        <AddUser
          onClose={() => setAdd(false)}
          onCreated={(user) => {
            setUsers([...users, user]);
            setAdd(false);
          }}
        />
      )}
    </>
  );
}
function AddUser({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (user: User) => void;
}) {
  const { act, busy } = useWorkspace();
  const [values, setValues] = useState({
    email: "",
    password: "",
    role: "viewer" as Role,
  });
  async function submit(e: FormEvent) {
    e.preventDefault();
    const user = await act(() => api<User>("/users", values), c.userAdded);
    if (user) onCreated(user);
  }
  return (
    <Modal title={c.addUser} onClose={onClose}>
      <form className="modal-body" onSubmit={submit}>
        <Field
          label={c.email}
          type="email"
          value={values.email}
          onChange={(e) => setValues({ ...values, email: e.target.value })}
          required
          autoComplete="off"
        />
        <Field
          label={c.password}
          hint={c.minPassword}
          type="password"
          minLength={12}
          maxLength={128}
          value={values.password}
          onChange={(e) => setValues({ ...values, password: e.target.value })}
          required
          autoComplete="new-password"
        />
        <label className="field">
          <span>{c.role}</span>
          <select
            aria-label={c.role}
            value={values.role}
            onChange={(e) =>
              setValues({ ...values, role: e.target.value as Role })
            }
          >
            {(["viewer", "operator", "owner"] as const).map((role) => (
              <option value={role} key={role}>
                {c[role]}
              </option>
            ))}
          </select>
          <small>{c.roleHint}</small>
        </label>
        <div className="form-actions">
          <button className="button secondary" type="button" onClick={onClose}>
            {c.cancel}
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? <Spinner /> : <Plus size={17} />} {c.addUser}
          </button>
        </div>
      </form>
    </Modal>
  );
}
