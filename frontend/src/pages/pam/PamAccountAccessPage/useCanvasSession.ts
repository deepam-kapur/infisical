import { useCallback, useEffect, useRef, useState } from "react";

import { createNotification } from "@app/components/notifications";
import { apiRequest } from "@app/config/request";
import { MfaSessionStatus, TMfaSessionStatusResponse } from "@app/hooks/api/mfaSession/types";

type UseCanvasSessionOptions = {
  accountId: string;
  projectId: string;
  orgId: string;
  resourceName: string;
  accountName: string;
  onSessionEnd?: () => void;
};

export const useCanvasSession = ({
  accountId,
  projectId,
  orgId,
  resourceName,
  accountName,
  onSessionEnd
}: UseCanvasSessionOptions) => {
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const onSessionEndRef = useRef(onSessionEnd);

  useEffect(() => {
    onSessionEndRef.current = onSessionEnd;
  }, [onSessionEnd]);

  const renderFrame = useCallback((base64Jpeg: string) => {
    const canvas = canvasElRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      if (canvas.width !== img.naturalWidth) canvas.width = img.naturalWidth;
      if (canvas.height !== img.naturalHeight) canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
    };
    img.src = `data:image/jpeg;base64,${base64Jpeg}`;
  }, []);

  const sendWsMessage = useCallback((type: string, data: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, data }));
    }
  }, []);

  const openWebSocket = useCallback(
    (ticket: string) => {
      const { protocol, host } = window.location;
      const wsProtocol = protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${wsProtocol}//${host}/api/v1/pam/accounts/${accountId}/web-access?ticket=${encodeURIComponent(ticket)}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        let msg: { type: string; data?: string; reason?: string };
        try {
          msg = JSON.parse(event.data as string) as typeof msg;
        } catch {
          return;
        }

        if (msg.type === "ready") {
          setIsConnected(true);
          const canvas = canvasElRef.current;
          if (canvas) {
            sendWsMessage("resize", JSON.stringify({ width: canvas.clientWidth || 1280, height: canvas.clientHeight || 800 }));
          }
        } else if (msg.type === "output" && msg.data) {
          renderFrame(msg.data);
        } else if (msg.type === "session_end") {
          setIsConnected(false);
          if (msg.reason) {
            createNotification({ type: "warning", text: msg.reason });
          }
          onSessionEndRef.current?.();
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        setIsConnected(false);
        onSessionEndRef.current?.();
      };

      ws.onerror = () => {
        // onclose always fires after onerror
      };
    },
    [accountId, renderFrame, sendWsMessage]
  );

  const connect = useCallback(async () => {
    const requestTicket = async (mfaSessionId?: string) => {
      const { data } = await apiRequest.post<{ ticket: string }>(
        `/api/v1/pam/accounts/${accountId}/web-access-ticket`,
        { projectId, ...(mfaSessionId ? { mfaSessionId } : {}) }
      );
      return data.ticket;
    };

    try {
      const ticket = await requestTicket();
      openWebSocket(ticket);
    } catch (err: unknown) {
      const axiosErr = err as {
        response?: {
          data?: {
            error?: string;
            details?: {
              mfaSessionId?: string;
              policyName?: string;
            };
          };
        };
      };

      if (axiosErr?.response?.data?.error === "SESSION_MFA_REQUIRED") {
        const mfaSessionId = axiosErr.response.data.details?.mfaSessionId;
        if (!mfaSessionId) {
          createNotification({ type: "error", text: "MFA session could not be created. Please try again." });
          onSessionEndRef.current?.();
          return;
        }

        const mfaUrl = `${window.location.origin}/mfa-session/${mfaSessionId}`;
        const popup = window.open(mfaUrl, "_blank");

        createNotification({
          type: "info",
          text: "MFA verification required. Complete verification in the opened window."
        });

        const mfaVerified = await new Promise<boolean>((resolve) => {
          const startTime = Date.now();
          const interval = setInterval(async () => {
            if (Date.now() - startTime > 5 * 60 * 1000) {
              clearInterval(interval);
              resolve(false);
              return;
            }

            try {
              const resp = await apiRequest.get<TMfaSessionStatusResponse>(`/api/v2/mfa-sessions/${mfaSessionId}/status`);
              if (resp.data.status === MfaSessionStatus.ACTIVE) {
                clearInterval(interval);
                resolve(true);
              }
            } catch {
              clearInterval(interval);
              resolve(false);
            }
          }, 2000);
        });

        if (popup && !popup.closed) popup.close();

        if (!mfaVerified) {
          createNotification({ type: "error", text: "MFA verification timed out or failed." });
          onSessionEndRef.current?.();
          return;
        }

        try {
          const ticket = await requestTicket(mfaSessionId);
          openWebSocket(ticket);
          return;
        } catch {
          createNotification({ type: "error", text: "Failed to connect after MFA verification. Please try again." });
          onSessionEndRef.current?.();
          return;
        }
      }

      if (axiosErr?.response?.data?.error === "PolicyViolationError") {
        const policyName = axiosErr.response.data.details?.policyName ?? "Unknown policy";
        const shouldCreateRequest = window.confirm(
          `Access is protected by approval policy "${policyName}". Create an approval request now?`
        );

        if (shouldCreateRequest) {
          try {
            const { data: approvalData } = await apiRequest.post<{ request: { id: string } }>(
              "/api/v1/approval-policies/pam-access/requests",
              {
                projectId,
                requestData: {
                  accessDuration: "1h",
                  resourceName,
                  accountName
                }
              }
            );

            const approvalUrl = `${window.location.origin}/organizations/${orgId}/projects/pam/${projectId}/approval-requests/${approvalData.request.id}`;
            window.open(approvalUrl, "_blank", "noopener,noreferrer");

            createNotification({
              type: "info",
              text: "Approval request created. Reconnect after it is approved."
            });
          } catch {
            createNotification({ type: "error", text: "Failed to create approval request." });
          }
        }

        onSessionEndRef.current?.();
        return;
      }

      createNotification({ type: "error", text: "Failed to start browser session. Check your network and try again." });
      onSessionEndRef.current?.();
    }
  }, [accountId, projectId, orgId, resourceName, accountName, openWebSocket]);

  const disconnect = useCallback(() => {
    const ws = wsRef.current;
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "control", data: "quit" }));
      }
      ws.close();
    }
    wsRef.current = null;
  }, []);

  const reconnect = useCallback(() => {
    disconnect();
    void connect();
  }, [disconnect, connect]);

  const attachCanvasListeners = useCallback(
    (canvas: HTMLCanvasElement) => {
      const getCoords = (e: MouseEvent) => {
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        return {
          x: Math.round((e.clientX - rect.left) * scaleX),
          y: Math.round((e.clientY - rect.top) * scaleY)
        };
      };

      const onClick = (e: MouseEvent) => {
        canvas.focus();
        sendWsMessage("input", JSON.stringify({ type: "click", ...getCoords(e) }));
      };

      const onMouseMove = (e: MouseEvent) => {
        sendWsMessage("input", JSON.stringify({ type: "mousemove", ...getCoords(e) }));
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        sendWsMessage("input", JSON.stringify({ type: "scroll", deltaX: e.deltaX, deltaY: e.deltaY }));
      };

      const onKeyDown = (e: KeyboardEvent) => {
        e.preventDefault();
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          sendWsMessage("input", JSON.stringify({ type: "type", text: e.key }));
        } else {
          sendWsMessage("input", JSON.stringify({ type: "keydown", key: e.key }));
        }
      };

      const onKeyUp = (e: KeyboardEvent) => {
        if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) {
          sendWsMessage("input", JSON.stringify({ type: "keyup", key: e.key }));
        }
      };

      const onResize = () => {
        const rect = canvas.getBoundingClientRect();
        sendWsMessage("resize", JSON.stringify({ width: Math.round(rect.width), height: Math.round(rect.height) }));
      };

      canvas.addEventListener("click", onClick);
      canvas.addEventListener("mousemove", onMouseMove);
      canvas.addEventListener("wheel", onWheel, { passive: false });
      canvas.addEventListener("keydown", onKeyDown);
      canvas.addEventListener("keyup", onKeyUp);

      const resizeObserver = new ResizeObserver(onResize);
      resizeObserver.observe(canvas);

      return () => {
        canvas.removeEventListener("click", onClick);
        canvas.removeEventListener("mousemove", onMouseMove);
        canvas.removeEventListener("wheel", onWheel);
        canvas.removeEventListener("keydown", onKeyDown);
        canvas.removeEventListener("keyup", onKeyUp);
        resizeObserver.disconnect();
      };
    },
    [sendWsMessage]
  );

  const hasConnectedRef = useRef(false);

  const canvasRef = useCallback(
    (node: HTMLCanvasElement | null) => {
      canvasElRef.current = node;
      if (node && !hasConnectedRef.current) {
        hasConnectedRef.current = true;
        // eslint-disable-next-line no-param-reassign
        node.tabIndex = 0; // required for keyboard events
        node.focus();
        attachCanvasListeners(node);
        void connect();
      }
    },
    [connect, attachCanvasListeners]
  );

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  return { canvasRef, isConnected, disconnect, reconnect };
};
