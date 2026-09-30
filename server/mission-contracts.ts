import type { TerraformConfig } from "./contracts.js";

export type WebAppRequest = {
  name: string;
  environment: "dev" | "test";
  location: string;
  runtime: "node22" | "python312";
  owner: string;
  database: "none" | "existing-postgres";
  databaseHost?: string;
  databaseName?: string;
};
export type ReviewCheck = {
  id: string;
  category: "security" | "governance" | "architecture" | "cost";
  status: "passed" | "warning" | "blocked";
  title: string;
  detail: string;
};
export type MissionReview = {
  verdict: "ready" | "blocked";
  checks: ReviewCheck[];
  resourceCount: number;
  policyVersion: "2026-09-30";
};
export type Mission = {
  id: string;
  connectionId: string;
  kind: "webapp" | "terraform-review";
  title: string;
  status: "ready" | "blocked" | "planned";
  createdAt: string;
  updatedAt: string;
  requestedBy: string;
  mode: "azure" | "sandbox";
  request: WebAppRequest | null;
  config: TerraformConfig | null;
  review: MissionReview;
  steps: Array<{
    agent: "Architect" | "Reviewer" | "Terraform operator";
    title: string;
    detail: string;
    status: "done" | "waiting" | "blocked";
  }>;
  handoff: string[];
  baselineHash: string;
  runId: string | null;
};
