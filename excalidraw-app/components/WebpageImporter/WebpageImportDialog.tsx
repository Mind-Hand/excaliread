/**
 * Webpage Import Dialog Component
 * URL input dialog for embedding webpages on canvas
 */

import React, { useState, useCallback } from "react";

import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

import { WebpageImporter } from "./WebpageImporter";

import "./WebpageImportDialog.scss";

interface WebpageImportDialogProps {
  excalidrawAPI: ExcalidrawImperativeAPI;
  onClose: () => void;
}

export const WebpageImportDialog: React.FC<WebpageImportDialogProps> = ({
  excalidrawAPI,
  onClose,
}) => {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleImport = useCallback(async () => {
    if (!url.trim()) {
      return;
    }

    // Basic URL validation
    let normalizedUrl = url.trim();
    if (
      !normalizedUrl.startsWith("http://") &&
      !normalizedUrl.startsWith("https://")
    ) {
      normalizedUrl = `https://${normalizedUrl}`;
    }

    try {
      new URL(normalizedUrl);
    } catch {
      setError("请输入有效的 URL 地址");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const importer = new WebpageImporter(excalidrawAPI);
      await importer.importWebpage(normalizedUrl, title.trim() || undefined);

      setTimeout(() => {
        onClose();
      }, 300);
    } catch (err) {
      console.error("Webpage embed error:", err);
      setError(err instanceof Error ? err.message : "嵌入失败");
    } finally {
      setIsLoading(false);
    }
  }, [url, title, excalidrawAPI, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && url.trim()) {
        handleImport();
      }
    },
    [handleImport, url],
  );

  return (
    <div className="webpage-import-dialog-overlay" onClick={onClose}>
      <div
        className="webpage-import-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="webpage-import-dialog__header">
          <h2>嵌入网页</h2>
          <button
            className="webpage-import-dialog__close"
            onClick={onClose}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="webpage-import-dialog__content">
          <div className="webpage-import-dialog__field">
            <label className="webpage-import-dialog__label">网页 URL</label>
            <input
              className="webpage-import-dialog__input"
              type="url"
              placeholder="https://example.com"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              onKeyDown={handleKeyDown}
              autoFocus
            />
          </div>

          <div className="webpage-import-dialog__field">
            <label className="webpage-import-dialog__label">
              标题{" "}
              <span className="webpage-import-dialog__optional">（可选）</span>
            </label>
            <input
              className="webpage-import-dialog__input"
              type="text"
              placeholder="自定义标题"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={handleKeyDown}
            />
          </div>

          {error && (
            <div className="webpage-import-dialog__error">⚠️ {error}</div>
          )}
        </div>

        <div className="webpage-import-dialog__footer">
          <button
            className="webpage-import-dialog__btn webpage-import-dialog__btn--secondary"
            onClick={onClose}
            disabled={isLoading}
          >
            取消
          </button>
          <button
            className="webpage-import-dialog__btn webpage-import-dialog__btn--primary"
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
