"use client";

import { t } from "@/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { recorderMimeType, recordingFileName } from "./upload-model";

/*
 * Records a voice note in the browser (MediaRecorder) and hands back a File ready to upload. Speech
 * only: audio from the default microphone, in the best type the browser records. The microphone is
 * released as soon as recording stops, and when the component goes away.
 */

export interface VoiceRecorder {
  /** The browser can record at all (it can't without a secure page or a microphone API). */
  supported: boolean;
  recording: boolean;
  elapsedMs: number;
  error: string | null;
  start: () => Promise<void>;
  /** Stops and resolves with the recording; null when nothing was recorded. */
  stop: () => Promise<File | null>;
  /** Stops and throws the recording away. */
  discard: () => void;
}

function micMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return t(
      "The microphone is blocked. Allow it in the browser, or choose an audio file instead.",
    );
  }
  if (name === "NotFoundError") return t("No microphone was found. Choose an audio file instead.");
  return t("The microphone couldn't start. Choose an audio file instead.");
}

export function useVoiceRecorder(): VoiceRecorder {
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const supported =
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function";

  const release = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
    setRecording(false);
  }, []);

  useEffect(
    () => () => {
      if (recorder.current?.state === "recording") recorder.current.stop();
      release();
    },
    [release],
  );

  const start = useCallback(async () => {
    setError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      const type = recorderMimeType((candidate) => MediaRecorder.isTypeSupported(candidate));
      const next = new MediaRecorder(media, type ? { mimeType: type } : undefined);
      chunks.current = [];
      next.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      next.start(1000);
      recorder.current = next;
      const startedAt = Date.now();
      setElapsedMs(0);
      timer.current = setInterval(() => setElapsedMs(Date.now() - startedAt), 250);
      setRecording(true);
    } catch (failure) {
      release();
      setError(micMessage(failure));
    }
  }, [release]);

  const stop = useCallback(
    () =>
      new Promise<File | null>((resolve) => {
        const active = recorder.current;
        if (!active) return resolve(null);
        active.onstop = () => {
          const type = active.mimeType || "audio/mp4";
          const parts = chunks.current;
          chunks.current = [];
          release();
          resolve(
            parts.length === 0
              ? null
              : new File(parts, recordingFileName(type, new Date()), { type }),
          );
        };
        active.stop();
      }),
    [release],
  );

  const discard = useCallback(() => {
    const active = recorder.current;
    if (active) {
      active.onstop = null;
      if (active.state === "recording") active.stop();
    }
    chunks.current = [];
    release();
  }, [release]);

  return { supported, recording, elapsedMs, error, start, stop, discard };
}
