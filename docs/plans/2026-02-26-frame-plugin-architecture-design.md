# Frame Plugin Architecture Design

**Date**: 2026-02-26 **Status**: Approved **Author**: Design session with Claude

## Problem

The current MVP renders PDF pages as static PNG ImageElements. This has four pain points:

1. **Rendering quality** — PNGs blur on zoom; no vector-level clarity
2. **Performance** — 50-page PDF loads all PNGs into memory (~400MB)
3. **Interaction** — Text selection relies on coordinate estimation, not native text layer
4. **Extensibility** — No way to render other content types (webpages, video) on canvas

## Decision

Build a **ContentFrame + PluginRendererRegistry** architecture:

- New `contentframe` element type in Excalidraw's type system
- Global plugin registry that maps `contentType` → renderer
- PDF, Webpage, and Video plugins developed simultaneously
- Backward compatible with existing PNG-based scenes

## Architecture Overview

```
┌─────────────────────────────────────────────────────────┐
│                    excaliread-app                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐   │
│  │ PDFImporter   │  │ WebImporter  │  │ VideoImporter│   │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘   │
│         └──────────┬───────┴──────────────────┘           │
│                    ▼                                      │
│         pluginRegistry.register()                         │
└────────────────────┼─────────────────────────────────────┘
                     ▼
┌─────────────────────────────────────────────────────────┐
│               packages/excalidraw (core)                 │
│                                                          │
│  types.ts ──► ExcalidrawContentFrameElement              │
│  renderElement.ts ──► case "contentframe" ──► registry   │
│  App.tsx ──► ContentFrameEventRouter                     │
│  staticScene.ts ──► ContentFrameVisibility               │
│  pluginRegistry.ts ──► PluginRendererRegistry            │
└─────────────────────────────────────────────────────────┘
         ▲              ▲              ▲
┌────────┴──┐  ┌───────┴───┐  ┌──────┴──────┐
│ PDF plugin│  │Webpage     │  │Video plugin │
│ PDF.js    │  │iframe      │  │<video>      │
│ Canvas    │  │overlay     │  │drawImage    │
└───────────┘  └────────────┘  └─────────────┘
```

## Section 1: ContentFrameElement Type

New element type added to the `ExcalidrawElement` union:

```typescript
type ExcalidrawContentFrameElement = _ExcalidrawElementBase & {
  type: "contentframe";
  name: string | null;
  contentType: string; // "pdf" | "webpage" | "video" | ...
  contentSource: string; // URL or backend reference ID
  contentState: Record<string, unknown>; // Plugin-specific state
};
```

Key decisions:

- `contentType` is a string (not enum) — plugins register freely
- `contentState` is generic JSON — each plugin defines its own schema
- Inherits base element properties (x, y, width, height, angle) for drag/scale/rotate
- Independent from existing frame/magicframe — no interference

PDF plugin contentState example:

```typescript
{
  pdfDocumentId: "abc-123",
  pageIndex: 0,
  renderScale: 2.0,
  textContent: TextContentItem[],
  viewportOffset: { x: 0, y: 0 }
}
```

## Section 2: PluginRendererRegistry

The `case "contentframe"` in renderElement.ts delegates to a plugin registry instead of containing rendering logic directly.

### ContentPlugin Interface

```typescript
interface ContentPlugin {
  type: string;

  render(
    element: ExcalidrawContentFrameElement,
    context: CanvasRenderingContext2D,
    appState: AppState,
    renderConfig: RenderConfig,
  ): void;

  onZoomChange?(element: ExcalidrawContentFrameElement, zoom: number): void;

  onPointerDown?(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean;
  onPointerMove?(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean;
  onPointerUp?(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean;

  onMount?(element: ExcalidrawContentFrameElement): Promise<void>;
  onUnmount?(element: ExcalidrawContentFrameElement): void;
  onActivate?(element: ExcalidrawContentFrameElement): void;
  onDeactivate?(element: ExcalidrawContentFrameElement): void;

  validateContentState?(state: Record<string, unknown>): boolean;
}
```

