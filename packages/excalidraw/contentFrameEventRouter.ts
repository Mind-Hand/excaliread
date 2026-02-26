import type { Radians } from "@excaliread/math";

import type {
  ExcalidrawContentFrameElement,
  ExcalidrawElement,
} from "@excaliread/element/types";

import { isContentFrameElement } from "@excaliread/element";

import type { AppState } from "./types";

import { pluginRegistry } from "./pluginRegistry";
import type { ContentFramePointerEvent } from "./pluginRegistry";

/**
 * ContentFrameEventRouter handles the two-mode interaction system
 * for ContentFrame elements:
 *
 * - Canvas mode (default): Frame behaves like any other element (drag/scale/rotate)
 * - Content mode: Events are routed to the plugin (text select, video play, etc.)
 *
 * Transitions:
 * - Double-click on a ContentFrame → enter Content mode
 * - ESC key or click outside → exit Content mode
 */
export class ContentFrameEventRouter {
  /**
   * Check if a pointer down event should enter Content mode.
   * Returns the element ID to activate, or null.
   */
  static handleDoubleClick(
    elements: readonly ExcalidrawElement[],
    canvasX: number,
    canvasY: number,
    appState: AppState,
  ): string | null {
    // Find the topmost contentframe element at this position
    for (let i = elements.length - 1; i >= 0; i--) {
      const element = elements[i];
      if (
        !element.isDeleted &&
        isContentFrameElement(element) &&
        ContentFrameEventRouter.hitTest(element, canvasX, canvasY, appState)
      ) {
        const plugin = pluginRegistry.get(element.contentType);
        if (plugin) {
          plugin.onActivate?.(element);
          return element.id;
        }
      }
    }
    return null;
  }

  /**
   * Handle ESC key to exit Content mode.
   * Returns true if Content mode was exited.
   */
  static handleEscape(appState: AppState): boolean {
    if (!appState.activeContentFrameId) {
      return false;
    }
    return true;
  }

  /**
   * Deactivate the currently active content frame.
   */
  static deactivate(
    elements: readonly ExcalidrawElement[],
    activeContentFrameId: string,
  ): void {
    const element = elements.find((el) => el.id === activeContentFrameId);
    if (element && isContentFrameElement(element)) {
      const plugin = pluginRegistry.get(element.contentType);
      plugin?.onDeactivate?.(element);
    }
  }

  /**
   * Route a pointer event to the active content frame's plugin.
   * Returns true if the event was consumed by the plugin.
   */
  static routePointerDown(
    elements: readonly ExcalidrawElement[],
    appState: AppState,
    canvasX: number,
    canvasY: number,
    nativeEvent: PointerEvent,
  ): boolean {
    const element = ContentFrameEventRouter.getActiveElement(
      elements,
      appState,
    );
    if (!element) {
      return false;
    }

    const plugin = pluginRegistry.get(element.contentType);
    if (!plugin?.onPointerDown) {
      return false;
    }

    const event = ContentFrameEventRouter.transformEvent(
      element,
      canvasX,
      canvasY,
      appState,
      nativeEvent,
    );
    return plugin.onPointerDown(element, event);
  }

  /**
   * Route a pointer move event to the active content frame's plugin.
   */
  static routePointerMove(
    elements: readonly ExcalidrawElement[],
    appState: AppState,
    canvasX: number,
    canvasY: number,
    nativeEvent: PointerEvent,
  ): boolean {
    const element = ContentFrameEventRouter.getActiveElement(
      elements,
      appState,
    );
    if (!element) {
      return false;
    }

    const plugin = pluginRegistry.get(element.contentType);
    if (!plugin?.onPointerMove) {
      return false;
    }

    const event = ContentFrameEventRouter.transformEvent(
      element,
      canvasX,
      canvasY,
      appState,
      nativeEvent,
    );
    return plugin.onPointerMove(element, event);
  }

  /**
   * Route a pointer up event to the active content frame's plugin.
   */
  static routePointerUp(
    elements: readonly ExcalidrawElement[],
    appState: AppState,
    canvasX: number,
    canvasY: number,
    nativeEvent: PointerEvent,
  ): boolean {
    const element = ContentFrameEventRouter.getActiveElement(
      elements,
      appState,
    );
    if (!element) {
      return false;
    }

    const plugin = pluginRegistry.get(element.contentType);
    if (!plugin?.onPointerUp) {
      return false;
    }

    const event = ContentFrameEventRouter.transformEvent(
      element,
      canvasX,
      canvasY,
      appState,
      nativeEvent,
    );
    return plugin.onPointerUp(element, event);
  }

