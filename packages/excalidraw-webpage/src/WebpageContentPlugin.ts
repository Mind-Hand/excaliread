/**
 * WebpageContentPlugin — ContentPlugin implementation for webpage embedding.
 *
 * Renders a title bar chrome on canvas and manages an iframe overlay
 * for the actual webpage content.
 */
import type { ExcalidrawContentFrameElement } from "@excaliread/element/types";
import type {
  ContentPlugin,
  ContentFramePointerEvent,
} from "@excaliread/excalidraw/pluginRegistry";
import type { AppState, StaticCanvasAppState } from "@excaliread/excalidraw/types";
import type { StaticCanvasRenderConfig } from "@excaliread/excalidraw/scene/types";
import { sceneCoordsToViewportCoords } from "@excaliread/common";

/** Webpage-specific contentState schema */
export interface WebpageContentState {
  url: string;
  title?: string;
  favicon?: string;
  /** Static screenshot for export/preview when iframe is not active */
  screenshotDataUrl?: string;
}

/** Title bar configuration */
const TITLE_BAR_HEIGHT = 32;
const TITLE_BAR_BG_LIGHT = "#f0f0f0";
const TITLE_BAR_BG_DARK = "#2d2d2d";
const TITLE_BAR_BORDER_LIGHT = "#ddd";
const TITLE_BAR_BORDER_DARK = "#444";

/** Map of element ID to managed iframe element */
const iframeMap = new Map<string, HTMLIFrameElement>();

/** Track which element is currently active (in Content mode) */
let activeWebpageElementId: string | null = null;

/**
 * Position and size a webpage iframe to overlay the canvas element.
 */
function syncWebpageIframePosition(
  element: ExcalidrawContentFrameElement,
  appState: Pick<AppState, "zoom" | "offsetLeft" | "offsetTop" | "scrollX" | "scrollY">,
): void {
  const iframe = iframeMap.get(element.id);
  if (!iframe) {
    return;
  }

  const { x, y } = sceneCoordsToViewportCoords(
    { sceneX: element.x, sceneY: element.y },
    appState,
  );

  const scale = appState.zoom.value;
  const titleOffset = TITLE_BAR_HEIGHT * scale;

  iframe.style.left = `${x}px`;
  iframe.style.top = `${y + titleOffset}px`;
  iframe.style.width = `${element.width * scale}px`;
  iframe.style.height = `${(element.height * scale) - titleOffset}px`;
}

