"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { preferContinuousFocus } from "~/utils/scan/cameraFocus";
import Button from "./Button";

/**
 * The current camera frame, long side capped at maxSide if given. The canvas
 * is reused by the next grab, so read it right away.
 */
export type FrameGrabber = (maxSide?: number) => HTMLCanvasElement | null;

interface CameraFeedProps {
  /** Called with a full-resolution snapshot of the current frame. */
  onCapture?: (frame: HTMLCanvasElement) => void;
  /** Show the capture button (default true). */
  showCaptureButton?: boolean;
  /** Called if the camera can't start (permission denied, no camera, etc). */
  onError?: (error: unknown) => void;
  /** Called once the stream is playing, with the frame size in pixels. */
  onReady?: (size: { width: number; height: number }) => void;
  /** Drawn on top of the live video, e.g. a framing guide. */
  overlay?: React.ReactNode;
  disabled?: boolean;
  captureLabel?: string;
  /**
   * Called once the stream is playing with a function that snapshots the
   * current frame (a new canvas each call, or null if there's no frame yet),
   * and with null when the feed goes away. For callers that look at frames
   * continuously, e.g. live card detection. Pass maxSide to get a smaller
   * canvas straight away instead of a full-resolution one.
   */
  onFrameSource?: (grab: FrameGrabber | null) => void;
  /**
   * Called with the video track once the stream starts (null when it stops),
   * for camera hints like where to focus (~/utils/scan/cameraFocus).
   */
  onTrack?: (track: MediaStreamTrack | null) => void;
  /**
   * Ask for a sharper picture (up to 1080p) and continuous autofocus, for
   * reading small print. Off by default: plain previews don't need it.
   */
  detailed?: boolean;
}

/**
 * Live camera preview with a capture button. Prefers the rear camera on
 * phones and stops the stream when it unmounts.
 */
export default function CameraFeed({
  onCapture,
  showCaptureButton = true,
  onError,
  onReady,
  overlay,
  disabled = false,
  captureLabel = "Capture",
  onFrameSource,
  onTrack,
  detailed = false,
}: CameraFeedProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);

  // Keep the latest error callback without restarting the camera when it changes.
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);
  const onTrackRef = useRef(onTrack);
  useEffect(() => {
    onTrackRef.current = onTrack;
  }, [onTrack]);
  const detailedRef = useRef(detailed);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;

    // mediaDevices is missing on insecure origins (plain http that isn't localhost).
    if (typeof navigator.mediaDevices?.getUserMedia !== "function") {
      const error = new Error("Camera API is not available");
      error.name = "NotSupportedError";
      onErrorRef.current?.(error);
      return;
    }

    void navigator.mediaDevices
      .getUserMedia({
        video: detailedRef.current
          ? { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: { ideal: "environment" } },
        audio: false,
      })
      .then(async (mediaStream) => {
        if (cancelled) {
          mediaStream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = mediaStream;
        const track = mediaStream.getVideoTracks()[0] ?? null;
        if (track && detailedRef.current) void preferContinuousFocus(track);
        onTrackRef.current?.(track);
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = mediaStream;
        await video.play();
      })
      .catch((error: unknown) => {
        if (!cancelled) onErrorRef.current?.(error);
      });

    return () => {
      cancelled = true;
      if (stream) onTrackRef.current?.(null);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setReady(true);
    onReady?.({ width: video.videoWidth, height: video.videoHeight });
  }, [onReady]);

  /** Draw the current frame into `canvas`, sized to fit maxSide, or null before frames exist. */
  const drawFrame = useCallback((canvas: HTMLCanvasElement, maxSide?: number): HTMLCanvasElement | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return null;

    const scale = maxSide ? Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight)) : 1;
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    if (scale < 1) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  }, []);

  // The live scanner grabs a frame several times a second. A new canvas each
  // time ran iOS Safari out of canvas memory (it frees them lazily), which
  // crashed and reloaded the tab, so every grab reuses this one.
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(
    () => () => {
      const canvas = frameCanvasRef.current;
      frameCanvasRef.current = null;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    },
    [],
  );

  const grabFrame = useCallback<FrameGrabber>(
    (maxSide) => {
      frameCanvasRef.current ??= document.createElement("canvas");
      return drawFrame(frameCanvasRef.current, maxSide);
    },
    [drawFrame],
  );

  // A capture is handed off and may be kept, so it gets a canvas of its own.
  const capture = useCallback(() => {
    const canvas = drawFrame(document.createElement("canvas"));
    if (canvas) onCapture?.(canvas);
  }, [drawFrame, onCapture]);

  // Hand out the frame grabber once frames exist, and take it back on unmount.
  const onFrameSourceRef = useRef(onFrameSource);
  useEffect(() => {
    onFrameSourceRef.current = onFrameSource;
  }, [onFrameSource]);
  useEffect(() => {
    if (!ready) return;
    onFrameSourceRef.current?.(grabFrame);
    return () => onFrameSourceRef.current?.(null);
  }, [ready, grabFrame]);

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative w-full max-w-xl overflow-hidden rounded-lg bg-black">
        <video
          ref={videoRef}
          className="block h-auto w-full"
          onLoadedMetadata={handleLoadedMetadata}
          autoPlay
          muted
          playsInline
        />
        {ready && overlay}
      </div>
      {showCaptureButton && (
        <Button type="button" onClick={capture} disabled={disabled || !ready}>
          {captureLabel}
        </Button>
      )}
    </div>
  );
}
