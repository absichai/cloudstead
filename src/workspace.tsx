import { createContext, useContext } from "react";
import type { Overview } from "./api";
import { c } from "./copy";
import { connectionLabel } from "./cloud-copy";
import { isAzureConnection } from "../server/providers";
export type Page =
  | "overview"
  | "agents"
  | "resources"
  | "runs"
  | "monitoring"
  | "connections"
  | "audit"
  | "settings";
export type Workspace = {
  data: Overview;
  connectionId: string;
  setConnectionId: (id: string) => void;
  busy: boolean;
  owner: boolean;
  canWrite: boolean;
  demoAvailable: boolean;
  navigate: (page: Page) => void;
  openRun: (id: string) => void;
  refresh: () => Promise<void>;
  act: <T>(job: () => Promise<T>, message?: string) => Promise<T | undefined>;
  notify: (message: string, error?: boolean) => void;
};
export const WorkspaceContext = createContext<Workspace | null>(null);
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Workspace unavailable");
  return value;
}
export function ConnectionSelect({
  value,
  onChange,
  azureOnly = false,
}: {
  value: string;
  onChange: (value: string) => void;
  azureOnly?: boolean;
}) {
  const { data } = useWorkspace();
  return (
    <select
      aria-label={c.connection}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required
    >
      <option value="" disabled>
        {c.chooseConnection}
      </option>
      {data.connections.map((x) => (
        <option
          key={x.id}
          value={x.id}
          disabled={azureOnly && !isAzureConnection(x)}
        >
          {x.name} · {connectionLabel(x)}
        </option>
      ))}
    </select>
  );
}
