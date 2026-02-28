/**
 * Video Import Dialog Component
 * URL input dialog for embedding videos on canvas
 */

import React, { useState, useCallback } from "react";

import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

import { VideoImporter } from "./VideoImporter";

import "./VideoImportDialog.scss";

interface VideoImportDialogProps {
  excalidrawAPI: ExcalidrawImperativeAPI;
  onClose: () => void;
}

export const VideoImportDialog: React.FC<VideoImportDialogProps> = ({
  excalidrawAPI,
  onClose,
}) => {
  const [url, setUrl] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleImport = useCallback(async () => {
    if (!url.trim()) {
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const importer = new VideoImporter(excalidrawAPI);
      await importer.importVideo(url.trim());

      setTimeout(() => {
        onClose();
      }, 300);
    } catch (err) {
      console.error("Video embed error:", err);
      setError(err instanceof Error ? err.message : "嵌入失败");
    } finally {
      setIsLoading(false);
    }
  }, [url, excalidrawAPI, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && url.trim()) {
        handleImport();
      }
    },
    [handleImport, url],
  );

  return (
    <div className="video-import-dialog-overlay" onClick={onClose}>
      <div className="video-import-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="video-import-dialog__header">
          <h2>嵌入视频</h2>
          <button
            className="video-import-dialog__close"
            onClick={onClose}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="video-import-dialog__content">
          <div className="video-import-dialog__field">
            <label className="video-import-dialog__label">视频 URL</label>
            <input
              className="video-import-dialog__input"
              type="url"
              placeholder="https://www.youtube.com/watch?v=... 或 https://www.bilibili.com/video/BV... 或直链地址"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              onKeyDown={handleKeyDown}
              autoFocus
            />
            <p className="video-import-dialog__hint">
              支持 YouTube、Bilibili 链接及 MP4、WebM、OGG 等格式的直链地址
            </p>
          </div>

          {error && (
            <div className="video-import-dialog__error">⚠️ {error}</div>
          )}
        </div>

        <div className="video-import-dialog__footer">
          <button
            className="video-import-dialog__btn video-import-dialog__btn--secondary"
            onClick={onClose}
            disabled={isLoading}
          >
            取消
          </button>
          <button
            className="video-import-dialog__btn video-import-dialog__btn--primary"
            onClick={handleImport}
            disabled={!url.trim() || isLoading}
          >
            {isLoading ? "嵌入中..." : "嵌入"}
          </button>
        </div>
      </div>
    </div>
  );
};
