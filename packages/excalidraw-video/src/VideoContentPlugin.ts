/**
 * VideoContentPlugin — ContentPlugin implementation for video embedding.
 *
 * Supports three video source types:
 * - **Direct URLs** (MP4, WebM, OGG): Rendered via HTMLVideoElement + canvas drawImage()
 * - **YouTube URLs**: Rendered via iframe overlay (similar to WebpageContentPlugin)
 * - **Bilibili URLs**: Rendered via iframe overlay with Bilibili embedded player
 *
 * YouTube/Bilibili videos display their title above the player. Direct URLs do not show a title.
 */
import type { ExcalidrawContentFrameElement } from "@excaliread/element/types";
import type {
  ContentPlugin,
  ContentFramePointerEvent,
} from "@excaliread/excalidraw/pluginRegistry";
import type { AppState, StaticCanvasAppState } from "@excaliread/excalidraw/types";
import type { StaticCanvasRenderConfig } from "@excaliread/excalidraw/scene/types";
import { sceneCoordsToViewportCoords } from "@excaliread/common";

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
  /** Video title (only set for YouTube/Bilibili videos) */
  title?: string;
  /** Whether this is a YouTube video */
  isYouTube?: boolean;
  /** YouTube video ID (extracted from URL) */
  youtubeVideoId?: string;
  /** Whether this is a Bilibili video */
  isBilibili?: boolean;
  /** Bilibili video BV ID (extracted from URL) */
  bilibiliBvid?: string;
  /** Bilibili video page number (for multi-part videos, defaults to 1) */
  bilibiliPage?: number;
}

// --- YouTube URL detection & helpers ---

