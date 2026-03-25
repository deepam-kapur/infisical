import { useState } from "react";
import { Helmet } from "react-helmet";
import { useParams } from "@tanstack/react-router";

import { PamResourceType, useGetPamAccountById } from "@app/hooks/api/pam";

import { useCanvasSession } from "./useCanvasSession";
import { useWebAccessSession } from "./useWebAccessSession";

// React disallows conditional hook calls. BrowserSession and TerminalSession are
// separate components — only one mounts based on resourceType, so only its hooks run.

const BrowserSession = ({
  accountId,
  projectId,
  orgId,
  setSessionEnded,
  account,
  sessionEnded
}: {
  accountId: string;
  projectId: string;
  orgId: string;
  setSessionEnded: (v: boolean) => void;
  account: { resource: { name: string }; name: string };
  sessionEnded: boolean;
}) => {
  const { canvasRef, isConnected, disconnect, reconnect } = useCanvasSession({
    accountId,
    projectId,
    orgId,
    resourceName: account.resource.name,
    accountName: account.name,
    onSessionEnd: () => setSessionEnded(true)
  });

  let statusLabel = "Connecting";
  let statusDotClass = "bg-yellow-500";
  if (isConnected) { statusLabel = "Connected"; statusDotClass = "bg-green-500"; }
  else if (sessionEnded) { statusLabel = "Disconnected"; statusDotClass = "bg-mineshaft-400"; }

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0d1117]">
      <div className="flex-1 overflow-hidden" style={{ minHeight: 0 }}>
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          style={{ display: "block", cursor: "default", outline: "none" }}
        />
      </div>
      <SessionBar
        statusLabel={statusLabel}
        statusDotClass={statusDotClass}
        isConnected={isConnected}
        sessionEnded={sessionEnded}
        resourceName={account.resource.name}
        accountName={account.name}
        onDisconnect={disconnect}
        onReconnect={() => { setSessionEnded(false); reconnect(); }}
      />
    </div>
  );
};

const TerminalSession = ({
  accountId,
  projectId,
  orgId,
  setSessionEnded,
  account,
  sessionEnded
}: {
  accountId: string;
  projectId: string;
  orgId: string;
  setSessionEnded: (v: boolean) => void;
  account: { resource: { name: string; resourceType: string }; name: string };
  sessionEnded: boolean;
}) => {
  const { containerRef, isConnected, disconnect, reconnect } = useWebAccessSession({
    accountId,
    projectId,
    orgId,
    resourceName: account.resource.name,
    accountName: account.name,
    resourceType: account.resource.resourceType,
    onSessionEnd: () => setSessionEnded(true)
  });

  let statusLabel = "Connecting";
  let statusDotClass = "bg-yellow-500";
  if (isConnected) { statusLabel = "Connected"; statusDotClass = "bg-green-500"; }
  else if (sessionEnded) { statusLabel = "Disconnected"; statusDotClass = "bg-mineshaft-400"; }

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0d1117]">
      <div className="thin-scrollbar flex-1 overflow-x-auto overflow-y-hidden p-2 [&_.xterm-viewport]:thin-scrollbar" style={{ minHeight: 0 }}>
        <div ref={containerRef} className="h-full" style={{ minWidth: "100%" }} />
      </div>
      <SessionBar
        statusLabel={statusLabel}
        statusDotClass={statusDotClass}
        isConnected={isConnected}
        sessionEnded={sessionEnded}
        resourceName={account.resource.name}
        accountName={account.name}
        onDisconnect={disconnect}
        onReconnect={() => { setSessionEnded(false); reconnect(); }}
      />
    </div>
  );
};

const SessionBar = ({
  statusLabel, statusDotClass, isConnected, sessionEnded, resourceName, accountName, onDisconnect, onReconnect
}: {
  statusLabel: string; statusDotClass: string; isConnected: boolean; sessionEnded: boolean;
  resourceName: string; accountName: string; onDisconnect: () => void; onReconnect: () => void;
}) => (
  <div className="flex items-center justify-between border-t border-mineshaft-600 bg-mineshaft-800 px-3 py-1.5 text-xs">
    <span className="flex items-center gap-1.5">
      <span className={`inline-block size-2 rounded-full ${statusDotClass}`} />
      <span className="text-mineshaft-300">{statusLabel}</span>
      {isConnected && (
        <button type="button" onClick={onDisconnect} className="ml-2 text-mineshaft-400 hover:text-red-400">
          Disconnect
        </button>
      )}
      {sessionEnded && (
        <button type="button" onClick={onReconnect} className="ml-2 text-mineshaft-400 hover:text-green-400">
          Reconnect
        </button>
      )}
    </span>
    <div className="flex items-center gap-4">
      <span>
        <span className="text-mineshaft-400">Resource:</span>{" "}
        <span className="text-mineshaft-300">{resourceName}</span>
      </span>
      <span className="text-mineshaft-500">|</span>
      <span>
        <span className="text-mineshaft-400">Account:</span>{" "}
        <span className="text-mineshaft-300">{accountName}</span>
      </span>
    </div>
  </div>
);

const PageContent = () => {
  const params = useParams({ strict: false }) as {
    accountId?: string; projectId?: string; orgId?: string;
  };
  const { accountId, projectId, orgId } = params;

  const { data: account, isPending } = useGetPamAccountById(accountId);
  const [sessionEnded, setSessionEnded] = useState(false);

  if (isPending) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0d1117] text-mineshaft-300">
        Loading...
      </div>
    );
  }

  if (!account) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0d1117]">
        <p className="text-mineshaft-300">Could not find PAM Account with ID {accountId}</p>
      </div>
    );
  }

  if (!accountId || !projectId) return null;

  const isWebBrowser = account.resource.resourceType === PamResourceType.Web;

  if (isWebBrowser) {
    return (
      <BrowserSession
        accountId={accountId}
        projectId={projectId}
        orgId={orgId ?? ""}
        setSessionEnded={setSessionEnded}
        account={account}
        sessionEnded={sessionEnded}
      />
    );
  }

  return (
    <TerminalSession
      accountId={accountId}
      projectId={projectId}
      orgId={orgId ?? ""}
      setSessionEnded={setSessionEnded}
      account={account}
      sessionEnded={sessionEnded}
    />
  );
};

export const PamAccountAccessPage = () => (
  <>
    <Helmet>
      <title>Web Access | Infisical</title>
      <link rel="icon" href="/infisical.ico" />
    </Helmet>
    <PageContent />
  </>
);
