/**
 * VideoContentPlugin — ContentPlugin implementation for video embedding.
 *
 * Uses HTMLVideoElement and context.drawImage() to render video frames
 * directly to the canvas. Supports play/pause/seek via pointer events.
 */
import type { ExcalidrawContentFrameElement } from "@excaliread/element/types";
import type { ContentPlugin, ContentFramePointerEvent } from "@excaliread/excalidraw/pluginRegistry";
import type { StaticCanvasAppState } from "@excaliread/excalidraw/types";
import type { StaticCanvasRenderConfig } from "@excaliread/excalidraw/scene/types";

/** Video-specific contentState schema */
export interface VideoContentState {
  url: string;
  /** Current playback time in seconds */
  currentTime?: number;
  /** Whether the video is currently playing */
  isPlaying?: boolean;
  /** Video volume (0-1) */
  volume?: number;
  /** Whether the video is muted */
  muted?: boolean;
  /** Poster image URL for preview */
  posterUrl?: string;
}

/** Control bar configuration */
const CONTROL_BAR_HEIGHT = 36;
const CONTROL_BAR_BG = "rgba(0, 0, 0, 0.7)";
const CONTROL_BAR_FG = "#ffffff";

/** Map of element ID to managed video element */
const videoMap = new Map<
  string,
  { video: HTMLVideoElement; animFrameId: number | null }
>();

/** Request a canvas re-render (would be connected to the scene refresh mechanism) */
let requestRender: (() => void) | null = null;

export function setVideoRenderCallback(callback: () => void): void {
  requestRender = callback;
}

