/**
 * PDF Import Dialog Component
 * Simple file upload dialog for importing PDFs
 */

import React, { useState, useCallback } from "react";
import { PDFImporter } from "./PDFImporter";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "./PDFImportDialog.scss";

interface PDFImportDialogProps {
  excalidrawAPI: ExcalidrawImperativeAPI;
  onClose: () => void;
}

export const PDFImportDialog: React.FC<PDFImportDialogProps> = ({
  excalidrawAPI,
  onClose,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string>("");

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.type !== "application/pdf") {
        setError("请选择 PDF 文件");
        return;
      }
      setSelectedFile(file);
      setError(null);
    }
  }, []);

  const handleImport = useCallback(async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setError(null);
    setProgress("正在上传 PDF...");

    try {
      const importer = new PDFImporter(excalidrawAPI);

      // Add progress tracking
      const originalImport = importer.importPDF.bind(importer);
      importer.importPDF = async (file: File) => {
        setProgress("正在处理 PDF 页面...");
        await originalImport(file);
        setProgress("导入完成!");
      };

      await importer.importPDF(selectedFile);

      // Close dialog after short delay
      setTimeout(() => {
        onClose();
      }, 500);

    } catch (err) {
      console.error("Import error:", err);
      setError(err instanceof Error ? err.message : "导入失败");
      setProgress("");
    } finally {
      setIsUploading(false);
    }
  }, [selectedFile, excalidrawAPI, onClose]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const file = e.dataTransfer.files?.[0];
    if (file) {
      if (file.type !== "application/pdf") {
        setError("请选择 PDF 文件");
        return;
      }
      setSelectedFile(file);
      setError(null);
    }
  }, []);

  return (
    <div className="pdf-import-dialog-overlay" onClick={onClose}>
      <div className="pdf-import-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="pdf-import-dialog__header">
          <h2>导入 PDF</h2>
          <button
            className="pdf-import-dialog__close"
            onClick={onClose}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="pdf-import-dialog__content">
          <div
            className={`pdf-import-dialog__dropzone ${
              selectedFile ? "has-file" : ""
            }`}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
          >
            {selectedFile ? (
              <div className="pdf-import-dialog__file-info">
                <div className="pdf-import-dialog__file-icon">📄</div>
                <div className="pdf-import-dialog__file-name">
                  {selectedFile.name}
                </div>
                <div className="pdf-import-dialog__file-size">
                  {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                </div>
              </div>
            ) : (
              <>
                <div className="pdf-import-dialog__upload-icon">📁</div>
                <p>拖拽 PDF 文件到这里</p>
                <p className="pdf-import-dialog__or">或</p>
                <label className="pdf-import-dialog__browse-btn">
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={handleFileSelect}
                    style={{ display: "none" }}
                  />
                  浏览文件
                </label>
              </>
            )}
          </div>

          {progress && (
            <div className="pdf-import-dialog__progress">
              {progress}
            </div>
          )}

          {error && (
            <div className="pdf-import-dialog__error">
              ⚠️ {error}
            </div>
          )}
        </div>

        <div className="pdf-import-dialog__footer">
          <button
            className="pdf-import-dialog__btn pdf-import-dialog__btn--secondary"
            onClick={onClose}
            disabled={isUploading}
          >
            取消
          </button>
          <button
            className="pdf-import-dialog__btn pdf-import-dialog__btn--primary"
            onClick={handleImport}
            disabled={!selectedFile || isUploading}
          >
            {isUploading ? "导入中..." : "导入"}
          </button>
        </div>
      </div>
    </div>
  );
};
