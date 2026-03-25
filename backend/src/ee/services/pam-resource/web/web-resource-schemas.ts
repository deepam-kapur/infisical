import { z } from "zod";

import { PamResource } from "../pam-resource-enums";
import {
  BasePamAccountSchemaWithResource,
  BaseCreatePamAccountSchema,
  BaseCreatePamResourceSchema,
  BasePamAccountSchema,
  BasePamResourceSchema,
  BaseUpdatePamResourceSchema,
  BaseUpdatePamAccountSchema
} from "../pam-resource-schemas";

export const WebResourceConnectionDetailsSchema = z.object({
  host: z.string().min(1),
  port: z.coerce.number().int().min(1).max(65535),
  protocol: z.enum(["http", "https"]),
  tlsSkipVerify: z.boolean().default(false)
});

export const WebAccountCredentialsSchema = z.object({});

// Resource schemas
const BaseWebResourceSchema = BasePamResourceSchema.extend({ resourceType: z.literal(PamResource.Web) });

export const WebResourceSchema = BaseWebResourceSchema.extend({
  connectionDetails: WebResourceConnectionDetailsSchema,
  rotationAccountCredentials: WebAccountCredentialsSchema.nullable().optional()
});

export const SanitizedWebResourceSchema = WebResourceSchema;

// Web resources can work without a gateway — Playwright connects directly to the target.
// gatewayId is optional: omit it for internally-accessible web apps, or provide one
// for web apps that are only reachable through a PAM gateway.
export const CreateWebResourceSchema = BaseCreatePamResourceSchema.extend({
  gatewayId: z.string().uuid().optional(),
  connectionDetails: WebResourceConnectionDetailsSchema
});

export const UpdateWebResourceSchema = BaseUpdatePamResourceSchema.extend({
  gatewayId: z.string().uuid().optional(),
  connectionDetails: WebResourceConnectionDetailsSchema.optional()
});

// Account schemas
export const WebAccountSchema = BasePamAccountSchema.extend({
  credentials: WebAccountCredentialsSchema
});

export const CreateWebAccountSchema = BaseCreatePamAccountSchema.extend({
  credentials: WebAccountCredentialsSchema
});

export const UpdateWebAccountSchema = BaseUpdatePamAccountSchema.extend({
  credentials: WebAccountCredentialsSchema.optional()
});

export const SanitizedWebAccountWithResourceSchema = BasePamAccountSchemaWithResource.extend({
  resourceType: z.literal(PamResource.Web),
  credentials: WebAccountCredentialsSchema
});

export const WebResourceListItemSchema = z.object({
  name: z.literal("Web Application"),
  resource: z.literal(PamResource.Web)
});
