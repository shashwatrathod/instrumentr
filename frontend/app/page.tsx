"use client";

import { useState, useEffect } from "react";
import UploadArea from "@/components/UploadArea";
import MultiTrackPlayer from "@/components/MultiTrackPlayer";

const API_URL = "http://localhost:8000";

const STEMS = [
  { label: "Vocals", color: "#60a5fa" },
  { label: "Drums", color: "#fb923c" },
  { label: "Bass", color: "#c084fc" },
  { label: "Other", color: "#4ade80" },
];

export default function Home() {
  const [isProcessing, setIsProcessing] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [stemsReady, setStemsReady] = useState(false);

  const handleUpload = async (file: File) => {
    setIsProcessing(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(`${API_URL}/upload`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      setTaskId(data.task_id);
    } catch (err) {
      console.error(err);
      alert("Failed to upload file. Make sure the FastAPI backend is running.");
      setIsProcessing(false);
    }
  };

  useEffect(() => {
    let interval: NodeJS.Timeout;

    const checkStatus = async () => {
      if (!taskId) return;
      try {
        const res = await fetch(`${API_URL}/status/${taskId}`);
        const data = await res.json();
        if (data.status === "completed") {
          setIsProcessing(false);
          setStemsReady(true);
        } else if (data.status === "failed") {
          setIsProcessing(false);
          alert("Audio processing failed.");
        }
      } catch (err) {
        console.error("Status check failed", err);
      }
    };

    if (taskId && !stemsReady && isProcessing) {
      interval = setInterval(checkStatus, 3000);
    }

    return () => clearInterval(interval);
  }, [taskId, isProcessing, stemsReady]);

  const tracks =
    stemsReady && taskId
      ? [
          { name: "vocals", url: `${API_URL}/download/${taskId}/vocals` },
          { name: "drums", url: `${API_URL}/download/${taskId}/drums` },
          { name: "bass", url: `${API_URL}/download/${taskId}/bass` },
          { name: "other", url: `${API_URL}/download/${taskId}/other` },
        ]
      : [];

  return (
    <>
      <main className="pageMain">
        {/* ── Header / Brand ── */}
        <header className="pageHeader">
          {/* Animated logo mark — 4 bars, one per stem colour */}
          <div className="logoMark" aria-hidden="true">
            {STEMS.map((s, i) => (
              <span
                key={s.label}
                className="logoBar"
                style={
                  {
                    background: s.color,
                    "--delay": `${i * 80}ms`,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          {/* Brand wordmark */}
          <h1 className="brandName gradient-text">Intrumentr</h1>

          {/* Tag line */}
          <p className="tagline">Unmix any song into its stems.</p>

          {/* Stem identity chips */}
          <div className="stemChips" aria-label="Separated stems">
            {STEMS.map((s) => (
              <span
                key={s.label}
                className="stemChip"
                style={
                  {
                    "--chip-color": s.color,
                  } as React.CSSProperties
                }
              >
                <span className="stemDot" />
                {s.label}
              </span>
            ))}
          </div>
        </header>

        {/* ── Content ── */}
        {!stemsReady ? (
          <section className="uploadSection animate-in">
            <UploadArea onUpload={handleUpload} isProcessing={isProcessing} />
          </section>
        ) : (
          <section className="playerSection animate-in">
            <div className="successBadge">
              <span className="successDot" />
              Separation complete
            </div>
            <p className="playerHint">
              Solo, mute, adjust volume, or download each stem individually.
              Click any waveform to seek.
            </p>
            <MultiTrackPlayer tracks={tracks} />
            <div className="restartRow">
              <button
                className="btn-ghost"
                onClick={() => {
                  setStemsReady(false);
                  setTaskId(null);
                  setIsProcessing(false);
                }}
              >
                ← Separate another track
              </button>
            </div>
          </section>
        )}
      </main>

      {/* ── Footer ── */}
      <footer className="pageFooter">
        <span>
          Powered by{" "}
          <a
            href="https://github.com/facebookresearch/demucs"
            target="_blank"
            rel="noopener noreferrer"
            className="footerLink"
          >
            Demucs
          </a>{" "}
          · Meta AI Research
        </span>
        <span className="footerDivider" />
        <span>Source separation at 44.1 kHz</span>
      </footer>

      <style>{`
        /* ─── Page Shell ─────────────────────────────────────────────────── */
        .pageMain {
          padding: 80px 24px 64px;
          width: 100%;
          max-width: 980px;
          margin: 0 auto;
          flex: 1;
        }

        /* ─── Header ─────────────────────────────────────────────────────── */
        .pageHeader {
          text-align: center;
          margin-bottom: 60px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 0;
        }

        /* Logo mark — animated EQ bars */
        .logoMark {
          display: flex;
          align-items: flex-end;
          justify-content: center;
          gap: 5px;
          height: 36px;
          margin-bottom: 20px;
        }

        .logoBar {
          display: block;
          width: 6px;
          border-radius: 3px;
          transform-origin: bottom center;
          animation: barGrow 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
          animation-delay: var(--delay, 0ms);
          opacity: 0.92;
          /* Heights: vocals 68%, drums 100%, bass 82%, other 52% */
        }

        .logoBar:nth-child(1) { height: 68%; }
        .logoBar:nth-child(2) { height: 100%; }
        .logoBar:nth-child(3) { height: 82%; }
        .logoBar:nth-child(4) { height: 52%; }

        /* Brand wordmark */
        .brandName {
          font-family: var(--font-display);
          font-size: clamp(2.5rem, 5vw, 3.4rem);
          font-weight: 700;
          letter-spacing: -0.03em;
          line-height: 1.05;
          margin-bottom: 14px;
        }

        /* Tag line */
        .tagline {
          font-size: clamp(0.95rem, 2vw, 1.1rem);
          color: var(--text-muted);
          font-weight: 400;
          letter-spacing: 0.005em;
          line-height: 1.5;
          margin-bottom: 22px;
        }

        /* Stem chips row */
        .stemChips {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          justify-content: center;
        }

        .stemChip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 12px;
          border-radius: 20px;
          font-size: var(--text-xs);
          font-weight: 600;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--chip-color);
          background: color-mix(in srgb, var(--chip-color) 10%, transparent);
          border: 1px solid color-mix(in srgb, var(--chip-color) 28%, transparent);
          transition: background 0.2s;
        }

        .stemDot {
          width: 5px;
          height: 5px;
          border-radius: 50%;
          background: var(--chip-color);
          flex-shrink: 0;
        }

        /* ─── Upload Section ──────────────────────────────────────────────── */
        .uploadSection {
          max-width: 620px;
          margin: 0 auto;
        }

        /* ─── Player Section ──────────────────────────────────────────────── */
        .playerSection {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .successBadge {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          background: rgba(34, 197, 94, 0.09);
          border: 1px solid rgba(34, 197, 94, 0.22);
          color: #86efac;
          font-size: var(--text-xs);
          font-weight: 700;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          padding: 5px 13px;
          border-radius: 20px;
          align-self: flex-start;
        }

        .successDot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #4ade80;
          box-shadow: 0 0 8px #4ade80;
          flex-shrink: 0;
          animation: pulse 2s ease infinite;
        }

        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.55; }
        }

        .playerHint {
          color: var(--text-muted);
          font-size: var(--text-sm);
          line-height: 1.55;
          margin-bottom: 4px;
        }

        .restartRow {
          margin-top: 24px;
          display: flex;
          justify-content: center;
        }

        /* ─── Footer ──────────────────────────────────────────────────────── */
        .pageFooter {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 14px;
          padding: 20px 24px 28px;
          font-size: var(--text-xs);
          color: var(--text-subtle);
          letter-spacing: 0.02em;
        }

        .footerDivider {
          width: 3px;
          height: 3px;
          border-radius: 50%;
          background: var(--text-subtle);
          flex-shrink: 0;
        }

        .footerLink {
          color: var(--text-muted);
          text-decoration: underline;
          text-decoration-color: transparent;
          text-underline-offset: 2px;
          transition: color 0.2s, text-decoration-color 0.2s;
        }

        .footerLink:hover {
          color: var(--text-main);
          text-decoration-color: var(--text-muted);
        }
      `}</style>
    </>
  );
}
