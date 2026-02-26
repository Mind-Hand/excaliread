/**
 * Coordinate transformation utilities
 * Handle conversions between screen, canvas, and element coordinate systems
 */

import type { AppState } from "@excaliread/excalidraw/types";

import type { Rectangle, PDFPageImageElement } from "../types/elements";

/**
 * Convert screen coordinates to canvas coordinates
 */
export function screenToCanvas(
  screenX: number,
  screenY: number,
  appState: AppState,
): { x: number; y: number } {
  const { scrollX, scrollY, zoom } = appState;

  // Account for zoom and scroll
  const canvasX = (screenX - (appState.offsetLeft || 0)) / zoom.value + scrollX;
  const canvasY = (screenY - (appState.offsetTop || 0)) / zoom.value + scrollY;

  return { x: canvasX, y: canvasY };
}

/**
 * Convert canvas coordinates to element-local coordinates
 */
export function canvasToElementLocal(
  canvasX: number,
  canvasY: number,
  element: PDFPageImageElement,
): { x: number; y: number } {
  return {
    x: canvasX - element.x,
    y: canvasY - element.y,
  };
}

/**
 * Convert screen coordinates directly to element-local coordinates
 */
export function screenToElementLocal(
  screenX: number,
  screenY: number,
  element: PDFPageImageElement,
  appState: AppState,
): { x: number; y: number } {
  const canvas = screenToCanvas(screenX, screenY, appState);
  return canvasToElementLocal(canvas.x, canvas.y, element);
}

/**
 * Denormalize bounds from 0-1 coordinates to element pixel coordinates
 */
export function denormalizeBounds(
  normalizedBounds: Rectangle,
  element: PDFPageImageElement,
): Rectangle {
  return {
    x: normalizedBounds.x * element.width,
    y: normalizedBounds.y * element.height,
    width: normalizedBounds.width * element.width,
    height: normalizedBounds.height * element.height,
  };
}

/**
 * Normalize bounds from element pixel coordinates to 0-1 coordinates
 */
export function normalizeBounds(
  pixelBounds: Rectangle,
  element: PDFPageImageElement,
): Rectangle {
  return {
    x: pixelBounds.x / element.width,
    y: pixelBounds.y / element.height,
    width: pixelBounds.width / element.width,
    height: pixelBounds.height / element.height,
  };
}

/**
 * Check if a point is inside a rectangle
 */
export function pointInRect(
  point: { x: number; y: number },
  rect: Rectangle,
): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

/**
 * Calculate bounding box that encompasses multiple rectangles
 */
export function calculateBoundingBox(rects: Rectangle[]): Rectangle {
  if (rects.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const rect of rects) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Convert element-local bounds to canvas coordinates
 */
export function elementLocalToCanvas(
  localBounds: Rectangle,
  element: PDFPageImageElement,
): Rectangle {
  return {
    x: element.x + localBounds.x,
    y: element.y + localBounds.y,
    width: localBounds.width,
    height: localBounds.height,
  };
}
