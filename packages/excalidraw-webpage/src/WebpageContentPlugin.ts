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
import type { StaticCanvasAppState } from "@excaliread/excalidraw/types";
import type { StaticCanvasRenderConfig } from "@excaliread/excalidraw/scene/types";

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

    // Create iframe overlay (in a full implementation, this would be
    // positioned over the canvas via CSS transform matching the element's
    // position/zoom). For now, we create it and store the reference.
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
  },

  onActivate(element: ExcalidrawContentFrameElement): void {
    // Content mode: enable iframe interaction
    const iframe = iframeMap.get(element.id);
    if (iframe) {
      iframe.style.pointerEvents = "auto";
    }
  },

  onDeactivate(element: ExcalidrawContentFrameElement): void {
    // Canvas mode: disable iframe interaction
    const iframe = iframeMap.get(element.id);
    if (iframe) {
      iframe.style.pointerEvents = "none";
    }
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
