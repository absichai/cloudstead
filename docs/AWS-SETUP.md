# AWS read-only compute connection

Cloudstead reads EC2 instances and security groups in **one AWS account and one commercial region**. Untagged instances are included. It cannot provision, restart, monitor or modify AWS resources. Other regions/services, billing and effective IAM are outside this connection's coverage.

## Dedicated read identity

An AWS administrator creates a dedicated identity with this policy, replacing the region with the selected connection region:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["ec2:DescribeInstances", "ec2:DescribeSecurityGroups"],
      "Resource": "*",
      "Condition": { "StringEquals": { "aws:RequestedRegion": "eu-west-1" } }
    }
  ]
}
```

These list operations use `Resource: "*"`; this does not grant writes or access to VM contents. Organization policies and explicit denies still apply. Cloudstead does not request AdministratorAccess, broad ReadOnlyAccess, IAM mutation, S3 access or user-data reads. `sts:GetCallerIdentity` verifies the account before inventory; AWS does not require a permission grant for that call. A successful identity call alone does not validate inventory access.

Prefer temporary credentials issued to a dedicated role using your existing trusted identity workflow. This release accepts an explicit access key ID, secret access key and optional session token; it does not assume roles, refresh temporary sessions or use the host credential chain. Root identities are rejected. GovCloud and China partitions are not supported.

## Connect and rotate

1. In a **private live installation**, choose Connections → AWS.
2. Enter the expected 12-digit account ID, one region and the dedicated credentials. Supply the session token whenever using temporary credentials.
3. Cloudstead checks the STS account, reads both EC2 services and only then stores the connection and encrypted credentials. If both services fail, connection creation fails. A readable service plus an unreadable service produces explicit partial coverage.
4. Use credential replacement before a temporary session expires or after rotating an access key. Replacement performs a fresh scoped read before replacing the encrypted credential. Revoke the old credential in AWS after verifying replacement. Cloudstead does not revoke IAM keys.

Secrets remain AES-GCM encrypted in the customer installation, bound to the connection ID. Preserve the installation encryption key separately from backups. No credential material is returned by connection APIs, audit reports or Terraform exports. Public demo installations reject live credentials; demo inventory is simulated.

## Evidence and limits

The report checks owner/environment tags, observed public IPv4 assignment and explicit security-group ingress sources `0.0.0.0/0` or `::/0`. Only owner/environment tag values are retained; a Name tag may supply a display name. The adapter does not read VM files, user data, application secrets or data-plane objects. The DescribeInstances API can return additional provider fields in transit; Cloudstead discards them rather than persisting or reporting them.

Public IPs and broad rules do not establish reachability: attachment, routing, network ACLs, load balancers and effective access are not evaluated. Omitted fields remain unknown; IPv6 assignment variants and implicit settings are not presented as passing checks.

Each service has a 20-page/2,000-resource cap, each response an 8 MB limit, and each scan a 120-second deadline. Repeated tokens, malformed resources, denied reads and truncation produce incomplete coverage. Complete refresh failure preserves the prior snapshot; its timestamp remains visible. A successful scan proves only the selected API reads at that time.

## References and validation

- [DescribeInstances](https://docs.aws.amazon.com/AWSEC2/latest/APIReference/API_DescribeInstances.html)
- [DescribeSecurityGroups](https://docs.aws.amazon.com/AWSEC2/latest/APIReference/API_DescribeSecurityGroups.html)
- [GetCallerIdentity](https://docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html)
- [IAM security best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html)
- [EC2 pagination](https://docs.aws.amazon.com/ec2/latest/devguide/ec2-api-pagination.html)

Automated tests exercise official SDK signing/XML parsing with local HTTP doubles, scope rejection, partial reads and limits. These tests are not live AWS account acceptance.
