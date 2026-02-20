"use client";

import { useState, useRef } from "react";
import { UploadCloud, Music } from "lucide-react";
import styles from "./UploadArea.module.css";

interface UploadAreaProps {
  onUpload: (file: File) => void;
  isProcessing: boolean;
}

export default function UploadArea({ onUpload, isProcessing }: UploadAreaProps) {
  const [isDragActive, setIsDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(false);
    if (e.dataTransfer.files?.[0]) handleFileSelection(e.dataTransfer.files[0]);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) handleFileSelection(e.target.files[0]);
  };

  const handleFileSelection = (file: File) => {
    if (
      file.type.startsWith("audio/") ||
      file.name.endsWith(".wav") ||
      file.name.endsWith(".mp3") ||
      file.name.endsWith(".flac") ||
      file.name.endsWith(".aif") ||
      file.name.endsWith(".aiff")
    ) {
      setSelectedFile(file);
    } else {
      alert("Please upload an audio file (.mp3, .wav, .flac, .aif)");
    }
  };

  return (
    <div className={styles.container}>
      <div
        className={`${styles.dropzone} ${isDragActive ? styles.active : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        aria-label="Upload audio file"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
      >
        <input
          type="file"
          ref={fileInputRef}
          style={{ display: "none" }}
          accept="audio/*"
          onChange={handleFileChange}
        />

        <div className={styles.iconWrapper}>
          {selectedFile ? (
            <Music className={styles.icon} />
          ) : (
            <UploadCloud className={styles.icon} />
          )}
        </div>

        <h3 className={styles.title}>
          {selectedFile ? "Ready to Separate" : "Drop your track here"}
        </h3>
        <p className={styles.subtitle}>
          {selectedFile
            ? 'Click "Process Track" below to begin AI separation'
            : "or click to browse. Supports MP3, WAV, FLAC, AIFF"}
        </p>

        {selectedFile && (
          <span className={styles.fileInfo}>
            <span className={styles.fileDot} />
            {selectedFile.name}
          </span>
        )}
      </div>

      <div className={styles.processRow}>
        <button
          className="btn-primary"
          disabled={!selectedFile || isProcessing}
          onClick={(e) => {
            e.stopPropagation();
            if (selectedFile) onUpload(selectedFile);
          }}
        >
          {isProcessing ? (
            <>
              <div className="loader" />
              Separating stems…
            </>
          ) : (
            "Process Track"
          )}
        </button>
        {!selectedFile && (
          <p className={styles.supportedFormats}>
            MP3 · WAV · FLAC · AIFF
          </p>
        )}
      </div>
    </div>
  );
}
