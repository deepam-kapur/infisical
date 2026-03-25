import { TPamSessions } from "@app/db/schemas";
import { TKmsServiceFactory } from "@app/services/kms/kms-service";
import { KmsDataKey } from "@app/services/kms/kms-types";

import { TPamSanitizedSession, TPamSessionCommandLog, TTerminalEvent } from "./pam-session-types";

export const decryptSessionCommandLogs = async ({
  projectId,
  encryptedLogs,
  kmsService
}: {
  projectId: string;
  encryptedLogs: Buffer;
  kmsService: Pick<TKmsServiceFactory, "createCipherPairWithDataKey">;
}) => {
  const { decryptor } = await kmsService.createCipherPairWithDataKey({
    type: KmsDataKey.SecretManager,
    projectId
  });

  const decryptedPlainTextBlob = decryptor({
    cipherTextBlob: encryptedLogs
  });

  const parsed: unknown = JSON.parse(decryptedPlainTextBlob.toString());
  return Array.isArray(parsed) ? (parsed as (TPamSessionCommandLog | TTerminalEvent)[]) : [];
};

export const decryptSession = async (
  session: TPamSessions,
  projectId: string,
  kmsService: Pick<TKmsServiceFactory, "createCipherPairWithDataKey">
) => {
  const logs = session.encryptedLogsBlob
    ? await decryptSessionCommandLogs({
        projectId,
        encryptedLogs: session.encryptedLogsBlob,
        kmsService
      })
    : [];

  return {
    ...session,
    logs,
    hasRecording: Boolean(session.encryptedLogsBlob) && logs.length === 0
  } as TPamSanitizedSession;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const decryptWebRecording = async ({
  projectId,
  encryptedLogs,
  kmsService
}: {
  projectId: string;
  encryptedLogs: Buffer;
  kmsService: Pick<TKmsServiceFactory, "createCipherPairWithDataKey">;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
}): Promise<{ events: any[]; eventCount: number }> => {
  const { decryptor } = await kmsService.createCipherPairWithDataKey({
    type: KmsDataKey.SecretManager,
    projectId
  });

  const decryptedBlob = decryptor({ cipherTextBlob: encryptedLogs });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const parsed: any = JSON.parse(decryptedBlob.toString());

  if (Array.isArray(parsed)) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    return { events: parsed, eventCount: parsed.length };
  }
  if (parsed && typeof parsed === "object" && Array.isArray(parsed.events)) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    return { events: parsed.events, eventCount: parsed.eventCount ?? parsed.events.length };
  }

  return { events: [], eventCount: 0 };
};
