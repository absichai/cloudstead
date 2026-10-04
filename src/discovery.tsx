import { useEffect, useState } from "react";
import {
  Download,
  RefreshCw,
  ShieldCheck,
  Search,
  AlertTriangle,
} from "lucide-react";
import type { DiscoveryReport } from "../server/discovery";
import { api, download } from "./api";
import { c } from "./copy";
import { cloud, connectionLabel } from "./cloud-copy";
import { scopeLabel } from "../server/providers";
import { m } from "./mission-copy";
import { date, Empty, Modal, Spinner } from "./ui";
import { useWorkspace } from "./workspace";
import "./missions.css";

export function CloudAudit({
  connectionId,
  onClose,
  autoRun = false,
}: {
  connectionId: string;
  onClose: () => void;
  autoRun?: boolean;
}) {
  const { data, canWrite, refresh } = useWorkspace();
  const [report, setReport] = useState<DiscoveryReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const connection = data.connections.find((x) => x.id === connectionId);
  async function run() {
    setLoading(true);
    setError("");
    try {
      setReport(
        await api<DiscoveryReport>(
          `/connections/${connectionId}/discovery`,
          {},
        ),
      );
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : c.failed);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setReport(null);
    setError("");
    api<DiscoveryReport | null>(
      `/connections/${connectionId}/discovery`,
      autoRun ? {} : undefined,
    )
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [connectionId, autoRun]);
  return (
    <Modal title={m.latestAudit} onClose={onClose} wide>
      <div className="modal-body">
        <div className="audit-context">
          <ShieldCheck size={20} />
          <div>
            <strong>{connection?.name}</strong>
            <p>
              {connection
                ? `${connectionLabel(connection)} · ${scopeLabel(connection)}`
                : ""}{" "}
              · {cloud.auditScope}
            </p>
          </div>
          {canWrite && (
            <button
              className="button secondary small"
              disabled={loading}
              onClick={() => void run()}
            >
              {loading ? <Spinner /> : <RefreshCw size={15} />}{" "}
              {report ? m.rerunAudit : m.runAudit}
            </button>
          )}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {loading ? (
          <div className="loading">
            <Spinner />
            {m.auditWorking}
          </div>
        ) : report ? (
          <DiscoveryResults report={report} />
        ) : (
          <Empty title={m.noAudit} body={m.noAuditBody} />
        )}
      </div>
    </Modal>
  );
}
export function DiscoveryResults({ report }: { report: DiscoveryReport }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const findings = report.findings.filter(
    (f) =>
      (filter === "all" ||
        (filter === "finding"
          ? f.status === "finding"
          : f.status === filter)) &&
      `${f.title} ${f.evidence} ${f.resourceId || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div className="discovery-report">
      {(report.mode === "sandbox" || report.simulated) && (
        <div className="info-bar">{m.sandboxEvidence}</div>
      )}
      <div className="audit-summary">
        <div>
          <span>{m.inspected}</span>
          <strong>{report.summary.resourceCount}</strong>
        </div>
        {(["high", "medium", "low", "unknown"] as const).map((level) => (
          <div key={level} className={`severity-${level}`}>
            <span>{m[level]}</span>
            <strong>{report.summary[level]}</strong>
          </div>
        ))}
      </div>
      <div className="inventory-summary">
        <div>
          <span>{m.resourceTypes}</span>
          <p>
            {report.summary.resourceTypes
              .map(
                (item) =>
                  `${item.type.replace("Microsoft.", "")} (${item.count})`,
              )
              .join(" · ")}
          </p>
        </div>
        <div>
          <span>{m.regions}</span>
          <p>{report.summary.regions.join(", ") || c.none}</p>
        </div>
      </div>
      <div className="report-meta">
        <span>
          {m.checked}: {date(report.checkedAt)}
        </span>
        <button
          className="text-button"
          onClick={() =>
            download(`cloudstead-assessment-${report.id}.json`, report)
          }
        >
          <Download size={15} />
          {m.exportReport}
        </button>
      </div>
      <details className="coverage-details">
        <summary>{m.limitations}</summary>
        <p>{cloud.reportBoundary}</p>
        <dl className="detail-grid">
          <div>
            <dt>{m.detailsAvailable}</dt>
            <dd>
              {report.coverage.detailsAvailable} /{" "}
              {report.coverage.detailsAttempted}
            </dd>
          </div>
          <div>
            <dt>{m.detailsUnknown}</dt>
            <dd>{report.coverage.detailsUnknown}</dd>
          </div>
        </dl>
        {report.coverage.limitations.length > 0 && (
          <ul>
            {report.coverage.limitations.map((limit, i) => (
              <li key={i}>{limit}</li>
            ))}
          </ul>
        )}
      </details>
      <div className="toolbar">
        <label className="search">
          <Search size={16} />
          <input
            aria-label={c.search}
            placeholder={c.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label={m.findings}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">{m.allFindings}</option>
          <option value="finding">{m.actionable}</option>
          <option value="unknown">{m.unknown}</option>
          <option value="passed">{m.passed}</option>
        </select>
      </div>
      {findings.length ? (
        <div className="finding-list">
          {findings.map((finding) => (
            <article
              className={`finding severity-${finding.severity}`}
              key={finding.id}
            >
              <div className="finding-heading">
                <span className="severity-label">
                  {finding.status === "unknown"
                    ? m.unknown
                    : finding.status === "passed"
                      ? m.passed
                      : m[
                          finding.severity as
                            "high" | "medium" | "low" | "info" | "unknown"
                        ] || finding.severity}
                </span>
                <h3>{finding.title}</h3>
                {finding.status === "passed" ? (
                  <ShieldCheck size={17} />
                ) : finding.status === "unknown" ? (
                  <AlertTriangle size={17} />
                ) : null}
              </div>
              <p>{finding.explanation}</p>
              {finding.resourceId && (
                <code className="resource-path">{finding.resourceId}</code>
              )}
              <details>
                <summary>{m.evidence}</summary>
                <p className="finding-evidence">{finding.evidence}</p>
                <h4>{m.recommendation}</h4>
                <p>{finding.recommendation}</p>
              </details>
            </article>
          ))}
        </div>
      ) : (
        <Empty title={m.noFindings} body={m.noFindingsBody} />
      )}
    </div>
  );
}
