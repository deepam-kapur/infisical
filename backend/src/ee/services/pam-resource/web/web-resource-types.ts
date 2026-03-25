import { z } from "zod";

import {
  WebAccountCredentialsSchema,
  WebAccountSchema,
  WebResourceConnectionDetailsSchema,
  WebResourceSchema
} from "./web-resource-schemas";

export type TWebResource = z.infer<typeof WebResourceSchema>;
export type TWebResourceConnectionDetails = z.infer<typeof WebResourceConnectionDetailsSchema>;

export type TWebAccount = z.infer<typeof WebAccountSchema>;
export type TWebAccountCredentials = z.infer<typeof WebAccountCredentialsSchema>;