export const WebpageContentPlugin: ContentPlugin = {
  type: "webpage",

  render(
    element: ExcalidrawContentFrameElement,
    context: CanvasRenderingContext2D,
    appState: StaticCanvasAppState,
    _renderConfig: StaticCanvasRenderConfig,
  ): void {
    const state = element.contentState as unknown as WebpageContentState;
    const isDark = appState.theme === "dark";

    // Sync iframe position on every render (handles scroll/zoom changes)
    if (activeWebpageElementId === element.id) {
      syncWebpageIframePosition(element, appState);
    }

    // Draw title bar chrome
    drawTitleBar(element, context, state, isDark);

    // Draw content area (screenshot or placeholder)
    const contentY = TITLE_BAR_HEIGHT;
    const contentHeight = element.height - TITLE_BAR_HEIGHT;

    if (state.screenshotDataUrl) {
      // If we have a cached screenshot, draw it
      // Note: in a full implementation, we'd cache the Image object
      context.fillStyle = isDark ? "#1a1a1a" : "#ffffff";
      context.fillRect(0, contentY, element.width, contentHeight);

      const fontSize = Math.min(12, element.width / 20);
      context.fillStyle = isDark ? "#666" : "#999";
      context.font = `${fontSize}px sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(
        "iframe content renders as overlay",
        element.width / 2,
        contentY + contentHeight / 2,
      );
    } else {
      // Placeholder
      context.fillStyle = isDark ? "#1a1a1a" : "#ffffff";
      context.fillRect(0, contentY, element.width, contentHeight);

      const fontSize = Math.min(14, element.width / 15, contentHeight / 8);
      context.fillStyle = isDark ? "#666" : "#999";
      context.font = `${fontSize}px sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(
        state.url || "No URL",
        element.width / 2,
        contentY + contentHeight / 2,
      );
    }

    // Border
    context.strokeStyle = isDark
      ? TITLE_BAR_BORDER_DARK
      : TITLE_BAR_BORDER_LIGHT;
    context.lineWidth = 1;
    context.strokeRect(0.5, 0.5, element.width - 1, element.height - 1);
  },

  async onMount(element: ExcalidrawContentFrameElement): Promise<void> {
    const state = element.contentState as unknown as WebpageContentState;
    if (!state.url) {
      return;
    }

    // Create iframe overlay for the webpage content.
    if (!iframeMap.has(element.id)) {
      const iframe = document.createElement("iframe");
      iframe.src = state.url;
      iframe.style.border = "none";
      iframe.style.position = "absolute";
      iframe.style.pointerEvents = "none"; // Canvas mode by default
      iframe.style.display = "none"; // Hidden until positioned
      iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
      document.body.appendChild(iframe);
      iframeMap.set(element.id, iframe);
    }
  },

  onUnmount(element: ExcalidrawContentFrameElement): void {
    const iframe = iframeMap.get(element.id);
    if (iframe) {
      iframe.remove();
      iframeMap.delete(element.id);
    }
    if (activeWebpageElementId === element.id) {
      activeWebpageElementId = null;
    }
  },

  onActivate(element: ExcalidrawContentFrameElement, appState?: AppState): void {
    // Content mode: position and show iframe overlay
    const iframe = iframeMap.get(element.id);
    if (iframe && appState) {
      syncWebpageIframePosition(element, appState);
      iframe.style.display = "block";
      iframe.style.pointerEvents = "auto";
      iframe.style.zIndex = "1000";
      activeWebpageElementId = element.id;
    }
  },

  onDeactivate(element: ExcalidrawContentFrameElement): void {
    // Canvas mode: hide iframe
    const iframe = iframeMap.get(element.id);
    if (iframe) {
      iframe.style.pointerEvents = "none";
      iframe.style.display = "none";
    }
    activeWebpageElementId = null;
  },

  // Webpage plugin doesn't handle pointer events directly —
  // the iframe handles them natively in Content mode

  validateContentState(state: Record<string, unknown>): boolean {
    return typeof state.url === "string" && state.url.length > 0;
  },
};

// --- Helper functions ---

function drawTitleBar(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  state: WebpageContentState,
  isDark: boolean,
): void {
  // Title bar background
  context.fillStyle = isDark ? TITLE_BAR_BG_DARK : TITLE_BAR_BG_LIGHT;
  context.fillRect(0, 0, element.width, TITLE_BAR_HEIGHT);

  // Title bar bottom border
  context.strokeStyle = isDark ? TITLE_BAR_BORDER_DARK : TITLE_BAR_BORDER_LIGHT;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, TITLE_BAR_HEIGHT + 0.5);
  context.lineTo(element.width, TITLE_BAR_HEIGHT + 0.5);
  context.stroke();

  // Traffic light dots (decorative)
  const dotY = TITLE_BAR_HEIGHT / 2;
  const dotRadius = 5;
  const dotSpacing = 18;
  const dotStartX = 14;

  const colors = ["#ff5f56", "#ffbd2e", "#27c93f"];
  for (let i = 0; i < 3; i++) {
    context.beginPath();
    context.arc(dotStartX + i * dotSpacing, dotY, dotRadius, 0, Math.PI * 2);
    context.fillStyle = colors[i];
    context.fill();
  }

  // Title text
  const titleMaxWidth = element.width - 120;
  const title = state.title || truncateUrl(state.url || "");
  const fontSize = Math.min(12, TITLE_BAR_HEIGHT * 0.4);
  context.fillStyle = isDark ? "#ccc" : "#333";
  context.font = `${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";

  // Truncate title if too long
  let displayTitle = title;
  while (
    context.measureText(displayTitle).width > titleMaxWidth &&
    displayTitle.length > 3
  ) {
    displayTitle = `${displayTitle.slice(0, -4)}...`;
  }
  context.fillText(displayTitle, element.width / 2, dotY);
}

function truncateUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname + (parsed.pathname !== "/" ? parsed.pathname : "");
  } catch {
    return url.slice(0, 50);
  }
}
