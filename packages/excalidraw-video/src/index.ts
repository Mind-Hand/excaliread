/**
 * @excaliread/excalidraw-video
 * Video embedding plugin for Excaliread ContentFrame architecture
 */

export {
  VideoContentPlugin,
  setVideoRenderCallback,
  isYouTubeUrl,
  extractYouTubeVideoId,
  isBilibiliUrl,
  extractBilibiliBvid,
  extractBilibiliPage,
} from "./VideoContentPlugin";
export type { VideoContentState } from "./VideoContentPlugin";
