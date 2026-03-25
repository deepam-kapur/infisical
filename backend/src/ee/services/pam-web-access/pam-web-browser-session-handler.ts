import net from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";

import { chromium } from "playwright";

import { KmsDataKey } from "@app/services/kms/kms-types";
import type { TKmsServiceFactory } from "@app/services/kms/kms-service";
import type { TPamSessionDALFactory } from "@app/ee/services/pam-session/pam-session-dal";
import type { TWebResourceConnectionDetails } from "@app/ee/services/pam-resource/web/web-resource-types";
import { logger } from "@app/lib/logger";

import {
  parseWsClientMessage,
  resolveEndReason,
  SessionEndReason,
  TSessionContext,
  TSessionHandlerResult,
  WsMessageType
} from "./pam-web-access-types";

// Load rrweb UMD bundle for injection into Playwright pages.
// readFileSync is required — require() on a UMD bundle returns the module, not a string.
// Use __filename (CJS) rather than import.meta.url so this compiles under "module": "commonjs"
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const _require = createRequire(__filename);
const RRWEB_PACKAGE_JSON = _require.resolve("rrweb/package.json");
const RRWEB_DIST_DIR = resolve(RRWEB_PACKAGE_JSON, "..", "dist");
// Try min.js first, fall back to umd.cjs, then non-minified .js
let RRWEB_SCRIPT: string;
let rrwebBundleFile: string;
for (const candidate of ["rrweb.min.js", "rrweb.umd.cjs", "rrweb.js"]) {
  try {
    RRWEB_SCRIPT = readFileSync(resolve(RRWEB_DIST_DIR, candidate), "utf8");
    rrwebBundleFile = candidate;
    break;
  } catch {
    // try next
  }
}
if (!RRWEB_SCRIPT!) {
  throw new Error(`rrweb UMD bundle not found in ${RRWEB_DIST_DIR}`);
}
// eslint-disable-next-line no-console
console.log(`[pam-web] rrweb bundle loaded: ${rrwebBundleFile!}`);

type TWebBrowserSessionParams = {
  connectionDetails: TWebResourceConnectionDetails;
  projectId: string;
};

type TWebBrowserSessionDeps = {
  kmsService: Pick<TKmsServiceFactory, "createCipherPairWithDataKey">;
  pamSessionDAL: Pick<TPamSessionDALFactory, "updateById">;
};

