import { createContext, useContext } from "react";
import type { Overview } from "./api";
import { c } from "./copy";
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
}: {
  value: string;
  onChange: (value: string) => void;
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
        <option key={x.id} value={x.id}>
          {x.name} · {x.mode === "sandbox" ? c.sandbox : c.azure}
        </option>
      ))}
    </select>
  );
}
