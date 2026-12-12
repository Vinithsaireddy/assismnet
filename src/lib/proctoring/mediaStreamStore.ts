/**
 * Singleton browser media manager preserving active webcam and screen-share MediaStreams
 * across client-side Next.js route transitions (/candidate/start -> /candidate/assessment/[id]),
 * and cleanly stopping all tracks once the assessment is submitted or locked.
 */

interface ProctoringMediaState {
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
}

const state: ProctoringMediaState = {
  cameraStream: null,
  screenStream: null,
};

function isStreamLive(stream: MediaStream | null): boolean {
  if (!stream) return false;
  const tracks = stream.getVideoTracks();
  return tracks.length > 0 && tracks.some((t) => t.readyState === "live");
}

export function getActiveCameraStream(): MediaStream | null {
  return isStreamLive(state.cameraStream) ? state.cameraStream : null;
}

export function getActiveScreenStream(): MediaStream | null {
  return isStreamLive(state.screenStream) ? state.screenStream : null;
}

export function hasActiveMediaPermissions(): {
  cameraActive: boolean;
  screenActive: boolean;
} {
  return {
    cameraActive: isStreamLive(state.cameraStream),
    screenActive: isStreamLive(state.screenStream),
  };
}

export async function requestCameraStream(): Promise<MediaStream> {
  if (isStreamLive(state.cameraStream)) {
    return state.cameraStream!;
  }

  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    throw new Error(
      "Camera API (getUserMedia) is not supported in this browser or context."
    );
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 320 },
      height: { ideal: 240 },
      facingMode: "user",
    },
    audio: false,
  });

  const tracks = stream.getVideoTracks();
  if (tracks.length === 0 || tracks[0].readyState !== "live") {
    throw new Error("Unable to acquire a live camera video track.");
  }

  state.cameraStream = stream;
  return stream;
}

export async function requestScreenShareStream(): Promise<MediaStream> {
  if (isStreamLive(state.screenStream)) {
    return state.screenStream!;
  }

  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getDisplayMedia !== "function"
  ) {
    throw new Error(
      "Screen sharing (getDisplayMedia) is not supported in this browser."
    );
  }

  const displayMediaOptions = {
    video: {
      displaySurface: "monitor",
    },
    audio: false,
    monitorTypeSurfaces: "include",
    selfBrowserSurface: "exclude",
    surfaceSwitching: "exclude",
  } as DisplayMediaStreamOptions;

  const stream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);

  const tracks = stream.getVideoTracks();
  if (tracks.length === 0 || tracks[0].readyState !== "live") {
    throw new Error("Unable to acquire a live screen-share track.");
  }

  const settings = tracks[0].getSettings?.() as
    | (MediaTrackSettings & { displaySurface?: string })
    | undefined;
  if (settings?.displaySurface && settings.displaySurface !== "monitor") {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error(
      "Entire Screen sharing is required. Please try again and select 'Entire Screen' (sharing a single tab or window is not allowed)."
    );
  }

  state.screenStream = stream;
  return stream;
}

export function stopAllProctoringStreams(): void {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((t) => t.stop());
    state.cameraStream = null;
  }
  if (state.screenStream) {
    state.screenStream.getTracks().forEach((t) => t.stop());
    state.screenStream = null;
  }
}