  /**
   * Render visual feedback for active Content mode:
   * - Blue highlight border
   * - Shadow
   * - Dimming of area outside frame
   */
  static renderActiveContentFrameOverlay(
    context: CanvasRenderingContext2D,
    elements: readonly ExcalidrawElement[],
    appState: AppState,
  ): void {
    if (!appState.activeContentFrameId) {
      return;
    }

    const element = ContentFrameEventRouter.getActiveElement(
      elements,
      appState,
    );
    if (!element) {
      return;
    }

    const x = (element.x + appState.scrollX) * window.devicePixelRatio;
    const y = (element.y + appState.scrollY) * window.devicePixelRatio;
    const w = element.width * window.devicePixelRatio;
    const h = element.height * window.devicePixelRatio;

    context.save();
    context.scale(1 / window.devicePixelRatio, 1 / window.devicePixelRatio);

    // Dim area outside frame
    context.fillStyle = "rgba(0, 0, 0, 0.1)";
    context.fillRect(
      0,
      0,
      context.canvas.width,
      context.canvas.height,
    );
    context.clearRect(x, y, w, h);

    // Blue highlight border
    context.strokeStyle = "#4a90d9";
    context.lineWidth = 3;
    context.shadowColor = "#4a90d9";
    context.shadowBlur = 10;
    context.strokeRect(x - 1, y - 1, w + 2, h + 2);

    context.restore();
  }

  // --- Private helpers ---

  private static getActiveElement(
    elements: readonly ExcalidrawElement[],
    appState: AppState,
  ): ExcalidrawContentFrameElement | null {
    if (!appState.activeContentFrameId) {
      return null;
    }
    const element = elements.find(
      (el) => el.id === appState.activeContentFrameId,
    );
    if (element && isContentFrameElement(element) && !element.isDeleted) {
      return element;
    }
    return null;
  }

  /**
   * Simple hit test: check if canvas coordinates are within the element bounds.
   * Does not account for rotation — a more advanced version would use
   * coordinate rotation to handle angled elements.
   */
  private static hitTest(
    element: ExcalidrawContentFrameElement,
    canvasX: number,
    canvasY: number,
    appState: AppState,
  ): boolean {
    const ex = element.x + appState.scrollX;
    const ey = element.y + appState.scrollY;

    if (element.angle !== 0) {
      // Transform canvas point into element-local space to handle rotation
      const cx = ex + element.width / 2;
      const cy = ey + element.height / 2;
      const cos = Math.cos(-element.angle as number);
      const sin = Math.sin(-element.angle as number);
      const dx = canvasX - cx;
      const dy = canvasY - cy;
      const localX = dx * cos - dy * sin + element.width / 2;
      const localY = dx * sin + dy * cos + element.height / 2;
      return (
        localX >= 0 &&
        localX <= element.width &&
        localY >= 0 &&
        localY <= element.height
      );
    }

    return (
      canvasX >= ex &&
      canvasX <= ex + element.width &&
      canvasY >= ey &&
      canvasY <= ey + element.height
    );
  }

  /**
   * Transform canvas coordinates to frame-local coordinates,
   * accounting for element position, scroll, and rotation.
   */
  private static transformEvent(
    element: ExcalidrawContentFrameElement,
    canvasX: number,
    canvasY: number,
    appState: AppState,
    nativeEvent: PointerEvent,
  ): ContentFramePointerEvent {
    const ex = element.x + appState.scrollX;
    const ey = element.y + appState.scrollY;

    let localX: number;
    let localY: number;

    if (element.angle !== 0) {
      const cx = ex + element.width / 2;
      const cy = ey + element.height / 2;
      const cos = Math.cos(-(element.angle as number));
      const sin = Math.sin(-(element.angle as number));
      const dx = canvasX - cx;
      const dy = canvasY - cy;
      localX = dx * cos - dy * sin + element.width / 2;
      localY = dx * sin + dy * cos + element.height / 2;
    } else {
      localX = canvasX - ex;
      localY = canvasY - ey;
    }

    return {
      localX,
      localY,
      canvasX,
      canvasY,
      nativeEvent,
    };
  }
}