export const VideoContentPlugin: ContentPlugin = {
  type: "video",

  render(
    element: ExcalidrawContentFrameElement,
    context: CanvasRenderingContext2D,
    appState: StaticCanvasAppState,
    _renderConfig: StaticCanvasRenderConfig,
  ): void {
    const state = element.contentState as unknown as VideoContentState;
    const entry = videoMap.get(element.id);

    if (entry && entry.video.readyState >= 2) {
      // Video has enough data to render a frame
      const video = entry.video;
      const videoAspect = video.videoWidth / video.videoHeight;
      const frameAspect = element.width / (element.height - CONTROL_BAR_HEIGHT);

      let drawWidth = element.width;
      let drawHeight = element.height - CONTROL_BAR_HEIGHT;
      let drawX = 0;
      let drawY = 0;

      // Letterbox/pillarbox to maintain aspect ratio
      if (videoAspect > frameAspect) {
        drawHeight = drawWidth / videoAspect;
        drawY = (element.height - CONTROL_BAR_HEIGHT - drawHeight) / 2;
      } else {
        drawWidth = drawHeight * videoAspect;
        drawX = (element.width - drawWidth) / 2;
      }

      // Black background
      context.fillStyle = "#000000";
      context.fillRect(0, 0, element.width, element.height - CONTROL_BAR_HEIGHT);

      // Video frame
      context.drawImage(video, drawX, drawY, drawWidth, drawHeight);
    } else {
      // No video data yet — show placeholder
      context.fillStyle = "#000000";
      context.fillRect(0, 0, element.width, element.height - CONTROL_BAR_HEIGHT);

      const fontSize = Math.min(14, element.width / 15);
      context.fillStyle = "#666666";
      context.font = `${fontSize}px sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(
        state.url ? "Loading video..." : "No video source",
        element.width / 2,
        (element.height - CONTROL_BAR_HEIGHT) / 2,
      );
    }

    // Draw control bar
    drawControlBar(element, context, entry?.video ?? null, state);
  },

  onZoomChange(
    _element: ExcalidrawContentFrameElement,
    _zoom: number,
  ): void {
    // Video rendering doesn't need zoom-based quality adjustment
  },

  async onMount(element: ExcalidrawContentFrameElement): Promise<void> {
    const state = element.contentState as unknown as VideoContentState;
    if (!state.url || videoMap.has(element.id)) {
      return;
    }

    const video = document.createElement("video");
    video.src = state.url;
    video.crossOrigin = "anonymous";
    video.preload = "metadata";
    video.muted = state.muted ?? true;
    video.volume = state.volume ?? 1;
    video.playsInline = true;

    if (state.currentTime) {
      video.currentTime = state.currentTime;
    }

    videoMap.set(element.id, { video, animFrameId: null });

    // Load metadata
    await new Promise<void>((resolve) => {
      video.addEventListener("loadedmetadata", () => resolve(), { once: true });
      video.addEventListener("error", () => resolve(), { once: true });
      video.load();
    });
  },

  onUnmount(element: ExcalidrawContentFrameElement): void {
    const entry = videoMap.get(element.id);
    if (entry) {
      if (entry.animFrameId !== null) {
        cancelAnimationFrame(entry.animFrameId);
      }
      entry.video.pause();
      entry.video.src = "";
      entry.video.load();
      videoMap.delete(element.id);
    }
  },

  onActivate(element: ExcalidrawContentFrameElement): void {
    // Content mode: show interactive controls
  },

  onDeactivate(element: ExcalidrawContentFrameElement): void {
    // Canvas mode: pause video if playing
    const entry = videoMap.get(element.id);
    if (entry && !entry.video.paused) {
      stopPlaybackLoop(element.id);
      entry.video.pause();
    }
  },

  onPointerDown(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean {
    const entry = videoMap.get(element.id);
    if (!entry) {
      return false;
    }

    const controlBarY = element.height - CONTROL_BAR_HEIGHT;

    // Click in control bar area
    if (event.localY >= controlBarY) {
      const progressBarX = 50;
      const progressBarWidth = element.width - 100;

      if (
        event.localX >= progressBarX &&
        event.localX <= progressBarX + progressBarWidth
      ) {
        // Seek: calculate time from click position
        const fraction =
          (event.localX - progressBarX) / progressBarWidth;
        entry.video.currentTime = fraction * entry.video.duration;
        return true;
      }

      // Play/pause button area (left side of control bar)
      if (event.localX < progressBarX) {
        if (entry.video.paused) {
          entry.video.play();
          startPlaybackLoop(element.id);
        } else {
          entry.video.pause();
          stopPlaybackLoop(element.id);
        }
        return true;
      }

      return true;
    }

    // Click on video area: toggle play/pause
    if (entry.video.paused) {
      entry.video.play();
      startPlaybackLoop(element.id);
    } else {
      entry.video.pause();
      stopPlaybackLoop(element.id);
    }
    return true;
  },

  onPointerMove(
    _element: ExcalidrawContentFrameElement,
    _event: ContentFramePointerEvent,
  ): boolean {
    return false;
  },

  onPointerUp(
    _element: ExcalidrawContentFrameElement,
    _event: ContentFramePointerEvent,
  ): boolean {
    return false;
  },

  validateContentState(state: Record<string, unknown>): boolean {
    return typeof state.url === "string" && state.url.length > 0;
  },
};

// --- Playback loop ---

function startPlaybackLoop(elementId: string): void {
  const entry = videoMap.get(elementId);
  if (!entry || entry.animFrameId !== null) {
    return;
  }

  const loop = () => {
    const e = videoMap.get(elementId);
    if (!e || e.video.paused || e.video.ended) {
      if (e) {
        e.animFrameId = null;
      }
      return;
    }

    // Request a scene re-render to update the video frame
    requestRender?.();

    e.animFrameId = requestAnimationFrame(loop);
  };

  entry.animFrameId = requestAnimationFrame(loop);
}

function stopPlaybackLoop(elementId: string): void {
  const entry = videoMap.get(elementId);
  if (entry && entry.animFrameId !== null) {
    cancelAnimationFrame(entry.animFrameId);
    entry.animFrameId = null;
  }
}

// --- Helper functions ---

function drawControlBar(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  state: VideoContentState,
): void {
  const barY = element.height - CONTROL_BAR_HEIGHT;

  // Background
  context.fillStyle = CONTROL_BAR_BG;
  context.fillRect(0, barY, element.width, CONTROL_BAR_HEIGHT);

  const isPlaying = video ? !video.paused : false;
  const currentTime = video?.currentTime ?? state.currentTime ?? 0;
  const duration = video?.duration || 0;

  // Play/Pause button (simple triangle or double bar)
  const btnCenterX = 25;
  const btnCenterY = barY + CONTROL_BAR_HEIGHT / 2;
  context.fillStyle = CONTROL_BAR_FG;

  if (isPlaying) {
    // Pause icon (two bars)
    context.fillRect(btnCenterX - 5, btnCenterY - 7, 4, 14);
    context.fillRect(btnCenterX + 1, btnCenterY - 7, 4, 14);
  } else {
    // Play icon (triangle)
    context.beginPath();
    context.moveTo(btnCenterX - 5, btnCenterY - 8);
    context.lineTo(btnCenterX + 7, btnCenterY);
    context.lineTo(btnCenterX - 5, btnCenterY + 8);
    context.closePath();
    context.fill();
  }

  // Progress bar
  const progressBarX = 50;
  const progressBarWidth = element.width - 100;
  const progressBarY = barY + CONTROL_BAR_HEIGHT / 2 - 2;
  const progressBarHeight = 4;

  // Track
  context.fillStyle = "rgba(255, 255, 255, 0.3)";
  context.fillRect(progressBarX, progressBarY, progressBarWidth, progressBarHeight);

  // Progress
  if (duration > 0) {
    const progress = currentTime / duration;
    context.fillStyle = "#4a90d9";
    context.fillRect(
      progressBarX,
      progressBarY,
      progressBarWidth * progress,
      progressBarHeight,
    );

    // Playhead dot
    context.beginPath();
    context.arc(
      progressBarX + progressBarWidth * progress,
      progressBarY + progressBarHeight / 2,
      6,
      0,
      Math.PI * 2,
    );
    context.fillStyle = CONTROL_BAR_FG;
    context.fill();
  }

  // Time label
  const timeStr = `${formatTime(currentTime)} / ${formatTime(duration)}`;
  const fontSize = Math.min(11, CONTROL_BAR_HEIGHT * 0.3);
  context.fillStyle = CONTROL_BAR_FG;
  context.font = `${fontSize}px monospace`;
  context.textAlign = "right";
  context.textBaseline = "middle";
  context.fillText(
    timeStr,
    element.width - 8,
    barY + CONTROL_BAR_HEIGHT / 2,
  );
}

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}
