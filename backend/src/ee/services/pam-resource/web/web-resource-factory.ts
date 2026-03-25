import { BadRequestError } from "@app/lib/errors";

import { TPamResourceFactory, TPamResourceInternalMetadata } from "../pam-resource-types";
import { TWebAccountCredentials, TWebResourceConnectionDetails } from "./web-resource-types";

export const webResourceFactory: TPamResourceFactory<
  TWebResourceConnectionDetails,
  TWebAccountCredentials,
  TPamResourceInternalMetadata
> = (_resourceType, connectionDetails) => {
  const validateConnection = async () => {
    // Web resource connectivity is validated at session time via the PAM relay tunnel.
    // No pre-session HTTP check is performed here.
    return connectionDetails;
  };

  const validateAccountCredentials = async (credentials: TWebAccountCredentials) => {
    // Web resources use no credentials — nothing to validate.
    return credentials;
  };

  const rotateAccountCredentials = async (): Promise<TWebAccountCredentials> => {
    throw new BadRequestError({ message: "Credential rotation is not supported for Web resources" });
  };

  const handleOverwritePreventionForCensoredValues = async (
    updatedAccountCredentials: TWebAccountCredentials
  ) => updatedAccountCredentials;

  return {
    validateConnection,
    validateAccountCredentials,
    rotateAccountCredentials,
    handleOverwritePreventionForCensoredValues
  };
};
