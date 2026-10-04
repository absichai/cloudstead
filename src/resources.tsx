import { useEffect, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import type { CloudResource } from "../server/contracts";
import { api } from "./api";
import { c } from "./copy";
import { cloud } from "./cloud-copy";
import { date, Empty, Modal, PageHeading, Panel, Spinner } from "./ui";
import { ConnectionSelect, useWorkspace } from "./workspace";
export function ResourcesPage() {
  const { data, connectionId, setConnectionId, busy, act, canWrite, refresh } =
    useWorkspace();
  const connection = data.connections.find((item) => item.id === connectionId);
  const [resources, setResources] = useState<CloudResource[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<CloudResource | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setResources([]);
    setSelected(null);
    if (!connectionId) {
      setResources([]);
      return;
    }
    setLoading(true);
    setError("");
    api<CloudResource[]>(
      `/resources?connectionId=${encodeURIComponent(connectionId)}`,
    )
      .then((r) => {
        if (current) setResources(r);
      })
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [connectionId]);
  async function sync() {
    const result = await act(
      () =>
        api<{ resources: CloudResource[] }>(
          `/connections/${connectionId}/sync`,
          {},
        ),
      c.inventorySynced,
    );
    if (result) setResources(result.resources);
    else await refresh().catch(() => undefined);
  }
  const shown = resources.filter((r) =>
    `${r.name} ${r.type} ${r.location} ${r.resourceGroup}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <>
      <PageHeading title={c.resources} subtitle={c.resourceSubtitle}>
        {canWrite && (
          <button
            className="button primary"
            disabled={!connectionId || busy}
            onClick={() => void sync()}
          >
            {busy ? <Spinner /> : <RefreshCw size={17} />} {c.sync}
          </button>
        )}
      </PageHeading>
      <div className="toolbar">
        <label className="search">
          <Search size={17} />
          <input
            aria-label={c.searchResources}
            placeholder={c.searchResources}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label className="sr-only" htmlFor="resource-connection">
          {c.connection}
        </label>
        <div id="resource-connection">
          <ConnectionSelect value={connectionId} onChange={setConnectionId} />
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {connection && (
        <p className="helper">
          {cloud.lastObserved}:{" "}
          {connection.lastSync ? date(connection.lastSync) : c.notSynced}
        </p>
      )}
      {connection?.error && (
        <p role="status" className="error">
          {connection.error} {cloud.retainedInventory}
        </p>
      )}
      <Panel>
        {loading ? (
          <div className="loading">
            <Spinner />
            {c.loading}
          </div>
        ) : shown.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{c.name}</th>
                  <th>{c.type}</th>
                  <th>{c.region}</th>
                  <th>{cloud.scope}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button
                        className="table-link"
                        onClick={() => setSelected(r)}
                      >
                        {r.name}
                      </button>
                    </td>
                    <td>
                      <code>{r.type.replace("Microsoft.", "")}</code>
                    </td>
                    <td>{r.location}</td>
                    <td>{r.resourceGroup}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={c.noResources} body={c.noResourcesBody} />
        )}
      </Panel>
      {selected && (
        <Modal title={selected.name} onClose={() => setSelected(null)}>
          <dl className="modal-body detail-list">
            {[
              [c.resourceId, selected.id],
              [c.type, selected.type],
              [c.region, selected.location],
              [cloud.scope, selected.resourceGroup],
            ].map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            <div>
              <dt>{c.tags}</dt>
              <dd>
                <pre>{JSON.stringify(selected.tags, null, 2)}</pre>
              </dd>
            </div>
          </dl>
        </Modal>
      )}
    </>
  );
}
