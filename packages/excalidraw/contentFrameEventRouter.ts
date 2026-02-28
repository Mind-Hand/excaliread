import { isContentFrameElement } from "@excaliread/element";

import type {
  ExcalidrawContentFrameElement,
  ExcalidrawElement,
} from "@excaliread/element/types";

import { pluginRegistry } from "./pluginRegistry";

import type { AppState } from "./types";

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
    console.log("[EventRouter] handleDoubleClick at scene:", canvasX, canvasY);
    // Find the topmost contentframe element at this position
    for (let i = elements.length - 1; i >= 0; i--) {
      const element = elements[i];
      if (
        !element.isDeleted &&
        isContentFrameElement(element)
      ) {
        console.log("[EventRouter] checking contentframe:", element.id,
          "pos:", element.x, element.y, "size:", element.width, "x", element.height);
        const hit = ContentFrameEventRouter.hitTest(element, canvasX, canvasY, appState);
        console.log("[EventRouter] hitTest:", hit);
        if (hit) {
          const plugin = pluginRegistry.get(element.contentType);
          if (plugin) {
            console.log("[EventRouter] activating Content mode for", element.id);
            plugin.onActivate?.(element, appState);
            return element.id;
          }
        }
      }
    }
    console.log("[EventRouter] no contentframe hit");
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
      console.log("[EventRouter] routePointerDown: no active element");
      return false;
    }

    console.log("[EventRouter] routePointerDown: element", element.id,
      "pos:", element.x, element.y, "size:", element.width, "x", element.height,
      "click scene:", canvasX, canvasY);

    // Only route to plugin if click is inside the active frame
    const isHit = ContentFrameEventRouter.hitTest(element, canvasX, canvasY, appState);
    console.log("[EventRouter] hitTest result:", isHit);
    if (!isHit) {
      return false;
    }

    const plugin = pluginRegistry.get(element.contentType);
    console.log("[EventRouter] plugin for", element.contentType, ":", !!plugin,
      "hasOnPointerDown:", !!plugin?.onPointerDown);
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
    console.log("[EventRouter] transformed event: localX:", event.localX,
      "localY:", event.localY);
    const result = plugin.onPointerDown(element, event);
    console.log("[EventRouter] plugin.onPointerDown returned:", result);
    return result;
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
   * Route a copy event to the active content frame's plugin.
   * Returns the text to copy, or null if the plugin doesn't handle it.
   */
  static routeCopy(
    elements: readonly ExcalidrawElement[],
    appState: AppState,
  ): string | null {
    const element = ContentFrameEventRouter.getActiveElement(
      elements,
      appState,
    );
    if (!element) {
      return null;
    }

    const plugin = pluginRegistry.get(element.contentType);
    if (!plugin?.onCopy) {
      return null;
    }

    return plugin.onCopy(element);
  }

  /**
   * Route a wheel event to the active content frame's plugin.
   * Returns true if the event was consumed by the plugin.
   */
  static routeWheel(
    elements: readonly ExcalidrawElement[],
    appState: AppState,
    deltaY: number,
  ): boolean {
    const element = ContentFrameEventRouter.getActiveElement(
      elements,
      appState,
    );
    if (!element) {
      return false;
    }

    const plugin = pluginRegistry.get(element.contentType);
    if (!plugin?.onWheel) {
      return false;
    }

    return plugin.onWheel(element, deltaY);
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
    context.fillRect(0, 0, context.canvas.width, context.canvas.height);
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
   * Simple hit test: check if scene coordinates are within the element bounds.
   * Handles rotation by transforming into element-local space.
   */
  private static hitTest(
    element: ExcalidrawContentFrameElement,
    sceneX: number,
    sceneY: number,
    _appState: AppState,
  ): boolean {
    // Element position is in scene coordinates
    const ex = element.x;
    const ey = element.y;

    if (element.angle !== 0) {
      // Transform scene point into element-local space to handle rotation
      const cx = ex + element.width / 2;
      const cy = ey + element.height / 2;
      const cos = Math.cos(-element.angle as number);
      const sin = Math.sin(-element.angle as number);
      const dx = sceneX - cx;
      const dy = sceneY - cy;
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
      sceneX >= ex &&
      sceneX <= ex + element.width &&
      sceneY >= ey &&
      sceneY <= ey + element.height
    );
  }

  /**
   * Transform scene coordinates to frame-local coordinates,
   * accounting for element position and rotation.
   */
  private static transformEvent(
    element: ExcalidrawContentFrameElement,
    sceneX: number,
    sceneY: number,
    _appState: AppState,
    nativeEvent: PointerEvent,
  ): ContentFramePointerEvent {
    // Element position is in scene coordinates
    const ex = element.x;
    const ey = element.y;

    let localX: number;
    let localY: number;

    if (element.angle !== 0) {
      const cx = ex + element.width / 2;
      const cy = ey + element.height / 2;
      const cos = Math.cos(-(element.angle as number));
      const sin = Math.sin(-(element.angle as number));
      const dx = sceneX - cx;
      const dy = sceneY - cy;
      localX = dx * cos - dy * sin + element.width / 2;
      localY = dx * sin + dy * cos + element.height / 2;
    } else {
      localX = sceneX - ex;
      localY = sceneY - ey;
    }

    return {
      localX,
      localY,
      canvasX: sceneX,
      canvasY: sceneY,
      nativeEvent,
    };
  }
}
