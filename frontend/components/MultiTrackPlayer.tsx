"use client";

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import {
  Play,
  Pause,
  Download,
  Mic2,
  Disc,
  Music,
  Layers,
  Volume2,
  VolumeX,
} from "lucide-react";
import WaveformCanvas from "./WaveformCanvas";
import styles from "./MultiTrackPlayer.module.css";

const NUM_BARS = 140;

function computePeaks(audioBuffer: AudioBuffer): number[] {
  // Mix down all channels to mono, then sample peak amplitudes per bar
  const numChannels = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;
  const blockSize = Math.max(1, Math.floor(length / NUM_BARS));
  const peaks: number[] = [];

  for (let i = 0; i < NUM_BARS; i++) {
    const start = i * blockSize;
    const end = Math.min(start + blockSize, length);
    let max = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let j = start; j < end; j++) {
        const abs = Math.abs(data[j]);
        if (abs > max) max = abs;
      }
    }
    peaks.push(max);
  }

  // Normalise so the loudest bar reaches 1.0
  const maxPeak = Math.max(...peaks, 1e-6);
  return peaks.map((p) => p / maxPeak);
}

interface Track {
  name: string;
  url: string;
}

interface MultiTrackPlayerProps {
  tracks: Track[];
}

interface TrackMeta {
  color: string;
  label: string;
  icon: ReactNode;
  gradient: string;
}

const TRACK_META: Record<string, TrackMeta> = {
  vocals: {
    color: "#60a5fa",
    label: "Vocals",
    icon: <Mic2 size={16} />,
    gradient: "linear-gradient(135deg, #3b82f6, #06b6d4)",
  },
  drums: {
    color: "#fb923c",
    label: "Drums",
    icon: <Disc size={16} />,
    gradient: "linear-gradient(135deg, #f97316, #ef4444)",
  },
  bass: {
    color: "#c084fc",
    label: "Bass",
    icon: <Music size={16} />,
    gradient: "linear-gradient(135deg, #a855f7, #8b5cf6)",
  },
  other: {
    color: "#4ade80",
    label: "Other",
    icon: <Layers size={16} />,
    gradient: "linear-gradient(135deg, #22c55e, #10b981)",
  },
};

