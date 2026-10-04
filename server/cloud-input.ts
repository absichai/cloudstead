import { z } from "zod";

const awsSecrets = {
  accessKeyId: z.string().regex(/^[A-Z0-9]{16,128}$/),
  secretAccessKey: z.string().min(16).max(256),
  sessionToken: z.string().min(1).max(16384).optional(),
};
const gcpSecrets = {
  clientEmail: z
    .string()
    .email()
    .max(254)
    .regex(/\.iam\.gserviceaccount\.com$/),
  privateKey: z.string().min(100).max(16384),
};
const name = z.string().trim().min(2).max(80);
export const awsConnectionSchema = z
  .object({
    name,
    accountId: z.string().regex(/^\d{12}$/),
    region: z.string().regex(/^(us|eu|ap|sa|ca|me|af|il|mx)-(?:[a-z]+-)+\d$/),
    ...awsSecrets,
  })
  .strict();
export const gcpConnectionSchema = z
  .object({
    name,
    projectId: z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/),
    ...gcpSecrets,
  })
  .strict();
export const awsCredentialsSchema = z.object(awsSecrets).strict();
export const gcpCredentialsSchema = z.object(gcpSecrets).strict();
