import {
  EC2Client,
  DescribeInstancesCommand,
  DescribeSecurityGroupsCommand,
} from "@aws-sdk/client-ec2";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { isIP } from "node:net";
import type {
  AwsConnection,
  CloudResource,
  ComputeCredentials,
  ComputeSnapshot,
} from "./contracts.js";
import type { DiscoveryFinding } from "./discovery.js";
import { AppError } from "./security.js";
import {
  boundedFetch,
  collectService,
  finishSnapshot,
  ingressFinding,
  metadataFinding,
  object,
  publicIpFinding,
  ScopeError,
  shortText,
} from "./compute-http.js";

type AwsCredentials = Extract<ComputeCredentials, { provider: "aws" }>;
type Operation = "identity" | "instances" | "groups";
export type AwsRead = (
  operation: Operation,
  token: string | undefined,
  signal: AbortSignal,
) => Promise<unknown>;
const REGION =
  /^(af|ap|ca|eu|il|me|mx|sa|us)-(central|east|west|north|northeast|northwest|south|southeast|southwest)-[1-9][0-9]?$/;

function clientRead(
  connection: AwsConnection,
  credentials: AwsCredentials,
  signal: AbortSignal,
): AwsRead {
  const stsHost = `sts.${connection.region}.amazonaws.com`;
  const ec2Host = `ec2.${connection.region}.amazonaws.com`;
  // Supply credentials and endpoints explicitly; neither the host identity nor endpoint environment variables select the destination.
  const requestHandler = {
    async handle(request: {
      protocol: string;
      hostname: string;
      path: string;
      method: string;
      headers: Record<string, string>;
      body?: unknown;
    }) {
      if (
        request.protocol !== "https:" ||
        ![stsHost, ec2Host].includes(request.hostname) ||
        request.path !== "/" ||
        request.method !== "POST" ||
        typeof request.body !== "string"
      )
        throw new ScopeError();
      const response = await boundedFetch(
        new URL(`https://${request.hostname}/`),
        { method: "POST", headers: request.headers, body: request.body },
        signal,
      );
      return {
        response: {
          statusCode: response.status,
          headers: Object.fromEntries(response.headers),
          body: new Uint8Array(await response.arrayBuffer()),
        },
      };
    },
  };
  const config = {
    region: connection.region,
    credentials: {
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
      ...(credentials.sessionToken
        ? { sessionToken: credentials.sessionToken }
        : {}),
    },
    maxAttempts: 2,
    requestHandler,
  };
  const sts = new STSClient({ ...config, endpoint: `https://${stsHost}` });
  const ec2 = new EC2Client({ ...config, endpoint: `https://${ec2Host}` });
  return (operation, token) =>
    operation === "identity"
      ? sts.send(new GetCallerIdentityCommand({}), { abortSignal: signal })
      : operation === "instances"
        ? ec2.send(
            new DescribeInstancesCommand({ MaxResults: 100, NextToken: token }),
            { abortSignal: signal },
          )
        : ec2.send(
            new DescribeSecurityGroupsCommand({
              MaxResults: 100,
              NextToken: token,
            }),
            { abortSignal: signal },
          );
}

function tags(value: unknown) {
  const result: Record<string, string> = {};
  let name: string | undefined;
  if (Array.isArray(value))
    for (const entry of value.slice(0, 100)) {
      const tag = object(entry);
      const text = shortText(tag?.Value);
      if (!tag || text === null) continue;
      if (tag.Key === "owner" || tag.Key === "environment")
        result[tag.Key] = text;
      if (tag.Key === "Name") name = text;
    }
  return { values: result, name, known: Array.isArray(value) };
}
function broadIngress(value: unknown) {
  if (!Array.isArray(value)) return false;
  return value.some((entry) => {
    const rule = object(entry);
    if (!rule || typeof rule.IpProtocol !== "string") return false;
    return (
      (Array.isArray(rule.IpRanges) &&
        rule.IpRanges.some((range) => object(range)?.CidrIp === "0.0.0.0/0")) ||
      (Array.isArray(rule.Ipv6Ranges) &&
        rule.Ipv6Ranges.some((range) => object(range)?.CidrIpv6 === "::/0"))
    );
  });
}

