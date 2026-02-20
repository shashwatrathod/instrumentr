"use client";

import { useEffect, useRef } from "react";

interface WaveformCanvasProps {
  peaks: number[]; // normalised 0–1 amplitudes, one per bar
  color: string;
  progress: number; // 0–1
  onSeek: (progress: number) => void;
  dimmed: boolean;
}

function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export default function WaveformCanvas({
  peaks,
  color,
  progress,
  onSeek,
  dimmed,
}: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      if (peaks.length === 0) {
        // Loading shimmer — subtle flat bars
        const NUM_PLACEHOLDER = 140;
        const BAR_W = W / NUM_PLACEHOLDER;
        for (let i = 0; i < NUM_PLACEHOLDER; i++) {
          const x = i * BAR_W;
          ctx.fillStyle = hexToRgba(color, 0.12);
          const bw = Math.max(1.5, BAR_W - 1.5);
          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(x, H / 2 - 3, bw, 6, 2);
          } else {
            ctx.rect(x, H / 2 - 3, bw, 6);
          }
          ctx.fill();
        }
        rafRef.current = requestAnimationFrame(draw);
        return;
      }

      const BAR_W = W / peaks.length;
      const midY = H / 2;
      const playedX = progress * W;

      peaks.forEach((peak, i) => {
        const x = i * BAR_W;
        const barH = Math.max(3, peak * H * 0.88);
        const isPlayed = x < playedX;

        ctx.fillStyle = hexToRgba(color, isPlayed ? 0.9 : 0.22);
        const bw = Math.max(1.5, BAR_W - 1.5);
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(x, midY - barH / 2, bw, barH, 2);
        } else {
          ctx.rect(x, midY - barH / 2, bw, barH);
        }
        ctx.fill();
      });

      // Playhead line
      if (progress > 0.002 && progress < 0.998) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
        ctx.fillRect(playedX - 1, 0, 2, H);

        ctx.beginPath();
        ctx.arc(playedX, 0, 4, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
        ctx.fill();
      }

      rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafRef.current);
  }, [color, progress, peaks]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const p = (e.clientX - rect.left) / rect.width;
    onSeek(Math.max(0, Math.min(1, p)));
  };

  return (
    <canvas
      ref={canvasRef}
      width={1120}
      height={72}
      onClick={handleClick}
      style={{
        width: "100%",
        height: "56px",
        cursor: "pointer",
        borderRadius: "6px",
        opacity: dimmed ? 0.18 : 1,
        transition: "opacity 0.25s ease",
        display: "block",
      }}
    />
  );
}
