# Cloudstead pilot offer

**Customer-controlled Azure operations with agents that prepare changes and owners who approve execution.** The initial buyer is a small platform team or managed service provider maintaining a bounded Azure estate. Deploy one dedicated installation per end customer; an MSP does not pool unrelated customers into one instance.

## First sale

Offer a supervised 30-day pilot: deploy the customer-owned installation, connect one resource-group scope, configure three routine provisioning workflows and one App Service monitor, rehearse incident approval, and deliver an operating/backup runbook. Customer cloud charges and model usage are billed by their providers.

Commercial hypothesis to test in conversations: **€1,500 onboarding plus €299/month per customer installation** for software updates and business-hours support. These are proposed prices, not validated willingness to pay, revenue or a binding offer. Agree support hours, accepted resource scope, data handling, cloud cost ownership and liability in a reviewed customer contract before charging. Billing is manual; no card collection is implemented.

## Demonstration

1. Open the isolated sandbox and show its simulation indicator.
2. Ask the provisioner to prepare private storage; inspect the resource changes and approval record.
3. Approve the simulated saved plan and show the resulting inventory and audit event.
4. Simulate a monitor breach, review its evidence, propose and approve a restart.
5. Explain the live onboarding path: customer service principal, scoped Azure role, dedicated host and a supervised test subscription acceptance run.

The live implementation follows the same approval states but executes OpenTofu and Azure management APIs. Sandbox activity is product demonstration, not evidence that a customer's Azure configuration has passed acceptance.

## Pilot success measures

Record how many approved changes complete without manual intervention, time from request to reviewed plan, rejected unsafe requests, incident noise, restart outcomes and operator time spent. Compare these with the customer's existing process; do not promise savings before measurement.

Out of scope for this offer: unrestricted Terraform/HCL, autonomous production remediation, deletion/replacement, application data access, Kubernetes management, AWS/GCP provisioning or monitoring, compliance certification, shared SaaS tenancy, SSO, automatic billing and uptime guarantees. Add a capability when repeated pilot demand and its operational controls justify it.

## Optional compute visibility

The same installation can connect an AWS account/region or Google Cloud project for a limited compute assessment. This expands read visibility, not the Azure operational pilot's change scope. Start a demo with an AWS or GCP sample, inspect the coverage limits, then connect dedicated read credentials for a customer-approved live acceptance run. Do not promise whole-estate discovery, cost optimization or remediation on these clouds.