const createConnectAdapter = (relayPort: number): Promise<{ port: number; close: () => void }> => {
  return new Promise((resolve, reject) => {
    const server = net.createServer((clientSocket) => {
      const chunks: Buffer[] = [];
      let totalLen = 0;

      const onData = (chunk: Buffer) => {
        chunks.push(chunk);
        totalLen += chunk.length;

        const headerBuf = Buffer.concat(chunks, totalLen);
        const headerEnd = headerBuf.indexOf("\r\n\r\n");
        if (headerEnd === -1) return;

        clientSocket.removeListener("data", onData);

        const firstLine = headerBuf.slice(0, headerBuf.indexOf("\r\n")).toString("ascii");
        const isTunnel = firstLine.startsWith("CONNECT ");

        if (isTunnel) {
          clientSocket.write("HTTP/1.1 200 Connection established\r\n\r\n");
          const relaySocket = net.connect(relayPort, "127.0.0.1", () => {
            clientSocket.pipe(relaySocket);
            relaySocket.pipe(clientSocket);
          });
          relaySocket.on("error", () => {
            clientSocket.write("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            clientSocket.destroy();
          });
          clientSocket.on("error", () => relaySocket.destroy());
        } else {
          const rewrittenBuf = (() => {
            const headerStr = headerBuf.toString("latin1");
            const rewritten = headerStr
              .replace(
                /^([A-Z]+) https?:\/\/[^/\s]*(\S*) (HTTP\/\S+)/m,
                (_, method, pathQuery, version) => `${method} ${pathQuery || "/"} ${version}`
              )
              .replace(/^Proxy-Connection:[^\r\n]*\r\n/im, "");
            return Buffer.from(rewritten, "latin1");
          })();

          const relaySocket = net.connect(relayPort, "127.0.0.1", () => {
            relaySocket.write(rewrittenBuf);
            relaySocket.pipe(clientSocket);
            clientSocket.pipe(relaySocket);
          });
          relaySocket.on("error", () => {
            clientSocket.write("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            clientSocket.destroy();
          });
          clientSocket.on("error", () => relaySocket.destroy());
        }
      };

      clientSocket.on("data", onData);
      clientSocket.on("error", () => {});
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as net.AddressInfo;
      resolve({
        port: addr.port,
        close: () => server.close()
      });
    });

    server.on("error", reject);
  });
};

export const handleWebBrowserSession = async (
  ctx: TSessionContext,
  params: TWebBrowserSessionParams,
  deps: TWebBrowserSessionDeps
): Promise<TSessionHandlerResult> => {
  const { socket, relayPort, resourceName, sessionId, sendMessage, sendSessionEnd, isNearSessionExpiry, onCleanup } =
    ctx;
  const { connectionDetails, projectId } = params;
  const { kmsService, pamSessionDAL } = deps;
  const { host: rawHost, port, protocol, tlsSkipVerify } = connectionDetails;

  const isInDocker = existsSync("/.dockerenv");
  const host =
    isInDocker && relayPort === 0 && /^(localhost|127\.0\.0\.1)$/.test(rawHost) ? "host.docker.internal" : rawHost;

  const targetUrl = `${protocol}://${host}:${port}`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rrwebEvents: any[] = [];

  const adapter = relayPort > 0 ? await createConnectAdapter(relayPort) : null;
  const browser = await chromium.launch({
    args: [
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage"
    ]
  });

  try {
    const context = await browser.newContext({
      ...(adapter ? { proxy: { server: `http://127.0.0.1:${adapter.port}` } } : {}),
      ignoreHTTPSErrors: tlsSkipVerify
    });

    const page = await context.newPage();

    await page.exposeFunction("__rrwebEvent", (eventJson: string) => {
      try {
        rrwebEvents.push(JSON.parse(eventJson));
      } catch {
        // ignore malformed events
      }
    });

    await page.addInitScript(`
      ${RRWEB_SCRIPT}
      if (typeof rrweb !== 'undefined' && typeof rrweb.record === 'function') {
        rrweb.record({
          emit: function(e) { window.__rrwebEvent(JSON.stringify(e)); }
        });
      }
    `);

    await page.goto(targetUrl, { timeout: 30_000, waitUntil: "domcontentloaded" });

    const cdp = await context.newCDPSession(page);
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 80,
      maxWidth: 1920,
      maxHeight: 1080
    });

    cdp.on("Page.screencastFrame", (frame) => {
      sendMessage({ type: WsMessageType.Output, data: frame.data });
      cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
    });

    sendMessage({
      type: WsMessageType.Ready,
      data: JSON.stringify({ mode: "browser", url: targetUrl })
    });

    logger.info({ sessionId, targetUrl, resourceName }, "Web browser session established");

    socket.on("message", (rawData: Buffer | ArrayBuffer | Buffer[]) => {
      const msg = parseWsClientMessage(rawData);
      if (!msg) return;

      if (msg.type === WsMessageType.Input) {
        try {
          const event = JSON.parse(msg.data) as {
            type: string;
            x?: number;
            y?: number;
            key?: string;
            deltaX?: number;
            deltaY?: number;
            text?: string;
          };

          switch (event.type) {
            case "click":
              if (event.x !== undefined && event.y !== undefined) {
                page.mouse.click(event.x, event.y).catch(() => {});
              }
              break;
            case "mousemove":
              if (event.x !== undefined && event.y !== undefined) {
                page.mouse.move(event.x, event.y).catch(() => {});
              }
              break;
            case "keydown":
              if (event.key) page.keyboard.down(event.key).catch(() => {});
              break;
            case "keyup":
              if (event.key) page.keyboard.up(event.key).catch(() => {});
              break;
            case "type":
              if (event.text) page.keyboard.type(event.text).catch(() => {});
              break;
            case "scroll":
              if (event.deltaX !== undefined && event.deltaY !== undefined) {
                page.mouse.wheel(event.deltaX, event.deltaY).catch(() => {});
              }
              break;
            default:
              break;
          }
        } catch {
          logger.debug({ sessionId }, "Failed to parse browser input event");
        }
      } else if (msg.type === WsMessageType.Resize) {
        try {
          const { width, height } = JSON.parse(msg.data) as { width: number; height: number };
          page.setViewportSize({ width, height }).catch(() => {});
        } catch {
          logger.debug({ sessionId }, "Failed to parse resize event");
        }
      } else if (msg.type === WsMessageType.Control && msg.data === "quit") {
        sendSessionEnd(SessionEndReason.UserQuit);
        onCleanup();
      }
    });

    page.on("crash", () => {
      logger.error({ sessionId }, "Playwright page crashed");
      sendSessionEnd(resolveEndReason(isNearSessionExpiry));
      onCleanup();
    });

    page.on("close", () => {
      logger.info({ sessionId }, "Playwright page closed unexpectedly");
      sendSessionEnd(resolveEndReason(isNearSessionExpiry));
      onCleanup();
    });

    const finalizeRecording = async () => {
      if (rrwebEvents.length === 0) {
        logger.warn({ sessionId }, "rrweb recording is empty — no events captured; recording will not be stored");
        return;
      }

      try {
        const { encryptor } = await kmsService.createCipherPairWithDataKey({
          type: KmsDataKey.SecretManager,
          projectId
        });

        const snapshotEvents = [...rrwebEvents];
        const recordingJson = JSON.stringify({ events: snapshotEvents, eventCount: snapshotEvents.length });
        const { cipherTextBlob } = encryptor({ plainText: Buffer.from(recordingJson, "utf8") });

        await pamSessionDAL.updateById(sessionId, {
          encryptedLogsBlob: cipherTextBlob
        });

        logger.info({ sessionId, eventCount: snapshotEvents.length }, "rrweb recording finalized and encrypted");
      } catch (err) {
        logger.error(err, "Failed to finalize rrweb recording");
      }
    };

    return {
      cleanup: async () => {
        await finalizeRecording();

        try {
          await cdp.send("Page.stopScreencast").catch(() => {});
        } catch {
          // ignore
        }
        try {
          await browser.close();
        } catch (err) {
          logger.debug(err, "Error closing Playwright browser");
        }
        adapter?.close();
      }
    };
  } catch (err) {
    try {
      await browser.close();
    } catch {
      // ignore
    }
    adapter?.close();
    throw err;
  }
};