### Registry Implementation

```typescript
class PluginRendererRegistry {
  private plugins = new Map<string, ContentPlugin>();

  register(plugin: ContentPlugin): void;
  unregister(type: string): void;
  get(type: string): ContentPlugin | undefined;
  has(type: string): boolean;
}

export const pluginRegistry = new PluginRendererRegistry();
```

### Render Pipeline Integration

In `renderElement.ts`:

```typescript
case "contentframe": {
  const plugin = pluginRegistry.get(element.contentType);
  if (plugin) {
    context.save();
    context.translate(element.x + appState.scrollX, element.y + appState.scrollY);
    if (element.angle) context.rotate(element.angle);
    context.beginPath();
    context.rect(0, 0, element.width, element.height);
    context.clip();
    plugin.render(element, context, appState, renderConfig);
    context.restore();
  } else {
    renderContentFramePlaceholder(element, context, appState);
  }
  break;
}
```

Excalidraw handles transform + clip; plugins draw within `(0, 0, width, height)`.

## Section 3: PDF Plugin — Canvas Native Rendering

PDF.js `PDFPageProxy.render()` draws directly to Canvas, replacing static PNG.

### Three-Level Cache

| Level | Condition | Behavior |
| --- | --- | --- |
| L1 hit | Cache scale vs target scale diff < 0.3 | Direct drawImage, zero latency |
| L2 approx | Has cache but diff 0.3~0.5 | Draw old cache, async re-render |
| L3 miss | First load or page switch | Show loading placeholder, async render |

### PDF Document Cache

Global `PDFDocumentCache` shares `PDFDocumentProxy` across pages from the same document. LRU eviction with max 20 cached page canvases.

### Text Selection Improvement

With Frame architecture, PDF.js TextLayer data is directly available. Plugin handles pointer events internally for precise text selection — no more coordinate estimation.

### Backward Compatibility

- Old `type: "image"` elements with `customData.excaliread.type === "pdf-page"` continue rendering via ImageElement (unchanged)
- New imports create `type: "contentframe"` + `contentType: "pdf"`
- Optional manual migration tool (toolbar button, not automatic)

## Section 4: Webpage and Video Plugins

### WebpageContentPlugin

- Rendering: Canvas draws title bar chrome; actual content in iframe overlay
- Interaction: iframe handles pointer events natively
- Export: Static screenshot via html2canvas
- Mount/unmount manages iframe lifecycle

### VideoContentPlugin

- Rendering: `context.drawImage(videoElement, ...)` each frame
- Interaction: Plugin handles play/pause/seek via pointer events
- Continuous re-render during playback via requestAnimationFrame
- Mount/unmount manages HTMLVideoElement lifecycle

### Rendering Technique Comparison

| Plugin | Rendering | Interaction | Caching |
| --- | --- | --- | --- |
| PDF | PDF.js → OffscreenCanvas → drawImage | Plugin pointer events | Three-level + zoom-based |
| Webpage | Canvas title bar + iframe overlay | iframe native | Static screenshot for export |
| Video | HTMLVideoElement → drawImage per frame | Plugin pointer events | None, real-time frames |

### Package Structure

```
packages/
├── excalidraw-pdf/         # Upgrade existing package
├── excalidraw-webpage/     # New
├── excalidraw-video/       # New
```

## Section 5: Interaction Event Routing

### ContentFrameEventRouter

Intercepts pointer events before Excalidraw's default handler. Transforms canvas coordinates to frame-local coordinates (handling rotation).

### Two Interaction Modes

| Mode | Behavior | Trigger |
| --- | --- | --- |
| Canvas mode (default) | Drag/scale/rotate Frame like any element | Single click |
| Content mode | Events routed to plugin (text select, video play) | Double-click to enter, ESC to exit |

AppState extension: `activeContentFrameId: string | null`

Event routing only activates when `activeContentFrameId` matches the hit frame. Canvas mode uses Excalidraw's default behavior.

