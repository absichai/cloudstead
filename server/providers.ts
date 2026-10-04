import type { AzureConnection, Connection } from "./contracts.js";

export function isAzureConnection(
  connection: Connection,
): connection is AzureConnection {
  return connection.mode === "azure" || connection.mode === "sandbox";
}
export function isSimulated(connection: Connection) {
  return (
    connection.mode === "sandbox" ||
    (!isAzureConnection(connection) && connection.simulated)
  );
}
export function providerName(connection: Connection) {
  return connection.mode === "aws"
    ? "AWS"
    : connection.mode === "gcp"
      ? "Google Cloud"
      : "Azure";
}
export function scopeLabel(connection: Connection) {
  return connection.mode === "aws"
    ? `${connection.accountId} / ${connection.region}`
    : connection.mode === "gcp"
      ? connection.projectId
      : connection.resourceGroup;
}