const YOUTUBE_REGEX =
  /(?:youtube\.com\/(?:watch\?(?:[^&]*&)*v=|embed\/|v\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;

export function isYouTubeUrl(url: string): boolean {
  return YOUTUBE_REGEX.test(url);
}

export function extractYouTubeVideoId(url: string): string | null {
  const match = url.match(YOUTUBE_REGEX);
  return match ? match[1] : null;
}

function getYouTubeEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/embed/${videoId}?enablejsapi=1&autoplay=0&rel=0`;
}

function getYouTubeThumbnailUrl(videoId: string): string {
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

// --- Bilibili URL detection & helpers ---

const BILIBILI_REGEX =
  /bilibili\.com\/video\/(BV[a-zA-Z0-9]{10})/;

const BILIBILI_SHORT_REGEX =
  /b23\.tv\/([a-zA-Z0-9]+)/;

export function isBilibiliUrl(url: string): boolean {
  return BILIBILI_REGEX.test(url) || BILIBILI_SHORT_REGEX.test(url);
}

export function extractBilibiliBvid(url: string): string | null {
  const match = url.match(BILIBILI_REGEX);
  if (match) {
    return match[1];
  }
  // b23.tv short links redirect to full URL; we can't resolve here,
  // but if the user pastes a full URL after redirect it will match above.
  return null;
}

/**
 * Extract the page number (?p=N) from a Bilibili URL. Defaults to 1.
 */
export function extractBilibiliPage(url: string): number {
  const match = url.match(/[?&]p=(\d+)/);
  return match ? parseInt(match[1], 10) : 1;
}

function getBilibiliEmbedUrl(bvid: string, page: number = 1, autoplay: boolean = false): string {
  return `https://player.bilibili.com/player.html?bvid=${bvid}&page=${page}&high_quality=1&danmaku=0&autoplay=${autoplay ? 1 : 0}`;
}

/**
 * Send a play/pause command to the Bilibili embedded player.
 *
 * Bilibili's player.html exposes `window.player` with `.play()` / `.pause()`.
 * Because the iframe has `sandbox="allow-scripts allow-same-origin"`, we can
 * reach into `contentWindow.player` directly. If the cross-origin policy blocks
 * us (e.g. different protocol), we fall back silently.
 */
function sendBilibiliCommand(
  iframe: HTMLIFrameElement,
  command: "play" | "pause",
): void {
  try {
    const win = iframe.contentWindow as any;
    if (win?.player && typeof win.player[command] === "function") {
      win.player[command]();
    }
  } catch {
    // Cross-origin restriction — ignored
  }
}

/** Control bar configuration */
const CONTROL_BAR_HEIGHT = 36;
const CONTROL_BAR_BG = "rgba(0, 0, 0, 0.7)";
const CONTROL_BAR_FG = "#ffffff";

/** Title bar height for YouTube/Bilibili videos */
const TITLE_BAR_HEIGHT = 32;

/** Map of element ID to managed video element (for direct URLs) */
const videoMap = new Map<
  string,
  { video: HTMLVideoElement; animFrameId: number | null }
>();

/** Map of element ID to managed iframe element (for YouTube) */
const youtubeIframeMap = new Map<string, HTMLIFrameElement>();

/** Map of element ID to managed iframe element (for Bilibili) */
const bilibiliIframeMap = new Map<string, HTMLIFrameElement>();

/** Map of element ID to thumbnail Image (for YouTube/Bilibili canvas preview) */
const thumbnailMap = new Map<string, HTMLImageElement>();

/** Track which element is currently active (in Content mode) */
let activeIframeElementId: string | null = null;

/** Track whether a direct video was playing when deactivated, so we can resume on re-activate */
const wasPlayingBeforeDeactivate = new Set<string>();

/**
 * Position and size an iframe (YouTube or Bilibili) to overlay the canvas element.
 * Uses sceneCoordsToViewportCoords to convert from scene space to screen space.
 */
function syncIframePosition(
  element: ExcalidrawContentFrameElement,
  appState: Pick<AppState, "zoom" | "offsetLeft" | "offsetTop" | "scrollX" | "scrollY">,
  state: VideoContentState,
): void {
  const iframe =
    youtubeIframeMap.get(element.id) || bilibiliIframeMap.get(element.id);
  if (!iframe) {
    return;
  }

  const { x, y } = sceneCoordsToViewportCoords(
    { sceneX: element.x, sceneY: element.y },
    appState,
  );

  const scale = appState.zoom.value;
  const titleOffset = state.title ? TITLE_BAR_HEIGHT * scale : 0;

  iframe.style.left = `${x}px`;
  iframe.style.top = `${y + titleOffset}px`;
  iframe.style.width = `${element.width * scale}px`;
  iframe.style.height = `${(element.height * scale) - titleOffset}px`;
}

/**
 * Request a canvas re-render for a specific element.
 * The callback receives the element ID so the caller can invalidate
 * the correct element's canvas cache before triggering a scene update.
 */
let requestRender: ((elementId?: string) => void) | null = null;

export function setVideoRenderCallback(callback: (elementId?: string) => void): void {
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

    if (state.isYouTube && state.youtubeVideoId) {
      // Self-mount: if thumbnail/iframe not loaded yet, trigger mount
      if (!thumbnailMap.has(element.id) && !youtubeIframeMap.has(element.id)) {
        console.log("[VideoPlugin] render: YouTube not mounted, triggering mount for", element.id);
        mountYouTubeVideo(element, state).then(() => requestRender?.(element.id));
      }
      // Sync iframe position on every render (handles scroll/zoom changes)
      if (activeIframeElementId === element.id) {
        syncIframePosition(element, appState, state);
      }
      renderYouTubeVideo(element, context, state, appState);
    } else if (state.isBilibili && state.bilibiliBvid) {
      // Self-mount: if thumbnail/iframe not loaded yet, trigger mount
      if (!thumbnailMap.has(element.id) && !bilibiliIframeMap.has(element.id)) {
        console.log("[VideoPlugin] render: Bilibili not mounted, triggering mount for", element.id);
        mountBilibiliVideo(element, state).then(() => requestRender?.(element.id));
      }
      // Sync iframe position on every render (handles scroll/zoom changes)
      if (activeIframeElementId === element.id) {
        syncIframePosition(element, appState, state);
      }
      renderBilibiliVideo(element, context, state, appState);
    } else {
      // Self-mount: if video element not in videoMap, trigger mount
      if (!videoMap.has(element.id) && state.url) {
        console.log("[VideoPlugin] render: direct video not mounted, triggering mount for", element.id);
        mountDirectVideo(element, state).then(() => requestRender?.(element.id));
      }
      const entry = videoMap.get(element.id);
      console.log("[VideoPlugin] render — elementId:", element.id,
        "hasEntry:", !!entry,
        "readyState:", entry?.video.readyState,
        "src:", entry?.video.src?.substring(0, 80),
        "networkState:", entry?.video.networkState,
        "error:", entry?.video.error?.message);
      renderDirectVideo(element, context, state);
    }
  },

  onZoomChange(_element: ExcalidrawContentFrameElement, _zoom: number): void {
    // Video rendering doesn't need zoom-based quality adjustment
  },

  async onMount(element: ExcalidrawContentFrameElement): Promise<void> {
    const state = element.contentState as unknown as VideoContentState;
    console.log("[VideoPlugin] onMount called — elementId:", element.id,
      "url:", state.url, "isYouTube:", state.isYouTube);
    if (!state.url) {
      console.warn("[VideoPlugin] onMount: no URL, skipping");
      return;
    }

    if (state.isYouTube && state.youtubeVideoId) {
      await mountYouTubeVideo(element, state);
    } else if (state.isBilibili && state.bilibiliBvid) {
      await mountBilibiliVideo(element, state);
    } else {
      await mountDirectVideo(element, state);
    }
  },

  onUnmount(element: ExcalidrawContentFrameElement): void {
    const state = element.contentState as unknown as VideoContentState;

    if (state.isYouTube) {
      // Unmount YouTube iframe
      const iframe = youtubeIframeMap.get(element.id);
      if (iframe) {
        iframe.remove();
        youtubeIframeMap.delete(element.id);
      }
      thumbnailMap.delete(element.id);
      if (activeIframeElementId === element.id) {
        activeIframeElementId = null;
      }
    } else if (state.isBilibili) {
      // Unmount Bilibili iframe
      const iframe = bilibiliIframeMap.get(element.id);
      if (iframe) {
        iframe.remove();
        bilibiliIframeMap.delete(element.id);
      }
      thumbnailMap.delete(element.id);
      if (activeIframeElementId === element.id) {
        activeIframeElementId = null;
      }
    } else {
      // Unmount direct video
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
      wasPlayingBeforeDeactivate.delete(element.id);
    }
  },

  onActivate(element: ExcalidrawContentFrameElement, appState?: AppState): void {
    const state = element.contentState as unknown as VideoContentState;
    if (state.isYouTube) {
      // Content mode: position and show iframe overlay
      const iframe = youtubeIframeMap.get(element.id);
      if (iframe && appState) {
        syncIframePosition(element, appState, state);
        iframe.style.display = "block";
        iframe.style.pointerEvents = "auto";
        iframe.style.zIndex = "1000";
        activeIframeElementId = element.id;
      }
    } else if (state.isBilibili) {
      // Content mode: show Bilibili iframe and resume playback
      const iframe = bilibiliIframeMap.get(element.id);
      if (iframe && appState) {
        syncIframePosition(element, appState, state);
        iframe.style.display = "block";
        iframe.style.pointerEvents = "auto";
        iframe.style.zIndex = "1000";
        activeIframeElementId = element.id;
        // Resume playback via the player API inside the iframe
        sendBilibiliCommand(iframe, "play");
      }
    } else {
      // Content mode: resume direct video if it was playing before deactivation
      const entry = videoMap.get(element.id);
      if (entry && wasPlayingBeforeDeactivate.has(element.id)) {
        wasPlayingBeforeDeactivate.delete(element.id);
        entry.video.play();
        startPlaybackLoop(element.id);
      }
    }
  },

  onDeactivate(element: ExcalidrawContentFrameElement): void {
    const state = element.contentState as unknown as VideoContentState;
    if (state.isYouTube) {
      // Canvas mode: hide iframe
      const iframe = youtubeIframeMap.get(element.id);
      if (iframe) {
        iframe.style.pointerEvents = "none";
        iframe.style.display = "none";
      }
      activeIframeElementId = null;
    } else if (state.isBilibili) {
      // Canvas mode: pause Bilibili playback, then hide
      const iframe = bilibiliIframeMap.get(element.id);
      if (iframe) {
        sendBilibiliCommand(iframe, "pause");
        iframe.style.pointerEvents = "none";
        iframe.style.display = "none";
      }
      activeIframeElementId = null;
    } else {
      // Canvas mode: pause direct video if playing, remember it was playing
      const entry = videoMap.get(element.id);
      if (entry && !entry.video.paused) {
        wasPlayingBeforeDeactivate.add(element.id);
        stopPlaybackLoop(element.id);
        entry.video.pause();
      } else {
        wasPlayingBeforeDeactivate.delete(element.id);
      }
    }
  },

  onPointerDown(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean {
    const state = element.contentState as unknown as VideoContentState;

    console.log("[VideoPlugin] onPointerDown — localX:", event.localX,
      "localY:", event.localY, "elementSize:", element.width, "x", element.height,
      "isYouTube:", state.isYouTube);

    // YouTube/Bilibili videos are handled entirely by the iframe in Content mode
    if (state.isYouTube || state.isBilibili) {
      return true; // consume event so we don't exit content mode
    }

    // Direct video: handle play/pause/seek
    const entry = videoMap.get(element.id);
    console.log("[VideoPlugin] onPointerDown — hasEntry:", !!entry,
      "readyState:", entry?.video.readyState);
    if (!entry) {
      return true; // consume event anyway to stay in content mode
    }

    const controlBarY = element.height - CONTROL_BAR_HEIGHT;
    console.log("[VideoPlugin] onPointerDown — controlBarY:", controlBarY,
      "localY >= controlBarY:", event.localY >= controlBarY);

    // Click in control bar area
    if (event.localY >= controlBarY) {
      const progressBarX = 50;
      const progressBarWidth = element.width - 100;

      if (
        event.localX >= progressBarX &&
        event.localX <= progressBarX + progressBarWidth
      ) {
        // Seek: calculate time from click position
        const fraction = (event.localX - progressBarX) / progressBarWidth;
        console.log("[VideoPlugin] SEEK — fraction:", fraction,
          "duration:", entry.video.duration,
          "newTime:", fraction * entry.video.duration);
        entry.video.currentTime = fraction * entry.video.duration;
        requestRender?.(element.id);
        return true;
      }

      // Play/pause button area (left side of control bar)
      if (event.localX < progressBarX) {
        console.log("[VideoPlugin] PLAY/PAUSE button — paused:", entry.video.paused);
        if (entry.video.paused) {
          // Unmute on user-initiated play (satisfies browser autoplay policy)
          entry.video.muted = false;
          entry.video.play();
          startPlaybackLoop(element.id);
        } else {
          entry.video.pause();
          stopPlaybackLoop(element.id);
        }
        requestRender?.(element.id);
        return true;
      }

      return true;
    }

    // Click on video area: toggle play/pause
    console.log("[VideoPlugin] TOGGLE play/pause on video area — paused:", entry.video.paused);
    if (entry.video.paused) {
      // Unmute on user-initiated play (satisfies browser autoplay policy)
      entry.video.muted = false;
      entry.video.play();
      startPlaybackLoop(element.id);
    } else {
      entry.video.pause();
      stopPlaybackLoop(element.id);
    }
    requestRender?.(element.id);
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

// --- YouTube rendering ---

function renderYouTubeVideo(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  state: VideoContentState,
  appState: StaticCanvasAppState,
): void {
  const isDark = appState.theme === "dark";

  // Draw title bar (YouTube videos show their title)
  if (state.title) {
    drawYouTubeTitleBar(element, context, state.title, isDark);
  }

  const contentY = state.title ? TITLE_BAR_HEIGHT : 0;
  const contentHeight = element.height - contentY;

  // Black background
  context.fillStyle = "#000000";
  context.fillRect(0, contentY, element.width, contentHeight);

  // Try to draw YouTube thumbnail
  const thumbnail = thumbnailMap.get(element.id);
  if (thumbnail && thumbnail.complete && thumbnail.naturalWidth > 0) {
    const imgAspect = thumbnail.naturalWidth / thumbnail.naturalHeight;
    const frameAspect = element.width / contentHeight;

    let drawWidth = element.width;
    let drawHeight = contentHeight;
    let drawX = 0;
    let drawY = contentY;

    if (imgAspect > frameAspect) {
      drawHeight = drawWidth / imgAspect;
      drawY = contentY + (contentHeight - drawHeight) / 2;
    } else {
      drawWidth = drawHeight * imgAspect;
      drawX = (element.width - drawWidth) / 2;
    }

    context.drawImage(thumbnail, drawX, drawY, drawWidth, drawHeight);

    // Semi-transparent overlay
    context.fillStyle = "rgba(0, 0, 0, 0.3)";
    context.fillRect(0, contentY, element.width, contentHeight);
  }

  // Draw play button overlay (YouTube style big play button)
  const centerX = element.width / 2;
  const centerY = contentY + contentHeight / 2;
  const btnSize = Math.min(60, element.width / 6, contentHeight / 4);

  // Red rounded rect background
  const btnW = btnSize * 1.4;
  const btnH = btnSize;
  const btnRadius = btnSize * 0.15;
  context.fillStyle = "#ff0000";
  context.beginPath();
  context.moveTo(centerX - btnW / 2 + btnRadius, centerY - btnH / 2);
  context.lineTo(centerX + btnW / 2 - btnRadius, centerY - btnH / 2);
  context.quadraticCurveTo(
    centerX + btnW / 2,
    centerY - btnH / 2,
    centerX + btnW / 2,
    centerY - btnH / 2 + btnRadius,
  );
  context.lineTo(centerX + btnW / 2, centerY + btnH / 2 - btnRadius);
  context.quadraticCurveTo(
    centerX + btnW / 2,
    centerY + btnH / 2,
    centerX + btnW / 2 - btnRadius,
    centerY + btnH / 2,
  );
  context.lineTo(centerX - btnW / 2 + btnRadius, centerY + btnH / 2);
  context.quadraticCurveTo(
    centerX - btnW / 2,
    centerY + btnH / 2,
    centerX - btnW / 2,
    centerY + btnH / 2 - btnRadius,
  );
  context.lineTo(centerX - btnW / 2, centerY - btnH / 2 + btnRadius);
  context.quadraticCurveTo(
    centerX - btnW / 2,
    centerY - btnH / 2,
    centerX - btnW / 2 + btnRadius,
    centerY - btnH / 2,
  );
  context.closePath();
  context.fill();

  // White play triangle
  const triSize = btnSize * 0.35;
  context.fillStyle = "#ffffff";
  context.beginPath();
  context.moveTo(centerX - triSize * 0.4, centerY - triSize);
  context.lineTo(centerX + triSize * 0.8, centerY);
  context.lineTo(centerX - triSize * 0.4, centerY + triSize);
  context.closePath();
  context.fill();

  // Hint text
  const hintFontSize = Math.min(12, element.width / 30);
  context.fillStyle = "rgba(255, 255, 255, 0.7)";
  context.font = `${hintFontSize}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "top";
  context.fillText(
    "双击进入播放模式",
    centerX,
    centerY + btnH / 2 + 10,
  );
}

function drawYouTubeTitleBar(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  title: string,
  isDark: boolean,
): void {
  // Title bar background
  context.fillStyle = isDark ? "#282828" : "#f9f9f9";
  context.fillRect(0, 0, element.width, TITLE_BAR_HEIGHT);

  // Bottom border
  context.strokeStyle = isDark ? "#404040" : "#e0e0e0";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, TITLE_BAR_HEIGHT - 0.5);
  context.lineTo(element.width, TITLE_BAR_HEIGHT - 0.5);
  context.stroke();

  // YouTube icon (small red rectangle with play triangle)
  const iconX = 10;
  const iconY = TITLE_BAR_HEIGHT / 2 - 6;
  context.fillStyle = "#ff0000";
  context.beginPath();
  context.moveTo(iconX + 2, iconY);
  context.lineTo(iconX + 14, iconY);
  context.quadraticCurveTo(iconX + 16, iconY, iconX + 16, iconY + 2);
  context.lineTo(iconX + 16, iconY + 10);
  context.quadraticCurveTo(iconX + 16, iconY + 12, iconX + 14, iconY + 12);
  context.lineTo(iconX + 2, iconY + 12);
  context.quadraticCurveTo(iconX, iconY + 12, iconX, iconY + 10);
  context.lineTo(iconX, iconY + 2);
  context.quadraticCurveTo(iconX, iconY, iconX + 2, iconY);
  context.closePath();
  context.fill();

  // Play triangle in icon
  context.fillStyle = "#ffffff";
  context.beginPath();
  context.moveTo(iconX + 6, iconY + 3);
  context.lineTo(iconX + 12, iconY + 6);
  context.lineTo(iconX + 6, iconY + 9);
  context.closePath();
  context.fill();

  // Title text
  const titleX = iconX + 22;
  const titleMaxWidth = element.width - titleX - 10;
  const fontSize = Math.min(12, TITLE_BAR_HEIGHT * 0.4);
  context.fillStyle = isDark ? "#ffffff" : "#0f0f0f";
  context.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  context.textAlign = "left";
  context.textBaseline = "middle";

  let displayTitle = title;
  while (
    context.measureText(displayTitle).width > titleMaxWidth &&
    displayTitle.length > 3
  ) {
    displayTitle = `${displayTitle.slice(0, -4)}...`;
  }
  context.fillText(displayTitle, titleX, TITLE_BAR_HEIGHT / 2);
}

// --- Bilibili rendering ---

function renderBilibiliVideo(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  state: VideoContentState,
  appState: StaticCanvasAppState,
): void {
  const isDark = appState.theme === "dark";

  // Draw title bar (Bilibili videos show their title)
  if (state.title) {
    drawBilibiliTitleBar(element, context, state.title, isDark);
  }

  const contentY = state.title ? TITLE_BAR_HEIGHT : 0;
  const contentHeight = element.height - contentY;

  // Black background
  context.fillStyle = "#000000";
  context.fillRect(0, contentY, element.width, contentHeight);

  // Try to draw Bilibili thumbnail
  const thumbnail = thumbnailMap.get(element.id);
  if (thumbnail && thumbnail.complete && thumbnail.naturalWidth > 0) {
    const imgAspect = thumbnail.naturalWidth / thumbnail.naturalHeight;
    const frameAspect = element.width / contentHeight;

    let drawWidth = element.width;
    let drawHeight = contentHeight;
    let drawX = 0;
    let drawY = contentY;

    if (imgAspect > frameAspect) {
      drawHeight = drawWidth / imgAspect;
      drawY = contentY + (contentHeight - drawHeight) / 2;
    } else {
      drawWidth = drawHeight * imgAspect;
      drawX = (element.width - drawWidth) / 2;
    }

    context.drawImage(thumbnail, drawX, drawY, drawWidth, drawHeight);

    // Semi-transparent overlay
    context.fillStyle = "rgba(0, 0, 0, 0.3)";
    context.fillRect(0, contentY, element.width, contentHeight);
  }

  // Draw play button overlay (Bilibili style - cyan/pink)
  const centerX = element.width / 2;
  const centerY = contentY + contentHeight / 2;
  const btnSize = Math.min(60, element.width / 6, contentHeight / 4);

  // Bilibili brand pink rounded rect background
  const btnW = btnSize * 1.4;
  const btnH = btnSize;
  const btnRadius = btnSize * 0.15;
  context.fillStyle = "#00a1d6"; // Bilibili brand blue
  context.beginPath();
  context.moveTo(centerX - btnW / 2 + btnRadius, centerY - btnH / 2);
  context.lineTo(centerX + btnW / 2 - btnRadius, centerY - btnH / 2);
  context.quadraticCurveTo(
    centerX + btnW / 2,
    centerY - btnH / 2,
    centerX + btnW / 2,
    centerY - btnH / 2 + btnRadius,
  );
  context.lineTo(centerX + btnW / 2, centerY + btnH / 2 - btnRadius);
  context.quadraticCurveTo(
    centerX + btnW / 2,
    centerY + btnH / 2,
    centerX + btnW / 2 - btnRadius,
    centerY + btnH / 2,
  );
  context.lineTo(centerX - btnW / 2 + btnRadius, centerY + btnH / 2);
  context.quadraticCurveTo(
    centerX - btnW / 2,
    centerY + btnH / 2,
    centerX - btnW / 2,
    centerY + btnH / 2 - btnRadius,
  );
  context.lineTo(centerX - btnW / 2, centerY - btnH / 2 + btnRadius);
  context.quadraticCurveTo(
    centerX - btnW / 2,
    centerY - btnH / 2,
    centerX - btnW / 2 + btnRadius,
    centerY - btnH / 2,
  );
  context.closePath();
  context.fill();

  // White play triangle
  const triSize = btnSize * 0.35;
  context.fillStyle = "#ffffff";
  context.beginPath();
  context.moveTo(centerX - triSize * 0.4, centerY - triSize);
  context.lineTo(centerX + triSize * 0.8, centerY);
  context.lineTo(centerX - triSize * 0.4, centerY + triSize);
  context.closePath();
  context.fill();

  // Hint text
  const hintFontSize = Math.min(12, element.width / 30);
  context.fillStyle = "rgba(255, 255, 255, 0.7)";
  context.font = `${hintFontSize}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "top";
  context.fillText(
    "双击进入播放模式",
    centerX,
    centerY + btnH / 2 + 10,
  );
}

function drawBilibiliTitleBar(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  title: string,
  isDark: boolean,
): void {
  // Title bar background
  context.fillStyle = isDark ? "#282828" : "#f9f9f9";
  context.fillRect(0, 0, element.width, TITLE_BAR_HEIGHT);

  // Bottom border
  context.strokeStyle = isDark ? "#404040" : "#e0e0e0";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, TITLE_BAR_HEIGHT - 0.5);
  context.lineTo(element.width, TITLE_BAR_HEIGHT - 0.5);
  context.stroke();

  // Bilibili icon (small cyan rectangle with "B" text)
  const iconX = 10;
  const iconY = TITLE_BAR_HEIGHT / 2 - 6;
  context.fillStyle = "#00a1d6"; // Bilibili brand blue
  context.beginPath();
  context.moveTo(iconX + 2, iconY);
  context.lineTo(iconX + 14, iconY);
  context.quadraticCurveTo(iconX + 16, iconY, iconX + 16, iconY + 2);
  context.lineTo(iconX + 16, iconY + 10);
  context.quadraticCurveTo(iconX + 16, iconY + 12, iconX + 14, iconY + 12);
  context.lineTo(iconX + 2, iconY + 12);
  context.quadraticCurveTo(iconX, iconY + 12, iconX, iconY + 10);
  context.lineTo(iconX, iconY + 2);
  context.quadraticCurveTo(iconX, iconY, iconX + 2, iconY);
  context.closePath();
  context.fill();

  // "B" letter in icon
  context.fillStyle = "#ffffff";
  context.font = "bold 8px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("B", iconX + 8, iconY + 6);

  // Title text
  const titleX = iconX + 22;
  const titleMaxWidth = element.width - titleX - 10;
  const fontSize = Math.min(12, TITLE_BAR_HEIGHT * 0.4);
  context.fillStyle = isDark ? "#ffffff" : "#0f0f0f";
  context.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  context.textAlign = "left";
  context.textBaseline = "middle";

  let displayTitle = title;
  while (
    context.measureText(displayTitle).width > titleMaxWidth &&
    displayTitle.length > 3
  ) {
    displayTitle = `${displayTitle.slice(0, -4)}...`;
  }
  context.fillText(displayTitle, titleX, TITLE_BAR_HEIGHT / 2);
}

// --- Direct video rendering ---

function renderDirectVideo(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  state: VideoContentState,
): void {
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
    context.fillRect(
      0,
      0,
      element.width,
      element.height - CONTROL_BAR_HEIGHT,
    );

    // Video frame
    context.drawImage(video, drawX, drawY, drawWidth, drawHeight);
  } else {
    // No video data yet — show placeholder
    console.log("[VideoPlugin] renderDirectVideo: showing placeholder — hasEntry:", !!entry,
      "readyState:", entry?.video.readyState,
      "networkState:", entry?.video.networkState,
      "error:", entry?.video.error?.code, entry?.video.error?.message);
    context.fillStyle = "#000000";
    context.fillRect(
      0,
      0,
      element.width,
      element.height - CONTROL_BAR_HEIGHT,
    );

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
}

// --- Mount helpers ---

async function mountYouTubeVideo(
  element: ExcalidrawContentFrameElement,
  state: VideoContentState,
): Promise<void> {
  if (!state.youtubeVideoId) {
    return;
  }

  // Load thumbnail for canvas preview
  if (!thumbnailMap.has(element.id)) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = getYouTubeThumbnailUrl(state.youtubeVideoId);
    thumbnailMap.set(element.id, img);

    await new Promise<void>((resolve) => {
      img.onload = () => {
        requestRender?.(element.id);
        resolve();
      };
      img.onerror = () => resolve();
    });
  }

  // Create iframe (hidden until Content mode is activated)
  if (!youtubeIframeMap.has(element.id)) {
    const iframe = document.createElement("iframe");
    iframe.src = getYouTubeEmbedUrl(state.youtubeVideoId);
    iframe.style.border = "none";
    iframe.style.position = "absolute";
    iframe.style.pointerEvents = "none";
    iframe.style.display = "none";
    iframe.allow =
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
    iframe.allowFullscreen = true;
    iframe.setAttribute(
      "sandbox",
      "allow-scripts allow-same-origin allow-popups allow-presentation",
    );
    document.body.appendChild(iframe);
    youtubeIframeMap.set(element.id, iframe);
  }
}

async function mountBilibiliVideo(
  element: ExcalidrawContentFrameElement,
  state: VideoContentState,
): Promise<void> {
  if (!state.bilibiliBvid) {
    return;
  }

  // Load thumbnail for canvas preview via Bilibili API
  if (!thumbnailMap.has(element.id)) {
    try {
      const apiUrl = `https://api.bilibili.com/x/web-interface/view?bvid=${state.bilibiliBvid}`;
      const response = await fetch(apiUrl);
      if (response.ok) {
        const data = await response.json();
        if (data.code === 0 && data.data?.pic) {
          const img = new Image();
          img.crossOrigin = "anonymous";
          // Bilibili cover images may need proxy; try direct first
          img.src = data.data.pic;
          thumbnailMap.set(element.id, img);

          await new Promise<void>((resolve) => {
            img.onload = () => {
              requestRender?.(element.id);
              resolve();
            };
            img.onerror = () => resolve();
          });
        }
      }
    } catch {
      // Thumbnail fetch failed — not critical, continue without it
      console.warn("[VideoPlugin] Failed to fetch Bilibili thumbnail for", state.bilibiliBvid);
    }
  }

  // Create iframe (hidden until Content mode is activated)
  if (!bilibiliIframeMap.has(element.id)) {
    const iframe = document.createElement("iframe");
    iframe.src = getBilibiliEmbedUrl(state.bilibiliBvid, state.bilibiliPage || 1);
    iframe.style.border = "none";
    iframe.style.position = "absolute";
    iframe.style.pointerEvents = "none";
    iframe.style.display = "none";
    iframe.allow =
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen";
    iframe.allowFullscreen = true;
    iframe.setAttribute(
      "sandbox",
      "allow-scripts allow-same-origin allow-popups allow-presentation",
    );
    document.body.appendChild(iframe);
    bilibiliIframeMap.set(element.id, iframe);
  }
}

async function mountDirectVideo(
  element: ExcalidrawContentFrameElement,
  state: VideoContentState,
): Promise<void> {
  if (videoMap.has(element.id)) {
    console.log("[VideoPlugin] mountDirectVideo: already mounted for", element.id);
    return;
  }

  console.log("[VideoPlugin] mountDirectVideo: creating video element for", state.url);

  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.preload = "auto"; // Load enough data to render first frame
  video.muted = state.muted ?? false;
  video.volume = state.volume ?? 1;
  video.playsInline = true;

  if (state.currentTime) {
    video.currentTime = state.currentTime;
  }

  // --- Diagnostic event listeners ---
  video.addEventListener("loadstart", () => {
    console.log("[VideoPlugin] loadstart — readyState:", video.readyState, "src:", video.src);
  });
  video.addEventListener("loadedmetadata", () => {
    console.log("[VideoPlugin] loadedmetadata — readyState:", video.readyState,
      "duration:", video.duration, "size:", video.videoWidth, "x", video.videoHeight);
  });
  video.addEventListener("loadeddata", () => {
    console.log("[VideoPlugin] loadeddata — readyState:", video.readyState);
    // readyState >= 2: we can render a frame now, trigger re-render
    requestRender?.(element.id);
  });
  video.addEventListener("canplay", () => {
    console.log("[VideoPlugin] canplay — readyState:", video.readyState);
    requestRender?.(element.id);
  });
  video.addEventListener("canplaythrough", () => {
    console.log("[VideoPlugin] canplaythrough — readyState:", video.readyState);
  });
  video.addEventListener("error", () => {
    const err = video.error;
    console.error("[VideoPlugin] error — code:", err?.code, "message:", err?.message,
      "networkState:", video.networkState, "src:", video.src);
  });
  video.addEventListener("stalled", () => {
    console.log("[VideoPlugin] stalled — readyState:", video.readyState, "networkState:", video.networkState);
  });
  video.addEventListener("waiting", () => {
    console.log("[VideoPlugin] waiting — readyState:", video.readyState);
  });
  video.addEventListener("suspend", () => {
    console.log("[VideoPlugin] suspend — readyState:", video.readyState, "networkState:", video.networkState);
  });
  video.addEventListener("progress", () => {
    const buffered = video.buffered.length > 0
      ? `${video.buffered.start(0).toFixed(1)}-${video.buffered.end(0).toFixed(1)}`
      : "none";
    console.log("[VideoPlugin] progress — readyState:", video.readyState, "buffered:", buffered);
  });

  videoMap.set(element.id, { video, animFrameId: null });

  // Set src AFTER attaching listeners so we don't miss events
  video.src = state.url;

  // Load video data (preload="auto" will fetch enough for first frame)
  await new Promise<void>((resolve) => {
    video.addEventListener("loadeddata", () => {
      console.log("[VideoPlugin] mount resolved via loadeddata");
      resolve();
    }, { once: true });
    video.addEventListener("error", () => {
      console.error("[VideoPlugin] mount resolved via error");
      resolve();
    }, { once: true });
    // Fallback: also resolve on loadedmetadata to avoid hanging forever
    // if CORS blocks data but metadata is available
    video.addEventListener("loadedmetadata", () => {
      console.log("[VideoPlugin] mount fallback: loadedmetadata, will try without crossOrigin if readyState < 2");
      // If after metadata, readyState is still < 2, retry without crossOrigin
      setTimeout(() => {
        if (video.readyState < 2) {
          console.warn("[VideoPlugin] readyState still < 2 after metadata. Retrying without crossOrigin (possible CORS issue)");
          video.crossOrigin = null as any;
          video.src = state.url;
          video.load();
        }
      }, 2000);
    }, { once: true });
    video.load();
  });
}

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
    requestRender?.(elementId);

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
  context.fillRect(
    progressBarX,
    progressBarY,
    progressBarWidth,
    progressBarHeight,
  );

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
  context.fillText(timeStr, element.width - 8, barY + CONTROL_BAR_HEIGHT / 2);
}

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}
