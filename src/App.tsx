import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  Box,
  Bot,
  CodeXml,
  FileText,
  Home,
  Link,
  Settings,
  FlaskConical,
  LogOut,
  Menu,
  X,
  Cloud,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { createPortal } from "react-dom";
import { api, type Overview, type Session } from "./api";
import { c } from "./copy";
import { connectionLabel } from "./cloud-copy";
import { isSimulated, scopeLabel } from "../server/providers";
import { Brand, Field, Modal, Spinner, date } from "./ui";
import { WorkspaceContext, type Page } from "./workspace";
import { AgentsPage, Composer } from "./overview";
import { HomePage } from "./home";
import { RunsPage, RunDetail } from "./runs";
import { ResourcesPage } from "./resources";
import { MonitoringPage } from "./monitoring";
import { ConnectionsPage } from "./connections";
import { AuditPage, SettingsPage } from "./settings";
const navigation = [
  { id: "overview", label: c.overview, Icon: Home },
  { id: "agents", label: c.agents, Icon: Bot },
  { id: "resources", label: c.resources, Icon: Box },
  { id: "runs", label: c.runs, Icon: CodeXml },
  { id: "monitoring", label: c.monitoring, Icon: Activity },
  { id: "connections", label: c.connections, Icon: Link },
  { id: "audit", label: c.audit, Icon: FileText },
  { id: "settings", label: c.settings, Icon: Settings },
] as const;
function readPage(): Page {
  return (
    navigation.find((n) => n.id === location.hash.slice(1))?.id || "overview"
  );
}
export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setSession(await api<Session>("/session"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : c.failed);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!session)
    return (
      <div className="loading-screen">
        <Brand />
        {error ? (
          <>
            <p className="error" role="alert">
              {error}
            </p>
            <button className="button primary" onClick={() => void load()}>
              {c.retry}
            </button>
          </>
        ) : (
          <p>
            <Spinner /> {c.loading}
          </p>
        )}
      </div>
    );
  if (!session.user)
    return <Login session={session} onLogin={() => void load()} />;
  return <Workspace session={session} onLogout={() => void load()} />;
}
function Login({
  session,
  onLogin,
}: {
  session: Session;
  onLogin: () => void;
}) {
  const [values, setValues] = useState({ email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function login(demo = false) {
    setBusy(true);
    setError("");
    try {
      await api(demo ? "/demo-login" : "/login", demo ? {} : values);
      onLogin();
    } catch (e) {
      setError(e instanceof Error ? e.message : c.failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <div className="login-brand">
        <Brand />
      </div>
      <main className="login-content">
        <div className="login-story">
          <div className="login-cloud">
            <Cloud size={64} strokeWidth={1.3} />
          </div>
          <h1>{c.loginTitle}</h1>
          <p>{c.loginBody}</p>
          <div className="login-principle">
            <CheckCircle2 size={20} />
            {c.policyTitle}
          </div>
        </div>
        <section className="login-form">
          <h2>{c.login}</h2>
          <p>{session.workspaceName || c.workspace}</p>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void login();
            }}
          >
            <Field
              label={c.email}
              type="email"
              autoComplete="username"
              value={values.email}
              onChange={(e) => setValues({ ...values, email: e.target.value })}
              required
              autoFocus
            />
            <Field
              label={c.password}
              type="password"
              autoComplete="current-password"
              value={values.password}
              onChange={(e) =>
                setValues({ ...values, password: e.target.value })
              }
              required
            />
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="button primary full-width" disabled={busy}>
              {busy ? <Spinner /> : null}
              {c.login}
            </button>
          </form>
          {session.demoAvailable && (
            <button
              className="button secondary full-width demo-button"
              disabled={busy}
              onClick={() => void login(true)}
            >
              <FlaskConical size={18} />
              {c.demo}
            </button>
          )}
          <p className="login-note">{c.loginNote}</p>
        </section>
      </main>
      <footer className="login-footer">
        {c.brand} · {c.tagline}
      </footer>
    </div>
  );
}
function Workspace({
  session,
  onLogout,
}: {
  session: Session;
  onLogout: () => void;
}) {
  const [data, setData] = useState<Overview | null>(null);
  const [page, setPage] = useState<Page>(readPage);
  const [connectionId, setConnectionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [mobile, setMobile] = useState(false);
  const [request, setRequest] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const notify = useCallback(
    (message: string, error = false) => setToast({ message, error }),
    [],
  );
  const refresh = useCallback(async () => {
    const result = await api<Overview>("/overview");
    setData(result);
    setError("");
    setConnectionId((id) =>
      result.connections.some((c) => c.id === id)
        ? id
        : result.connections[0]?.id || "",
    );
  }, []);
  useEffect(() => {
    void refresh().catch((e) => setError(e.message));
  }, [refresh]);
  const active = data?.runs.some((r) =>
    ["queued", "planning", "applying"].includes(r.status),
  );
  useEffect(() => {
    const interval = setInterval(
      () => void refresh().catch((e) => setError(e.message)),
      active ? 3000 : 15000,
    );
    return () => clearInterval(interval);
  }, [refresh, active]);
  useEffect(() => {
    if (!toast || toast.error) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const handler = () => {
      setPage(readPage());
      setMobile(false);
    };
    window.addEventListener("hashchange", handler);
    return () => window.removeEventListener("hashchange", handler);
  }, []);
  useEffect(() => {
    document.title = `${navigation.find((n) => n.id === page)?.label} · ${c.brand}`;
  }, [page]);
  function navigate(value: Page) {
    location.hash = value;
    setPage(value);
    setMobile(false);
  }
  async function act<T>(
    job: () => Promise<T>,
    message?: string,
  ): Promise<T | undefined> {
    if (busy) return;
    setBusy(true);
    try {
      const result = await job();
      await refresh();
      if (message) notify(message);
      return result;
    } catch (e) {
      notify(e instanceof Error ? e.message : c.failed, true);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await api("/logout", {});
      onLogout();
    } catch (e) {
      notify(e instanceof Error ? e.message : c.failed, true);
    }
  }
  if (!data)
    return (
      <div className="loading-screen">
        <Brand />
        {error ? (
          <>
            <p role="alert" className="error">
              {error}
            </p>
            <button
              className="button primary"
              onClick={() => void refresh().catch((e) => setError(e.message))}
            >
              {c.retry}
            </button>
          </>
        ) : (
          <p>
            <Spinner />
            {c.loading}
          </p>
        )}
      </div>
    );
  const selected = data.connections.find((c) => c.id === connectionId);
  const sandbox = selected ? isSimulated(selected) : false;
  const owner = data.user.role === "owner";
  const canWrite = data.user.role !== "viewer";
  const value = {
    data,
    connectionId,
    setConnectionId,
    busy,
    owner,
    canWrite,
    demoAvailable: session.demoAvailable,
    navigate,
    openRun: setRunId,
    refresh,
    act,
    notify,
  };
  return (
    <WorkspaceContext.Provider value={value}>
      <a className="skip-link" href="#main-content">
        {c.skip}
      </a>
      <div className="app-shell">
        {mobile && (
          <button
            className="sidebar-backdrop"
            aria-label={c.closeMenu}
            onClick={() => setMobile(false)}
          />
        )}
        <aside className={`sidebar ${mobile ? "is-open" : ""}`}>
          <div className="sidebar-brand">
            <Brand />
            <button
              className="icon-button mobile-only"
              onClick={() => setMobile(false)}
              aria-label={c.closeMenu}
            >
              <X size={20} />
            </button>
          </div>
          <label className="workspace-switch">
            <span>{c.workspace}</span>
            <select
              aria-label={c.chooseConnection}
              value={connectionId}
              onChange={(e) => setConnectionId(e.target.value)}
            >
              {!data.connections.length && (
                <option value="">{data.workspaceName}</option>
              )}
              {data.connections.map((connection) => (
                <option value={connection.id} key={connection.id}>
                  {connection.name} / {connectionLabel(connection)}
                </option>
              ))}
            </select>
          </label>
          <nav aria-label={c.workspace}>
            {navigation.map(({ id, label, Icon }) => (
              <a
                href={`#${id}`}
                key={id}
                onClick={() => navigate(id)}
                className={page === id ? "nav-link selected" : "nav-link"}
                aria-current={page === id ? "page" : undefined}
              >
                <Icon size={21} />
                <span>{label}</span>
                {id === "runs" &&
                  data.runs.some((r) => r.status === "awaiting_approval") && (
                    <span className="nav-count">
                      {
                        data.runs.filter(
                          (r) => r.status === "awaiting_approval",
                        ).length
                      }
                    </span>
                  )}
              </a>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-mode">
              {sandbox ? <FlaskConical size={22} /> : <Cloud size={22} />}
              <div>
                <strong>
                  {selected ? connectionLabel(selected) : c.noConnection}
                </strong>
                <p>
                  {sandbox
                    ? c.sandboxBody
                    : selected
                      ? scopeLabel(selected)
                      : c.noConnectionsBody}
                </p>
              </div>
            </div>
            <button className="nav-link logout" onClick={() => void logout()}>
              <LogOut size={20} />
              <span>{c.logout}</span>
            </button>
          </div>
        </aside>
        <div className="main-shell">
          <header className="topbar">
            <button
              className="icon-button mobile-only"
              onClick={() => setMobile(true)}
              aria-label={c.menu}
            >
              <Menu size={22} />
            </button>
            <div className="breadcrumbs">
              <span>{c.workspace}</span>
              <span>/</span>
              <strong>{navigation.find((n) => n.id === page)?.label}</strong>
            </div>
            <button
              className="account"
              onClick={() => navigate("settings")}
              aria-label={`${data.user.email} · ${c.settings}`}
              title={data.user.email}
            >
              <span className="account-role">{c[data.user.role]}</span>
              <span className="avatar">
                {data.user.email.slice(0, 2).toUpperCase()}
              </span>
            </button>
          </header>
          <main id="main-content" tabIndex={-1}>
            {error && (
              <div className="error refresh-error" role="alert">
                <AlertCircle size={18} />
                {error}
                <button
                  className="button secondary small"
                  onClick={() =>
                    void refresh().catch((e) => setError(e.message))
                  }
                >
                  <RefreshCw size={15} />
                  {c.retry}
                </button>
              </div>
            )}
            {page === "overview" ? (
              <HomePage onRequest={() => setRequest(true)} />
            ) : page === "agents" ? (
              <AgentsPage />
            ) : page === "resources" ? (
              <ResourcesPage />
            ) : page === "runs" ? (
              <RunsPage />
            ) : page === "monitoring" ? (
              <MonitoringPage />
            ) : page === "connections" ? (
              <ConnectionsPage />
            ) : page === "audit" ? (
              <AuditPage />
            ) : (
              <SettingsPage />
            )}
            <footer className="workspace-footer">
              <span>
                <i
                  className={
                    selected?.lastSync && !selected.error ? "synced" : ""
                  }
                />
                {c.lastSync}:{" "}
                {selected?.lastSync ? date(selected.lastSync) : c.notSynced}
              </span>
              <span>
                {c.brand} · {selected ? connectionLabel(selected) : c.workspace}
              </span>
            </footer>
          </main>
        </div>
      </div>
      {toast &&
        createPortal(
          <div
            className={`toast ${toast.error ? "toast-error" : ""}`}
            role={toast.error ? "alert" : "status"}
          >
            {toast.error ? (
              <AlertCircle size={20} />
            ) : (
              <CheckCircle2 size={20} />
            )}
            <span>{toast.message}</span>
            <button
              className="icon-button"
              aria-label={c.dismiss}
              onClick={() => setToast(null)}
            >
              <X size={18} />
            </button>
          </div>,
          document.querySelector("dialog[open]") || document.body,
        )}
      {request && (
        <Modal title={c.newRequest} onClose={() => setRequest(false)} wide>
          <div className="modal-body">
            <Composer onDone={() => setRequest(false)} />
          </div>
        </Modal>
      )}
      {runId && (
        <RunDetail key={runId} id={runId} onClose={() => setRunId(null)} />
      )}
    </WorkspaceContext.Provider>
  );
}
