import { useEffect, useRef, useState } from "react";

import { Replayer } from "rrweb";
import "rrweb/dist/rrweb.css";

import { useGetPamSessionRecording } from "@app/hooks/api/pam";

type Props = {
  sessionId: string;
};

export const WebRecordingView = ({ sessionId }: Props) => {
  const { data, isLoading } = useGetPamSessionRecording(sessionId);
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const replayerRef = useRef<Replayer | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    if (!containerRef.current || !data?.events?.length) return;

    containerRef.current.innerHTML = "";
    replayerRef.current = null;

    const replayer = new Replayer(data.events, {
      root: containerRef.current,
      speed,
      showWarning: false,
      showDebug: false,
      mouseTail: {
        duration: 500,
        lineWidth: 3,
        strokeStyle: "rgba(255, 80, 80, 0.8)"
      }
    });
    replayerRef.current = replayer;

    replayer.on("finish", () => setIsPlaying(false));

      const scaleReplayer = () => {
      const replayerWrapper = containerRef.current?.querySelector(".replayer-wrapper") as HTMLDivElement | null;
      const outerWrapper = wrapperRef.current;
      if (!replayerWrapper || !outerWrapper) return;

      const iframe = replayerWrapper.querySelector("iframe") as HTMLIFrameElement | null;
      if (!iframe) return;

      const iframeW = iframe.offsetWidth || 1280;
      const iframeH = iframe.offsetHeight || 720;
      const outerW = outerWrapper.offsetWidth;

      const scale = outerW / iframeW;
      replayerWrapper.style.transformOrigin = "top left";
      replayerWrapper.style.transform = `scale(${scale})`;
      outerWrapper.style.height = `${iframeH * scale}px`;
    };

    const timer = setTimeout(scaleReplayer, 50);

    window.addEventListener("resize", scaleReplayer);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", scaleReplayer);
      replayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.events]);

  const handlePlay = () => {
    replayerRef.current?.play();
    setIsPlaying(true);
  };

  const handlePause = () => {
    replayerRef.current?.pause();
    setIsPlaying(false);
  };

  const handleRestart = () => {
    replayerRef.current?.play(0);
    setIsPlaying(true);
  };

  const handleSpeedChange = (newSpeed: number) => {
    setSpeed(newSpeed);
    replayerRef.current?.setConfig({ speed: newSpeed });
  };

  if (isLoading) {
    return (
      <div className="flex grow items-center justify-center text-mineshaft-400">Loading recording...</div>
    );
  }

  if (!data?.events?.length) {
    return (
      <div className="flex grow items-center justify-center text-bunker-300">
        <div className="text-center">
          <div className="mb-2">No recording available for this session</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 text-sm text-mineshaft-300">
        <span>{data.eventCount} recorded events</span>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-mineshaft-400">Speed:</span>
          {[0.5, 1, 2, 4].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => handleSpeedChange(s)}
              className={`rounded px-2 py-0.5 text-xs transition-colors ${
                speed === s
                  ? "bg-primary-500 text-white"
                  : "bg-mineshaft-700 text-mineshaft-300 hover:bg-mineshaft-600"
              }`}
            >
              {s}x
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {isPlaying ? (
            <button
              type="button"
              onClick={handlePause}
              className="rounded bg-mineshaft-700 px-3 py-1 text-xs text-mineshaft-200 hover:bg-mineshaft-600"
            >
              Pause
            </button>
          ) : (
            <button
              type="button"
              onClick={handlePlay}
              className="rounded bg-primary-600 px-3 py-1 text-xs text-white hover:bg-primary-500"
            >
              Play
            </button>
          )}
          <button
            type="button"
            onClick={handleRestart}
            className="rounded bg-mineshaft-700 px-3 py-1 text-xs text-mineshaft-200 hover:bg-mineshaft-600"
          >
            Restart
          </button>
        </div>
      </div>
      <div
        ref={wrapperRef}
        className="relative overflow-hidden rounded-lg border border-mineshaft-700 bg-black"
        style={{ minHeight: "200px" }}
      >
        <div ref={containerRef} />
      </div>
    </div>
  );
};
