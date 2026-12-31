/** A content-free snapshot of a failed audio attempt, including partial transfer evidence. */
export type SpeechFailureDiagnostics = {
  phase: "connection" | "http" | "download" | "incomplete" | "format" | "aborted" | "decode" | "playback";
  correlationId?: string;
  httpStatus?: number;
  apiErrorCode?: string | null;
  requestMs?: number;
  headersMs?: number;
  firstByteMs?: number;
  downloadMs?: number;
  bytesReceived?: number;
  expectedBytes?: number;
  mime?: string | null;
  format?: string;
  providerReadyMs?: number;
  generationMs?: number;
  serverReadyMs?: number;
  providerHttpStatus?: number | null;
  providerPhase?: string | null;
  providerBytesReceived?: number;
  providerFirstByteMs?: number;
  providerElapsedMs?: number;
  mediaErrorCode?: number;
};

export function speechFailureDiagnostics(error: unknown): SpeechFailureDiagnostics | undefined {
  if (error && typeof error === "object" && "speechDiagnostics" in error) {
    return error.speechDiagnostics as SpeechFailureDiagnostics;
  }
}
