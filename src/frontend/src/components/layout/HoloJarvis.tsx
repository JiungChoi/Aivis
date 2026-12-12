import { useState, useEffect, useRef, useCallback } from 'react';
import WireframeGlobe from './WireframeGlobe';
import { tokenRgb, withAlpha } from '../../utils/canvasColor';
import './holo.css';

// ── Waveform bars (canvas) ─────────────────────────────────────

const BAR_COUNT = 24;
const BAR_WIDTH = 4;
const BAR_GAP = 2;
const WAVEFORM_WIDTH = BAR_COUNT * (BAR_WIDTH + BAR_GAP) - BAR_GAP;

interface WaveformProps {
  isRecording: boolean;
  isSpeaking: boolean;
  containerWidth: number;
}

function WaveformBars({ isRecording, isSpeaking, containerWidth }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const isActive = isRecording || isSpeaking;

  const barParams = useRef(
    Array.from({ length: BAR_COUNT }, (_, i) => ({
      speed:     80 + Math.random() * 120,
      phase:     (i / BAR_COUNT) * Math.PI * 2 + Math.random() * Math.PI,
      amplitude: 0.55 + Math.random() * 0.45,
    })),
  );

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    if (!isActive) return;

    const now = Date.now();
    const barColor = tokenRgb(isRecording ? '--danger' : '--accent');
    const xStart = (W - WAVEFORM_WIDTH) / 2;

    for (let i = 0; i < BAR_COUNT; i++) {
      const p = barParams.current[i];
      const rawHeight = 4 + (Math.sin(now / p.speed + p.phase) * 0.5 + 0.5) * p.amplitude * 28;
      const barHeight = Math.max(4, rawHeight);
      const x = xStart + i * (BAR_WIDTH + BAR_GAP);
      const y = H - barHeight;

      // Flat token color (recording = danger, idle = accent); no gradient / floor glow.
      ctx.fillStyle = withAlpha(barColor, 0.85);
      ctx.beginPath();
      ctx.roundRect(x, y, BAR_WIDTH, barHeight, 2);
      ctx.fill();
    }

    rafRef.current = requestAnimationFrame(drawFrame);
  }, [isActive, isRecording]);

  useEffect(() => {
    if (isActive) {
      rafRef.current = requestAnimationFrame(drawFrame);
    } else {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [isActive, drawFrame]);

  return (
    <canvas
      ref={canvasRef}
      width={containerWidth}
      height={40}
      style={{
        display: 'block',
        opacity: isActive ? 1 : 0,
        transition: 'opacity 0.4s ease',
        pointerEvents: 'none',
      }}
    />
  );
}

// ── Speech bubble ──────────────────────────────────────────────

function AivisSpeechBubble({ text, sidebarWidth, rightAligned }: {
  text: string; sidebarWidth: number; rightAligned?: boolean;
}) {
  const [displayed, setDisplayed] = useState('');

  useEffect(() => {
    setDisplayed('');
    let i = 0;
    const id = setInterval(() => {
      i++;
      setDisplayed(text.slice(0, i));
      if (i >= text.length) clearInterval(id);
    }, 25);
    return () => clearInterval(id);
  }, [text]);

  return (
    <div style={{
      position: 'fixed',
      bottom: 410,
      ...(rightAligned ? { right: sidebarWidth + 12 } : { left: sidebarWidth + 12 }),
      zIndex: 60,
      maxWidth: 220,
      padding: '10px 13px',
      background: 'var(--bg-3)',
      border: '1px solid var(--accent-border)',
      borderRadius: 'var(--r-md)',
      boxShadow: 'var(--shadow-overlay)',
      animation: 'bubble-pop-in 0.3s ease forwards',
      pointerEvents: 'none',
    }}>
      {/* Arrow pointing toward hologram */}
      {rightAligned ? (
        <div style={{
          position: 'absolute', right: -8, top: '50%', transform: 'translateY(-50%)',
          width: 0, height: 0,
          borderTop: '7px solid transparent',
          borderBottom: '7px solid transparent',
          borderLeft: '8px solid var(--accent-border)',
        }} />
      ) : (
        <div style={{
          position: 'absolute', left: -8, top: '50%', transform: 'translateY(-50%)',
          width: 0, height: 0,
          borderTop: '7px solid transparent',
          borderBottom: '7px solid transparent',
          borderRight: '8px solid var(--accent-border)',
        }} />
      )}
      <div style={{ color: 'var(--accent-hover)', fontSize: 10, fontWeight: 700, marginBottom: 4,
        letterSpacing: 1 }}>
        AIVIS
      </div>
      <p style={{ color: 'var(--text-1)', fontSize: 11, lineHeight: 1.5, margin: 0 }}>
        {displayed}
        {displayed.length < text.length && <span style={{ color: 'var(--accent)', opacity: 0.8 }}>|</span>}
      </p>
    </div>
  );
}

// ── Main ───────────────────────────────────────────────────────

type HoloJarvisProps = {
  centerX?: number;
  scale?: number;
  bottomOffset?: number;
  sidebarWidth?: number;
  isRecording?: boolean;
  isSpeaking?: boolean;
  /** When true, renders with position:absolute inside parent instead of position:fixed */
  contained?: boolean;
};

export default function HoloJarvis({
  centerX = 28,
  scale = 0.55,
  bottomOffset = 52,
  sidebarWidth = 64,
  isRecording = false,
  isSpeaking = false,
  contained = false,
}: HoloJarvisProps) {
  const [speech, setSpeech] = useState<string | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 250, h: 160 });
  const globeContainerRef = useRef<HTMLDivElement>(null);
  const waveformContainerRef = useRef<HTMLDivElement>(null);
  const [waveformWidth, setWaveformWidth] = useState(250);

  useEffect(() => {
    let dismissTimer: ReturnType<typeof setTimeout>;
    const handler = (e: Event) => {
      const text = (e as CustomEvent<{ text: string }>).detail.text;
      setSpeech(text);
      clearTimeout(dismissTimer);
      dismissTimer = setTimeout(() => setSpeech(null), 12_000);
    };
    window.addEventListener('aivis:speech', handler);
    return () => { window.removeEventListener('aivis:speech', handler); clearTimeout(dismissTimer); };
  }, []);

  // Track globe container size
  useEffect(() => {
    const el = globeContainerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([entry]) => {
      if (entry) {
        const { width, height } = entry.contentRect;
        setContainerSize({ w: Math.max(width, 80), h: Math.max(height, 80) });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Track waveform width
  useEffect(() => {
    const el = waveformContainerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([entry]) => {
      if (entry) setWaveformWidth(entry.contentRect.width);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  if (contained) {
    return (
      <>
        {speech && <AivisSpeechBubble text={speech} sidebarWidth={sidebarWidth} rightAligned />}
        <div style={{
          position: 'absolute', inset: 0,
          display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          overflow: 'hidden', pointerEvents: 'none',
        }}>
          {/* Globe area — fills available space */}
          <div
            ref={globeContainerRef}
            style={{ flex: 1, width: '100%', overflow: 'hidden' }}
          >
            <WireframeGlobe
              w={containerSize.w}
              h={containerSize.h}
              isRecording={isRecording}
              isSpeaking={isSpeaking}
            />
          </div>

          {/* Waveform area */}
          <div
            ref={waveformContainerRef}
            style={{
              width: '100%', height: 44, flexShrink: 0,
              display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <WaveformBars isRecording={isRecording} isSpeaking={isSpeaking} containerWidth={waveformWidth} />
          </div>
        </div>
      </>
    );
  }

  // Default: fixed positioning (used by NavBar globe)
  const DW = 320 * scale;
  const DH = 320 * scale;

  return (
    <>
      {speech && <AivisSpeechBubble text={speech} sidebarWidth={sidebarWidth} />}
      <div style={{
        position: 'fixed',
        bottom: bottomOffset,
        left: centerX,
        transform: 'translateX(-50%)',
        width: DW,
        height: DH + 44,
        pointerEvents: 'none',
        zIndex: 50,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
      }}>
        <div style={{ width: DW, height: DH, flexShrink: 0, overflow: 'hidden' }}>
          <WireframeGlobe
            w={DW}
            h={DH}
            isRecording={isRecording}
            isSpeaking={isSpeaking}
          />
        </div>
        <div
          ref={waveformContainerRef}
          style={{
            width: '100%', height: 44, flexShrink: 0,
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          }}
        >
          <WaveformBars isRecording={isRecording} isSpeaking={isSpeaking} containerWidth={DW} />
        </div>
      </div>
    </>
  );
}