function formatTime(sec: number): string {
  if (!isFinite(sec) || isNaN(sec)) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function MultiTrackPlayer({ tracks }: MultiTrackPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const [mutes, setMutes] = useState<Record<string, boolean>>({});
  const [solos, setSolos] = useState<Record<string, boolean>>({});
  const [audioEls, setAudioEls] = useState<Record<string, HTMLAudioElement>>(
    {}
  );
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [peaks, setPeaks] = useState<Record<string, number[]>>({});

  const audioRefs = useRef<Record<string, HTMLAudioElement>>({});

  // Initialise per-track state when tracks list changes
  useEffect(() => {
    const vols: Record<string, number> = {};
    const mts: Record<string, boolean> = {};
    const sls: Record<string, boolean> = {};
    tracks.forEach(({ name }) => {
      vols[name] = 1;
      mts[name] = false;
      sls[name] = false;
    });
    setVolumes(vols);
    setMutes(mts);
    setSolos(sls);
  }, [tracks]);

  // Fetch each stem once → blob URL for playback/download + real peaks for waveform
  useEffect(() => {
    if (tracks.length === 0) return;

    const ac = new AudioContext();
    const objectUrls: string[] = [];
    let cancelled = false;

    Promise.all(
      tracks.map(async ({ name, url }) => {
        const res = await fetch(url);
        const arrayBuffer = await res.arrayBuffer();
        const blob = new Blob([arrayBuffer], { type: "audio/wav" });
        const blobUrl = URL.createObjectURL(blob);
        objectUrls.push(blobUrl);

        // Decode a copy of the buffer (decodeAudioData consumes the buffer)
        const stemPeaks = await ac
          .decodeAudioData(arrayBuffer.slice(0))
          .then(computePeaks)
          .catch(() => [] as number[]);

        return { name, blobUrl, stemPeaks };
      })
    ).then((results) => {
      if (cancelled) return;
      const newBlobUrls: Record<string, string> = {};
      const newPeaks: Record<string, number[]> = {};
      results.forEach(({ name, blobUrl, stemPeaks }) => {
        newBlobUrls[name] = blobUrl;
        newPeaks[name] = stemPeaks;
      });
      setBlobUrls(newBlobUrls);
      setPeaks(newPeaks);
    });

    return () => {
      cancelled = true;
      ac.close();
      objectUrls.forEach(URL.revokeObjectURL);
    };
  }, [tracks]);

  // Sync volume / mute / solo to audio elements
  useEffect(() => {
    const anySoloed = Object.values(solos).some(Boolean);
    tracks.forEach(({ name }) => {
      const el = audioRefs.current[name];
      if (!el) return;
      el.volume = volumes[name] ?? 1;
      el.muted = anySoloed ? !solos[name] : (mutes[name] ?? false);
    });
  }, [volumes, mutes, solos, tracks]);

  const masterName = tracks[0]?.name;

  const attachRef = useCallback(
    (el: HTMLAudioElement | null, name: string) => {
      if (!el) return;
      audioRefs.current[name] = el;
      setAudioEls((prev) => {
        if (prev[name] === el) return prev;
        return { ...prev, [name]: el };
      });

      if (name === masterName) {
        el.ontimeupdate = () => setCurrentTime(el.currentTime);
        el.onloadedmetadata = () => setDuration(el.duration);
        el.onended = () => {
          setIsPlaying(false);
          setCurrentTime(0);
          Object.values(audioRefs.current).forEach((a) => {
            a.currentTime = 0;
          });
        };
      }
    },
    [masterName]
  );

  const togglePlay = () => {
    if (isPlaying) {
      Object.values(audioRefs.current).forEach((a) => a.pause());
      setIsPlaying(false);
    } else {
      Object.values(audioRefs.current).forEach((a) =>
        a.play().catch((e) => console.warn(e))
      );
      setIsPlaying(true);
    }
  };

  const seekAll = useCallback((progress: number) => {
    const time = progress * (audioRefs.current[Object.keys(audioRefs.current)[0]]?.duration ?? 0);
    Object.values(audioRefs.current).forEach((a) => {
      a.currentTime = time;
    });
    setCurrentTime(time);
  }, []);

  const seekToTime = useCallback((time: number) => {
    Object.values(audioRefs.current).forEach((a) => {
      a.currentTime = time;
    });
    setCurrentTime(time);
  }, []);

  const handleDownload = (name: string) => {
    const blobUrl = blobUrls[name];
    if (!blobUrl) return;
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = `${name}.wav`;
    a.click();
  };

  const progress = duration > 0 ? currentTime / duration : 0;
  const anySoloed = Object.values(solos).some(Boolean);

  return (
    <div className={styles.container}>
      {/* ── Transport Controls ── */}
      <div className={`${styles.transport} glass-panel`}>
        <button
          className={styles.playBtn}
          onClick={togglePlay}
          aria-label={isPlaying ? "Pause" : "Play"}
        >
          {isPlaying ? (
            <Pause size={22} fill="white" strokeWidth={0} />
          ) : (
            <Play size={22} fill="white" strokeWidth={0} />
          )}
        </button>

        <span className={styles.timeDisplay}>{formatTime(currentTime)}</span>

        <div className={styles.seekBarWrapper}>
          <input
            type="range"
            className={styles.seekBar}
            min={0}
            max={duration || 100}
            step={0.05}
            value={currentTime}
            onChange={(e) => seekToTime(parseFloat(e.target.value))}
            style={{
              background: `linear-gradient(to right, #60a5fa ${progress * 100}%, rgba(255,255,255,0.1) ${progress * 100}%)`,
            }}
          />
        </div>

        <span className={styles.timeDisplay}>{formatTime(duration)}</span>
      </div>

      {/* ── Track Cards ── */}
      <div className={styles.trackList}>
        {tracks.map((track) => {
          const meta: TrackMeta = TRACK_META[track.name] ?? {
            color: "#94a3b8",
            label: track.name,
            icon: <Music size={16} />,
            gradient: "linear-gradient(135deg, #64748b, #475569)",
          };

          const isMuted = mutes[track.name] ?? false;
          const isSoloed = solos[track.name] ?? false;
          const isDimmed = anySoloed && !isSoloed;
          const vol = volumes[track.name] ?? 1;
          return (
            <div
              key={track.name}
              className={`${styles.track} glass-panel`}
              style={
                { "--track-color": meta.color } as React.CSSProperties
              }
            >
              {/* Hidden audio element — uses blob URL once fetched */}
              {blobUrls[track.name] && (
                <audio
                  ref={(el) => attachRef(el, track.name)}
                  src={blobUrls[track.name]}
                  preload="auto"
                />
              )}

              {/* Track Header Row */}
              <div className={styles.trackHeader}>
                <div
                  className={styles.trackLabel}
                  style={{ color: meta.color }}
                >
                  <span
                    className={styles.trackIconBadge}
                    style={{ background: meta.gradient }}
                  >
                    {meta.icon}
                  </span>
                  <span>{meta.label}</span>
                </div>

                <div className={styles.trackActions}>
                  <button
                    className={`${styles.chipBtn} ${isMuted ? styles.activeMute : ""}`}
                    onClick={() =>
                      setMutes((p) => ({ ...p, [track.name]: !p[track.name] }))
                    }
                    title="Mute"
                  >
                    M
                  </button>
                  <button
                    className={`${styles.chipBtn} ${isSoloed ? styles.activeSolo : ""}`}
                    onClick={() =>
                      setSolos((p) => ({ ...p, [track.name]: !p[track.name] }))
                    }
                    title="Solo"
                  >
                    S
                  </button>
                  <button
                    className={styles.downloadBtn}
                    onClick={() => handleDownload(track.name)}
                    title={`Download ${meta.label}`}
                    disabled={!blobUrls[track.name]}
                  >
                    <Download size={14} />
                  </button>
                </div>
              </div>

              {/* Waveform */}
              <div className={styles.waveformWrapper}>
                <WaveformCanvas
                  peaks={peaks[track.name] ?? []}
                  color={meta.color}
                  progress={progress}
                  onSeek={seekAll}
                  dimmed={isDimmed || isMuted}
                />
              </div>

              {/* Volume Row */}
              <div className={styles.volumeRow}>
                <span className={styles.volumeIcon}>
                  {vol === 0 || isMuted ? (
                    <VolumeX size={15} color="var(--text-muted)" />
                  ) : (
                    <Volume2 size={15} color={meta.color} />
                  )}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={vol}
                  className={styles.volumeSlider}
                  style={{
                    background: `linear-gradient(to right, ${meta.color} ${vol * 100}%, rgba(255,255,255,0.1) ${vol * 100}%)`,
                  }}
                  onChange={(e) =>
                    setVolumes((p) => ({
                      ...p,
                      [track.name]: parseFloat(e.target.value),
                    }))
                  }
                />
                <span className={styles.volValue}>{Math.round(vol * 100)}%</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
