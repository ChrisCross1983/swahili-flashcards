"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioRecorderController,
  type AudioRecorderSnapshot,
  type AudioRecorderDependencies,
} from "@/lib/translator/audioRecorder";
import { shouldReuseClassicCaptureStream } from "@/lib/translator/capturePolicy";

const INITIAL_SNAPSHOT: AudioRecorderSnapshot = {
  status: "idle",
  error: null,
  audioBlob: null,
  mimeType: null,
};

export function useAudioRecorder(
  onDiscardCleanupError?: AudioRecorderDependencies["onDiscardCleanupError"],
) {
  const [snapshot, setSnapshot] = useState(INITIAL_SNAPSHOT);
  const controllerRef = useRef<AudioRecorderController | null>(null);
  const mountedRef = useRef(true);

  const getController = useCallback(() => {
    if (controllerRef.current) return controllerRef.current;

    const mediaDevices =
      typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    const MediaRecorderApi =
      typeof window !== "undefined" ? window.MediaRecorder : undefined;

    controllerRef.current = new AudioRecorderController({
      getUserMedia: mediaDevices?.getUserMedia
        ? () => mediaDevices.getUserMedia({ audio: true })
        : undefined,
      createRecorder: MediaRecorderApi
        ? (stream, mimeType) =>
            new MediaRecorderApi(
              stream,
              mimeType ? { mimeType } : undefined,
            )
        : undefined,
      isTypeSupported: MediaRecorderApi?.isTypeSupported
        ? (mimeType) => MediaRecorderApi.isTypeSupported(mimeType)
        : undefined,
      shouldReuseStream: () =>
        typeof navigator === "undefined" ||
        shouldReuseClassicCaptureStream(navigator.userAgent),
      onDiscardCleanupError,
      onChange: (nextSnapshot) => {
        if (mountedRef.current) setSnapshot(nextSnapshot);
      },
    });

    return controllerRef.current;
  }, [onDiscardCleanupError]);

  const startRecording = useCallback(
    () => getController().startRecording(),
    [getController],
  );

  const acquireMicrophone = useCallback(
    () => getController().acquireMicrophone(),
    [getController],
  );

  const prepareRecording = useCallback(
    (acquiredStream?: MediaStream) => getController().prepareRecording(acquiredStream),
    [getController],
  );

  const startPreparedRecording = useCallback(
    () => getController().startPreparedRecording(),
    [getController],
  );

  const stopRecording = useCallback(
    () => getController().stopRecording(),
    [getController],
  );

  const discardRecording = useCallback(
    () => controllerRef.current?.discardRecording(),
    [],
  );

  const getMediaStream = useCallback(
    () => controllerRef.current?.getMediaStream() ?? null,
    [],
  );

  const suspendMicrophone = useCallback(
    () => controllerRef.current?.suspendMicrophone() ?? false,
    [],
  );

  const releaseMicrophone = useCallback(
    () => controllerRef.current?.releaseMicrophone() ?? true,
    [],
  );

  const poisonCurrentStream = useCallback(
    () => controllerRef.current?.poisonCurrentStream() ?? false,
    [],
  );

  const abortPendingAcquisition = useCallback(
    () => controllerRef.current?.abortPendingAcquisition() ?? false,
    [],
  );

  const getCaptureDiagnostics = useCallback(
    () => controllerRef.current?.getCaptureDiagnostics() ?? null,
    [],
  );

  const getRecorderSnapshot = useCallback(
    () => controllerRef.current?.getSnapshot() ?? INITIAL_SNAPSHOT,
    [],
  );

  const getMicrophoneAcquisitionState = useCallback(
    () => controllerRef.current?.getMicrophoneAcquisitionState() ?? "idle",
    [],
  );

  const hasPendingAcquisition = useCallback(
    () => controllerRef.current?.hasPendingAcquisition() ?? false,
    [],
  );

  const clearError = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.clearError();
      return;
    }
    setSnapshot((current) => ({ ...current, status: "idle", error: null }));
  }, []);

  const disposeRecorder = useCallback(() => {
    controllerRef.current?.dispose();
    controllerRef.current = null;
    if (mountedRef.current) setSnapshot(INITIAL_SNAPSHOT);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, []);

  return {
    status: snapshot.status,
    startRecording,
    acquireMicrophone,
    prepareRecording,
    startPreparedRecording,
    stopRecording,
    discardRecording,
    getMediaStream,
    suspendMicrophone,
    releaseMicrophone,
    poisonCurrentStream,
    abortPendingAcquisition,
    getCaptureDiagnostics,
    getRecorderSnapshot,
    getMicrophoneAcquisitionState,
    hasPendingAcquisition,
    error: snapshot.error,
    audioBlob: snapshot.audioBlob,
    mimeType: snapshot.mimeType,
    clearError,
    disposeRecorder,
  };
}