export class Aws {
  constructor(private readonly readOverride?: AwsRead) {}
  async scan(
    connection: AwsConnection,
    input: ComputeCredentials,
  ): Promise<ComputeSnapshot> {
    if (
      !/^\d{12}$/.test(connection.accountId) ||
      !REGION.test(connection.region) ||
      input.provider !== "aws" ||
      !/^[A-Z0-9]{16,128}$/.test(input.accessKeyId) ||
      typeof input.secretAccessKey !== "string" ||
      input.secretAccessKey.length < 16 ||
      input.secretAccessKey.length > 256 ||
      (input.sessionToken !== undefined &&
        (typeof input.sessionToken !== "string" ||
          input.sessionToken.length < 1 ||
          input.sessionToken.length > 16384))
    )
      throw new AppError(
        400,
        "AWS requires a valid account, public-cloud region and explicit access credentials.",
      );
    const signal = AbortSignal.timeout(120_000);
    const read = this.readOverride || clientRead(connection, input, signal);
    let identity: Record<string, unknown> | null;
    try {
      identity = object(await read("identity", undefined, signal));
    } catch {
      throw new AppError(
        502,
        "AWS identity verification failed. Check credentials, session expiry and connectivity.",
      );
    }
    if (
      identity?.Account !== connection.accountId ||
      typeof identity.Arn !== "string" ||
      !identity.Arn.startsWith(`arn:aws:`) ||
      !identity.Arn.includes(`:${connection.accountId}:`) ||
      identity.Arn.endsWith(":root")
    )
      throw new AppError(
        400,
        "AWS identity does not match the selected account or uses unsupported root credentials.",
      );
    const instances = await collectService(
      "EC2 instances",
      signal,
      async (token) => {
        const response = object(await read("instances", token, signal));
        if (!response || !Array.isArray(response.Reservations))
          throw new Error("Invalid response");
        const items: unknown[] = [];
        let partial = false;
        for (const value of response.Reservations) {
          const reservation = object(value);
          if (
            typeof reservation?.OwnerId === "string" &&
            reservation.OwnerId !== connection.accountId
          )
            throw new ScopeError();
          if (
            !reservation ||
            reservation.OwnerId !== connection.accountId ||
            !Array.isArray(reservation.Instances)
          ) {
            partial = true;
            continue;
          }
          items.push(...reservation.Instances);
        }
        return { items, token: response.NextToken, partial };
      },
    );
    const groups = await collectService(
      "EC2 security groups",
      signal,
      async (token) => {
        const response = object(await read("groups", token, signal));
        if (!response || !Array.isArray(response.SecurityGroups))
          throw new Error("Invalid response");
        return { items: response.SecurityGroups, token: response.NextToken };
      },
    );
    const resources: CloudResource[] = [];
    const findings: DiscoveryFinding[] = [];
    const seen = new Set<string>();
    for (const list of [instances, groups])
      for (const value of list.items) {
        const item = object(value);
        const isInstance = list === instances;
        if (
          !isInstance &&
          typeof item?.OwnerId === "string" &&
          item.OwnerId !== connection.accountId
        )
          throw new ScopeError();
        const resourceId = isInstance ? item?.InstanceId : item?.GroupId;
        if (
          !item ||
          typeof resourceId !== "string" ||
          !(isInstance ? /^i-[0-9a-f]{8,17}$/ : /^sg-[0-9a-f]{8,17}$/).test(
            resourceId,
          ) ||
          (!isInstance && item.OwnerId !== connection.accountId)
        ) {
          list.service.status = "partial";
          continue;
        }
        const metadata = tags(item.Tags);
        const id = `arn:aws:ec2:${connection.region}:${connection.accountId}:${isInstance ? "instance" : "security-group"}/${resourceId}`;
        if (seen.has(id)) {
          list.service.status = "partial";
          continue;
        }
        seen.add(id);
        const resource: CloudResource = {
          id,
          name: metadata.name || resourceId,
          type: isInstance ? "AWS.EC2/Instance" : "AWS.EC2/SecurityGroup",
          location: connection.region,
          resourceGroup: connection.accountId,
          tags: metadata.values,
        };
        resources.push(resource);
        list.service.count++;
        findings.push(...metadataFinding(resource, metadata.known));
        if (
          isInstance &&
          typeof item.PublicIpAddress === "string" &&
          isIP(item.PublicIpAddress)
        )
          findings.push(publicIpFinding(resource));
        if (!isInstance && broadIngress(item.IpPermissions))
          findings.push(ingressFinding(resource));
      }
    return finishSnapshot(resources, findings, [instances, groups]);
  }
}
