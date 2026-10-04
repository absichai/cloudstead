import type { AzureConnection, Connection } from "./contracts.js";
import { isAzureConnection } from "./providers.js";
import { AppError } from "./security.js";

export function assertAzureCapability(
  connection: Connection,
): asserts connection is AzureConnection {
  if (!isAzureConnection(connection))
    throw new AppError(
      400,
      "This connection supports read-only inventory and audit. Azure is required for infrastructure changes and monitoring.",
    );
}
