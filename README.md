# Cloudstead

One cloud team for Azure, AWS and Google Cloud. Discover scoped compute resources and configuration risks; Azure infrastructure changes require owner approval. Customer-hosted software for small platform teams and service providers; deploy one installation per customer.

**Release candidate for supervised paid pilots.** The application, isolated demo and deployment package are implemented. Live Azure create/apply/restart acceptance and live AWS/GCP read acceptance still require customer test scopes. No public production deployment has been performed. Do not sell an uptime SLA or autonomous production remediation on this release.

## Try the isolated demo

Requires Docker with Compose v2 and Node 24 for the bootstrap helper.

```sh
node scripts/bootstrap.mjs --demo
docker compose --profile demo up -d --build
```

Open **http://127.0.0.1:4310** and choose the sandbox login. Resources, plans and incident simulations are clearly marked as simulated; this mode cannot store live cloud credentials or call a cloud provider. Demo and live profiles use different volumes. Run only one profile at a time because both bind loopback port 4310.

```sh
docker compose --profile demo stop
```

The bootstrap refuses to overwrite existing files. Reuse `.env.demo` on subsequent launches.

## What works

| Provider | Discover and audit | Changes and monitoring |
| --- | --- | --- |
| Azure | Selected resource group; supported resource configuration and ownership checks | Approved provisioning, Terraform and App Service monitoring/restart |
| AWS | EC2 instances and security groups in one account and region | Read-only |
| Google Cloud | Compute Engine instances and VPC firewall rules in one project | Read-only |

Choose a provider in **Connections**, or add a clearly labeled provider sandbox to try its audit without credentials. AWS and Google Cloud use dedicated read credentials saved encrypted in the customer installation. Setup downloads explain the required permissions: [AWS setup](docs/AWS-SETUP.md) · [Google Cloud setup](docs/GCP-SETUP.md).


- Start with three missions: **Audit my cloud**, **Create a web app**, **Review Terraform**. Scout records observed evidence, Architect produces an explicit design, Reviewer checks policy, then the Terraform operator requests a saved plan for owner approval.
- Discover subscriptions and resource groups visible to a dedicated Azure identity, or enter a known restricted scope manually; connect and run a scoped security/governance/monitoring assessment. Unknown and partial data stay visible.
- Prepare Linux B1 dev/test web-app hosting with Node 22/Python 3.12, system identity, HTTPS/TLS and optional existing-PostgreSQL metadata handoff. Review, export or plan the generated configuration while retaining managed resources.
- Download a credential-free DevOps kit for local checks, GitHub Actions or Azure Pipelines. The CI examples read trusted base-branch policy and review candidate JSON; they never deploy or execute candidate Terraform/scripts. See [mission scope](docs/MISSIONS.md).

- Open Home to explore the illustrated agent team, with Cloudstead Core in the center and six connected roles. Core opens mission control; agents open their saved missions, assessments, runs or monitoring activity, scoped to the selected connection.

- Connect an Azure service principal to one subscription/resource-group scope, synchronize inventory and inspect its resources.
- Ask the provisioner for a resource group, private storage account or virtual network; review an actual saved OpenTofu plan before approval and execution.
- Upload the supported Terraform JSON subset; retain state across runs. Delete/replacement plans and executable extensions are blocked.
- Poll App Service HTTP 5xx metrics, create incidents and propose a restart. An owner approves the action; cooldowns and uncertain-outcome handling prevent blind retries.
- Use owner/operator/viewer roles, encrypted saved cloud credentials and an audit trail. Optional BYO model translates intent into the same restricted action workflow.

## Deploy a live installation

```sh
node scripts/bootstrap.mjs --origin https://infra.example.com --email owner@example.com
docker compose --profile live up -d --build
```

First configure your hostname, HTTPS reverse proxy, backup storage and Azure application using [Azure setup](docs/AZURE-SETUP.md) and [Operations](docs/OPERATIONS.md). The process listens on `127.0.0.1:4310` on the host; expose it through your HTTPS proxy. Retrieve the initial owner password by opening the local `.env` file privately. The bootstrap never prints credentials. Preserve its encryption key with every backup.

## Boundaries

This version uses Azure public cloud for changes and scoped AWS/GCP compute reads, one application process and local durable state. It does not provide shared multi-tenant hosting, arbitrary HCL execution, Terraform imports, destructive changes, subnet/private-endpoint provisioning, SSO, key rotation, built-in billing or a high-availability scheduler. Private storage is management-plane provisioning; configure customer network connectivity separately before storing data. A private storage account has public access and shared keys disabled.

Custom JSON is the complete desired configuration for its connection, not a patch. Blueprints preserve previously successful managed resources. A connection supports up to 30 managed resources. Supported files contain a `resource` object with `azurerm_resource_group`, `azurerm_storage_account`, `azurerm_virtual_network`, `azurerm_service_plan` and/or `azurerm_linux_web_app`; no modules, data sources, provisioners, arbitrary expressions, provider or backend overrides. Export generated configurations from a run for inspection. Saved plans and state are sensitive and are never exposed as downloads.

AWS and Google Cloud assessments are bounded compute configuration observations, not complete account/project inventories or compliance assessments. They do not read cloud bills, VM contents, secrets, effective IAM or Kubernetes. A public IP or broad ingress rule does not establish reachable application exposure. Partial and unavailable data remain explicit; credentials never grant the product an AWS/GCP write workflow.

## Local development and verification

```sh
npm ci
npm run check
node scripts/bootstrap.mjs --self-test
npm audit --audit-level=high
```

Use Node 24. Install OpenTofu 1.12.6 on `PATH`, or set `TERRAFORM_BIN`; the native CLI test skips with a reason if neither is available. Docker contains OpenTofu 1.12.6 and AzureRM is pinned to 4.50.0. `npm run dev:web` serves the Vite development frontend; `npm run build` prepares the same-origin frontend served by the API.

For a local sandbox without Docker, after `--demo` bootstrap and `npm run build`:

```sh
node --env-file=.env.demo --import tsx server/index.ts
```

[API](docs/API.md) · [Release scope](docs/SPEC.md) · [Pilot offer](docs/PRODUCT.md) · [Operations](docs/OPERATIONS.md)
