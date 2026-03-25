import { PamResourceType } from "../enums";
import { TBasePamAccount } from "./base-account";
import { TBasePamResource } from "./base-resource";

export type TWebConnectionDetails = {
  host: string;
  port: number;
  protocol: "http" | "https";
  tlsSkipVerify: boolean;
};

// Web resources need no credentials for v1 (browsing without auto-login)
export type TWebCredentials = Record<string, never>;

export type TWebResource = TBasePamResource & {
  resourceType: PamResourceType.Web;
  connectionDetails: TWebConnectionDetails;
};

export type TWebAccount = TBasePamAccount & {
  credentials: TWebCredentials;
};
