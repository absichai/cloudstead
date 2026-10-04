import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { AzureConnection } from "./contracts.js";
import type { Mission } from "./mission-contracts.js";
import { AppError } from "./security.js";

export async function devopsPackage(
  mission: Mission,
  connection: AzureConnection,
) {
  if (!mission.config)
    throw new AppError(
      409,
      "Blocked configurations cannot be exported for execution.",
    );
  const policy = await readFile(resolve("server/policy.ts"), "utf8");
  const review = (await readFile(resolve("server/review.ts"), "utf8")).replace(
    '"./policy.js"',
    '"./policy.ts"',
  );
  const runner = `import { readFileSync, statSync } from 'node:fs';
import { reviewConfig } from './review.ts';
const [file, resourceGroup] = process.argv.slice(2);
try {
  if (!file || !resourceGroup) throw new Error('Usage: node .cloudstead/review.mjs infrastructure/main.tf.json RESOURCE_GROUP');
  if (statSync(file).size > 128 * 1024) throw new Error('Configuration exceeds 128 KiB.');
  const { review } = reviewConfig(JSON.parse(readFileSync(file, 'utf8')), resourceGroup);
  console.log(JSON.stringify(review, null, 2));
  if (review.verdict !== 'ready') process.exitCode = 1;
} catch { console.error('Review failed: check the JSON file, size and resource-group argument.'); process.exitCode = 1; }
`;
  const scope = connection.resourceGroup;
  // The validated Azure group name cannot contain shell quotes or interpolation.
  const github = `name: Cloudstead review
on:
  pull_request:
    paths: ['infrastructure/**', '.cloudstead/**', '.github/workflows/cloudstead-review.yml']
permissions:
  contents: read
jobs:
  review:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
        with:
          path: candidate
          persist-credentials: false
      - uses: actions/checkout@v4
        with:
          ref: \${{ github.event.pull_request.base.sha }}
          path: trusted
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - name: Review JSON with the base branch policy (no cloud credentials)
        run: node trusted/.cloudstead/review.mjs candidate/infrastructure/main.tf.json '${scope}'
`;
  const azure = `trigger: none
# Azure Repos: configure this as a required Build validation branch policy.
# YAML PR triggers apply to GitHub/Bitbucket repositories.
pr:
  branches:
    include: ['*']
pool:
  vmImage: ubuntu-latest
steps:
  - checkout: self
    fetchDepth: 0
    persistCredentials: false
  - task: NodeTool@0
    inputs:
      versionSpec: '24.x'
  - bash: |
      set -eu
      target="\${SYSTEM_PULLREQUEST_TARGETBRANCH:-}"
      case "$target" in refs/heads/*) ;; *) echo 'Run this as PR build validation.'; exit 1 ;; esac
      target="refs/remotes/origin/\${target#refs/heads/}"
      base=$(git rev-parse --verify "$target^{commit}")
      mkdir -p "$(Agent.TempDirectory)/cloudstead-trusted"
      for file in policy.ts review.ts review.mjs; do
        git show "$base:.cloudstead/$file" > "$(Agent.TempDirectory)/cloudstead-trusted/$file"
      done
      node "$(Agent.TempDirectory)/cloudstead-trusted/review.mjs" infrastructure/main.tf.json '${scope}'
    displayName: Review with target branch policy (no cloud credentials)
`;
  return {
    version: 1,
    missionId: mission.id,
    files: [
      {
        path: "infrastructure/main.tf.json",
        content: JSON.stringify(mission.config, null, 2) + "\n",
      },
      { path: ".cloudstead/policy.ts", content: policy },
      { path: ".cloudstead/review.ts", content: review },
      { path: ".cloudstead/review.mjs", content: runner },
      { path: ".github/workflows/cloudstead-review.yml", content: github },
      { path: "azure-pipelines-cloudstead.yml", content: azure },
      {
        path: "CLOUDSTEAD-REVIEW.md",
        content: `# Cloudstead review handoff\n\nPolicy ${mission.review.policyVersion}. Mission ${mission.id}.\n\nSave each package entry at its given path. Requires Node 24; there is no npm install and no cloud credential. The TypeScript sources use Node's native type stripping.\n\nLocal check:\n\nnode .cloudstead/review.mjs infrastructure/main.tf.json '${scope}'\n\nCommit the review tools to a protected base branch before enabling PR checks. The first PR introducing them cannot use an absent base policy; bootstrap those files through your normal trusted review. Both CI examples read policy tools from the base/target branch and parse the candidate JSON without executing Terraform or candidate scripts. Protect workflow and policy files with code-owner review. Configure required checks (GitHub) or Build validation (Azure Repos). Warnings are advisory; unsupported/unsafe configurations fail.\n\nThis only reviews the supported resource-only JSON subset, not arbitrary HCL, modules, Azure permissions, drift, resource prices, live availability or application security. The configuration is a complete desired-state snapshot for this connection. Review it in Cloudstead and request a new saved plan before owner approval. Do not combine two state owners for the same resources.\n\nNo repository was connected, no PR was posted and no pipeline was enabled automatically. Deployment and application code stay in your team's release process.\n`,
      },
    ],
  };
}
