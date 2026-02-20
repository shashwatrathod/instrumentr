"use client";

import { useEffect, useRef } from "react";

interface WaveformCanvasProps {
  trackName: string;
  color: string;
  progress: number; // 0–1
  onSeek: (progress: number) => void;
  dimmed: boolean;
}

// Seeded PRNG (mulberry32)
function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nameToSeed(name: string): number {
  return name
    .split("")
    .reduce((acc, c) => ((acc << 5) - acc + c.charCodeAt(0)) | 0, 0);
}

function generatePeaks(trackName: string, numBars: number): number[] {
  const rand = mulberry32(nameToSeed(trackName));
  const peaks: number[] = [];
  for (let i = 0; i < numBars; i++) {
    const t = i / numBars;
    const envelope = Math.pow(Math.sin(t * Math.PI), 0.6) * 0.65 + 0.35;
    const noise = rand();
    // Add a second layer of slower variation
    const slow = 0.5 + 0.5 * Math.sin(t * Math.PI * 4 + rand() * 2);
    peaks.push(envelope * (0.25 + 0.75 * noise) * (0.7 + 0.3 * slow));
  }
  return peaks;
}

function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

const NUM_BARS = 140;

export default function WaveformCanvas({
  trackName,
  color,
  progress,
  onSeek,
  dimmed,
}: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const peaksRef = useRef<number[]>([]);
  const rafRef = useRef<number>(0);

  // Generate peaks once per trackName
  useEffect(() => {
    peaksRef.current = generatePeaks(trackName, NUM_BARS);
  }, [trackName]);

  // Draw loop — runs on every animation frame
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      const peaks = peaksRef.current;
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

        // Playhead glow circle at top
        ctx.beginPath();
        ctx.arc(playedX, 0, 4, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
        ctx.fill();
      }

      rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafRef.current);
  }, [color, progress]);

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
