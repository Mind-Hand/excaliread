/**
 * Video Import Service
 * Handles video URL input and conversion to Excalidraw ContentFrame elements.
 *
 * Uses the Frame Plugin Architecture: each video becomes a "contentframe" element
 * rendered dynamically by VideoContentPlugin via HTMLVideoElement (direct URLs)
 * or iframe overlay (YouTube).
 *
 * YouTube videos get their title fetched via oEmbed API.
 * Direct video URLs (MP4, WebM, OGG) do not display a title.
 */

import { newContentFrameElement } from "@excaliread/element";

import {
  isYouTubeUrl,
  extractYouTubeVideoId,
} from "@excaliread/excalidraw-video";

import type { VideoContentState } from "@excaliread/excalidraw-video";
import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

/** Default size for video frames on canvas */
const DEFAULT_VIDEO_WIDTH = 640;
const DEFAULT_VIDEO_HEIGHT = 396; // 640 * 9/16 + 36 (control bar)
const DEFAULT_YOUTUBE_HEIGHT = 428; // 640 * 9/16 + 36 (control bar) + 32 (title bar)

const BACKEND_URL =
  (import.meta as any).env?.VITE_APP_BACKEND_URL || "http://localhost:8000";

/**
 * Fetch YouTube video title via YouTube oEmbed API.
 * Returns null if fetch fails.
 */
async function fetchYouTubeTitle(url: string): Promise<string | null> {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      url,
    )}&format=json`;
    const response = await fetch(oembedUrl);
    if (!response.ok) {
      return null;
    }
    const data = await response.json();
    return data.title || null;
  } catch {
    return null;
  }
}

export class VideoImporter {
  constructor(private excalidrawAPI: ExcalidrawImperativeAPI) {}

  /**
   * Embed a video URL using the ContentFrame plugin architecture.
   * 1. Detect if URL is YouTube or direct video
   * 2. For YouTube: fetch title via oEmbed, extract video ID
   * 3. Create ContentFrame element with contentType "video"
   * 4. Insert into canvas
   * 5. Save video record to backend
   */
  async importVideo(url: string): Promise<void> {
    try {
      console.log("[VideoImporter] importVideo called with URL:", url);
      const isYT = isYouTubeUrl(url);
      console.log("[VideoImporter] isYouTube:", isYT);
      let title: string | undefined;
      let youtubeVideoId: string | undefined;

      if (isYT) {
        youtubeVideoId = extractYouTubeVideoId(url) || undefined;
        if (!youtubeVideoId) {
          throw new Error("无法解析 YouTube 视频 ID");
        }
        // Fetch YouTube title
        const fetchedTitle = await fetchYouTubeTitle(url);
        title = fetchedTitle || undefined;
      }

      const contentState: VideoContentState = {
        url,
        currentTime: 0,
        isPlaying: false,
        volume: 1,
        muted: isYT, // YouTube iframes manage their own audio; direct videos should have audio enabled
        isYouTube: isYT,
        youtubeVideoId,
        title,
      };

      console.log("[VideoImporter] contentState:", JSON.stringify(contentState, null, 2));

      const element = newContentFrameElement({
        x: 100,
        y: 100,
        width: DEFAULT_VIDEO_WIDTH,
        height: isYT ? DEFAULT_YOUTUBE_HEIGHT : DEFAULT_VIDEO_HEIGHT,
        name: title || "Video",
        contentType: "video",
        contentSource: url,
        contentState: contentState as unknown as Record<string, unknown>,
      });

      console.log("[VideoImporter] element created:", element.id, "contentType:", element.contentType,
        "contentState:", JSON.stringify(element.contentState));

      const currentElements = this.excalidrawAPI.getSceneElements();
      this.excalidrawAPI.updateScene({
        elements: [...currentElements, element],
      });

      // Save video record to backend (fire-and-forget)
      this.saveVideoToBackend(url, title, isYT, youtubeVideoId).catch((err) => {
        console.warn("Failed to save video to backend:", err);
      });
    } catch (error) {
      console.error("Failed to embed video:", error);
      throw error;
    }
  }

  private async saveVideoToBackend(
    url: string,
    title: string | undefined,
    isYouTube: boolean,
    youtubeVideoId: string | undefined,
  ): Promise<void> {
    const response = await fetch(`${BACKEND_URL}/api/videos/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        title: title || null,
        is_youtube: isYouTube,
        youtube_video_id: youtubeVideoId || null,
      }),
    });
    if (!response.ok) {
      console.warn("Backend save video returned:", response.status);
    }
  }
}