Visual feedback in Content mode:

- Blue highlight border + shadow on active frame
- Slight dimming of area outside frame
- Cursor changes based on plugin response

## Section 6: Performance — Virtualization and Lazy Loading

### Viewport Visibility Detection

`ContentFrameVisibility.classify()` splits all ContentFrames into three groups:

| Group                         | Rendering                    | Memory |
| ----------------------------- | ---------------------------- | ------ |
| visible (in viewport)         | Full quality at current zoom | High   |
| preload (within 500px margin) | Low-res thumbnail (0.5x)     | Medium |
| offscreen                     | Not rendered, metadata only  | Zero   |

### Lifecycle Integration

Static scene render loop calls `onMount()` for visible/preload elements and `onUnmount()` for offscreen elements. LRU eviction keeps max 20 cached canvases.

### Scroll/Zoom Throttle

`RenderThrottle` debounces re-render requests (150ms) during rapid scroll/zoom to avoid excessive PDF.js render calls.

### Performance Targets

| Metric | MVP (PNG) | Frame Architecture |
| --- | --- | --- |
| 50-page PDF import | < 30s (render all PNGs) | < 5s (metadata only) |
| Memory (50 pages) | ~400MB | ~80MB (max 20 cached) |
| Zoom clarity | Fixed resolution, blurs | Real-time re-render, always sharp |
| First render | < 2s | < 1s (visible pages only) |

## Section 7: Serialization and Persistence

ContentFrames serialize as standard ExcalidrawElements in scene JSON. No binary data in contentState — PDF files stored in backend, contentState holds references only.

### Scene Loading Compatibility

```
Load element
  ├─ type: "image" + customData.excaliread? → ImageElement render (unchanged)
  ├─ type: "contentframe" + plugin registered? → PluginRendererRegistry render
  └─ type: "contentframe" + plugin missing? → Placeholder (gray box + label)
```

### Backend

No changes needed. Scene API stores/returns JSONB transparently. Backend does not parse element types.

### Export

| Format          | ContentFrame handling                  |
| --------------- | -------------------------------------- |
| Excalidraw JSON | Serialize as-is                        |
| PNG/SVG export  | plugin.render() draws to export canvas |
| Clipboard       | Same as PNG export                     |

## Excalidraw Core Modification Checklist

| File | Change | Scope |
| --- | --- | --- |
| `packages/element/src/types.ts` | Add `ExcalidrawContentFrameElement`, add to union | Type system |
| `packages/element/src/typeChecks.ts` | Add `isContentFrameElement()` | Type guard |
| `packages/element/src/newElement.ts` | Add `newContentFrameElement()` factory | Element creation |
| `packages/element/src/renderElement.ts` | Add `case "contentframe"` → delegate to registry | Render pipeline |
| `packages/excalidraw/src/pluginRegistry.ts` | **New file** — PluginRendererRegistry | Plugin system |
| `packages/excalidraw/src/contentFrameEventRouter.ts` | **New file** — event routing | Interaction |
| `packages/excalidraw/src/contentFrameVisibility.ts` | **New file** — viewport detection | Performance |
| `packages/excalidraw/types.ts` | Add `activeContentFrameId` to AppState | State |
| `packages/excalidraw/components/App.tsx` | Add event routing + double-click Content mode | Interaction entry |
| `packages/excalidraw/renderer/staticScene.ts` | Add ContentFrame lifecycle in render loop | Render loop |

### New Packages

| Package                       | Responsibility                              |
| ----------------------------- | ------------------------------------------- |
| `packages/excalidraw-pdf`     | Upgrade existing — PDFContentPlugin         |
| `packages/excalidraw-webpage` | New — WebpageContentPlugin + iframe overlay |
| `packages/excalidraw-video`   | New — VideoContentPlugin                    |

### Unchanged

- Existing Frame / MagicFrame logic
- ImageElement rendering (old PDF scenes keep working)
- Backend API (JSON passthrough)
- Existing tools (selection, draw, text, etc.)
