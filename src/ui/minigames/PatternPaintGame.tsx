import { useCallback, useEffect, useRef, useState } from 'react';
import { useSettingsStore } from '../../store/settingsStore';
import type { MinigameProps, MinigameResult } from './types';

const CANVAS_SIZE = 420;
const BRUSH_RADIUS = 5;
const TARGET_COVERAGE = 80; // min. % pokrycia linii szablonu
const MIN_PRECISION = 65; // min. % czystości (brak wyjeżdżania poza wzór)
const ROUND_SECONDS = 35;

const TATTOO_PATTERNS = [
  { id: '1', label: 'Wzór #1' },
  { id: '2', label: 'Wzór #2' },
  { id: '3', label: 'Wzór #3' },
  { id: '4', label: 'Wzór #4' },
  { id: '5', label: 'Wzór #5' },
  { id: '6', label: 'Wzór #6' },
  { id: '7', label: 'Wzór #7' },
];

interface MaskData {
  stencilMask: Uint8Array;
  toleranceMask: Uint8Array;
  coveredMask: Uint8Array;
  playerMask: Uint8Array;
  totalStencilPixels: number;
  stencilCanvas: HTMLCanvasElement;
}

function stampCircle(
  mask: Uint8Array,
  cx: number,
  cy: number,
  radius: number
): void {
  const r2 = radius * radius;
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(CANVAS_SIZE - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(CANVAS_SIZE - 1, Math.ceil(cy + radius));

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    const rowOffset = y * CANVAS_SIZE;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) {
        mask[rowOffset + x] = 1;
      }
    }
  }
}

function buildMaskFromImage(img: HTMLImageElement): MaskData {
  const off = document.createElement('canvas');
  off.width = CANVAS_SIZE;
  off.height = CANVAS_SIZE;
  const ctx = off.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

  const pad = 24;
  const avail = CANVAS_SIZE - pad * 2;
  const scale = Math.min(avail / img.width, avail / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = (CANVAS_SIZE - dw) / 2;
  const dy = (CANVAS_SIZE - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);

  const imgData = ctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  const data = imgData.data;

  const totalPixels = CANVAS_SIZE * CANVAS_SIZE;
  const stencilMask = new Uint8Array(totalPixels);
  const toleranceMask = new Uint8Array(totalPixels);
  const coveredMask = new Uint8Array(totalPixels);
  const playerMask = new Uint8Array(totalPixels);

  const stencilCanvas = document.createElement('canvas');
  stencilCanvas.width = CANVAS_SIZE;
  stencilCanvas.height = CANVAS_SIZE;
  const sCtx = stencilCanvas.getContext('2d')!;
  const sImg = sCtx.createImageData(CANVAS_SIZE, CANVAS_SIZE);

  let totalStencilPixels = 0;

  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    const brightness = (data[p] + data[p + 1] + data[p + 2]) / 3;
    if (brightness < 210) {
      stencilMask[i] = 1;
      totalStencilPixels++;

      const darkness = Math.min(1, (210 - brightness) / 180);
      sImg.data[p] = 79;
      sImg.data[p + 1] = 70;
      sImg.data[p + 2] = 229;
      sImg.data[p + 3] = Math.round(135 * darkness);
    }
  }
  sCtx.putImageData(sImg, 0, 0);

  for (let y = 0; y < CANVAS_SIZE; y += 2) {
    for (let x = 0; x < CANVAS_SIZE; x += 2) {
      if (stencilMask[y * CANVAS_SIZE + x] === 1) {
        stampCircle(toleranceMask, x, y, 9);
      }
    }
  }

  return {
    stencilMask,
    toleranceMask,
    coveredMask,
    playerMask,
    totalStencilPixels: Math.max(1, totalStencilPixels),
    stencilCanvas,
  };
}

export function PatternPaintGame({ onFinish, onClose }: MinigameProps) {
  const debugMode = useSettingsStore((s) => s.debugMode);

  const [patternIndex, setPatternIndex] = useState(() =>
    Math.floor(Math.random() * TATTOO_PATTERNS.length)
  );
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [stats, setStats] = useState({ coverage: 0, precision: 100 });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [finalResult, setFinalResult] = useState<MinigameResult | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkLayerRef = useRef<HTMLCanvasElement | null>(null);
  const maskRef = useRef<MaskData | null>(null);
  const drawingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);
  const cursorPosRef = useRef<{ x: number; y: number } | null>(null);
  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const currentPattern = TATTOO_PATTERNS[patternIndex];

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const mask = maskRef.current;
    if (!canvas || !mask) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#f3d7c1';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    const grad = ctx.createRadialGradient(
      CANVAS_SIZE / 2,
      CANVAS_SIZE / 2,
      80,
      CANVAS_SIZE / 2,
      CANVAS_SIZE / 2,
      CANVAS_SIZE * 0.72
    );
    grad.addColorStop(0, 'rgba(255, 247, 237, 0.35)');
    grad.addColorStop(1, 'rgba(180, 120, 82, 0.25)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    ctx.drawImage(mask.stencilCanvas, 0, 0);

    if (inkLayerRef.current) {
      ctx.drawImage(inkLayerRef.current, 0, 0);
    }

    const cur = cursorPosRef.current;
    if (cur && !finishedRef.current) {
      ctx.strokeStyle = 'rgba(17, 24, 39, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, BRUSH_RADIUS + 2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, []);

  const computeStats = useCallback(() => {
    const mask = maskRef.current;
    if (!mask) return { coverage: 0, precision: 100 };

    let coveredCount = 0;
    let strayCount = 0;
    const total = CANVAS_SIZE * CANVAS_SIZE;

    for (let i = 0; i < total; i++) {
      if (mask.stencilMask[i] === 1 && mask.coveredMask[i] === 1) {
        coveredCount++;
      }
      if (mask.playerMask[i] === 1 && mask.toleranceMask[i] === 0) {
        strayCount++;
      }
    }

    const coverage = Math.min(
      100,
      Math.round((coveredCount / mask.totalStencilPixels) * 100)
    );
    const penalty = (strayCount / mask.totalStencilPixels) * 65;
    const precision = Math.max(0, Math.min(100, Math.round(100 - penalty)));

    const next = { coverage, precision };
    setStats(next);
    return next;
  }, []);

  const finishRound = useCallback(
    (won: boolean, details: string, score: number) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      drawingRef.current = false;
      const res: MinigameResult = { won, score, details };
      setFinalResult(res);
      redrawCanvas();
      onFinishRef.current?.(res);
    },
    [redrawCanvas]
  );

  // Ładowanie wybranego (lub losowego) wzoru PNG
  useEffect(() => {
    let cancelled = false;
    finishedRef.current = false;
    drawingRef.current = false;
    lastPosRef.current = null;
    setFinalResult(null);
    setLoadError(null);
    setStats({ coverage: 0, precision: 100 });
    setTimeLeft(ROUND_SECONDS);

    const inkCanvas = document.createElement('canvas');
    inkCanvas.width = CANVAS_SIZE;
    inkCanvas.height = CANVAS_SIZE;
    inkLayerRef.current = inkCanvas;

    const img = new Image();
    const url = `${import.meta.env.BASE_URL}graphics/tattoos/${currentPattern.id}.png`;

    img.onload = () => {
      if (cancelled) return;
      maskRef.current = buildMaskFromImage(img);
      redrawCanvas();
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError(
        `Nie znaleziono pliku "${url}". Upewnij się, że folder graphics/tattoos leży w katalogu public/ (public/graphics/tattoos/${currentPattern.id}.png).`
      );
    };
    img.src = url;

    return () => {
      cancelled = true;
    };
  }, [currentPattern.id, redrawCanvas]);

  // Odliczanie czasu
  useEffect(() => {
    if (finalResult || loadError) return;
    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          const s = computeStats();
          const passed = s.coverage >= TARGET_COVERAGE && s.precision >= MIN_PRECISION;
          finishRound(
            passed,
            passed
              ? `Czas minął, ale wzór zaliczony! Pokrycie: ${s.coverage}%, czystość: ${s.precision}%.`
              : `Czas minął! Pokrycie: ${s.coverage}% (wymagane ${TARGET_COVERAGE}%), czystość: ${s.precision}% (wymagane ${MIN_PRECISION}%).`,
            Math.round(s.coverage * (s.precision / 100) * 10)
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [finalResult, loadError, computeStats, finishRound]);

  const clearInk = () => {
    const mask = maskRef.current;
    if (!mask || finishedRef.current) return;
    mask.coveredMask.fill(0);
    mask.playerMask.fill(0);
    if (inkLayerRef.current) {
      const ctx = inkLayerRef.current.getContext('2d');
      ctx?.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    }
    setStats({ coverage: 0, precision: 100 });
    redrawCanvas();
  };

  const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = CANVAS_SIZE / rect.width;
    const scaleY = CANVAS_SIZE / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const paintStroke = (x0: number, y0: number, x1: number, y1: number) => {
    const mask = maskRef.current;
    const inkCanvas = inkLayerRef.current;
    if (!mask || !inkCanvas) return;
    const inkCtx = inkCanvas.getContext('2d');
    if (!inkCtx) return;

    inkCtx.strokeStyle = '#111827';
    inkCtx.fillStyle = '#111827';
    inkCtx.lineCap = 'round';
    inkCtx.lineJoin = 'round';
    inkCtx.lineWidth = BRUSH_RADIUS * 2;

    inkCtx.beginPath();
    inkCtx.moveTo(x0, y0);
    inkCtx.lineTo(x1, y1);
    inkCtx.stroke();

    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / 2));

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const sx = Math.round(x0 + (x1 - x0) * t);
      const sy = Math.round(y0 + (y1 - y0) * t);
      if (sx < 0 || sx >= CANVAS_SIZE || sy < 0 || sy >= CANVAS_SIZE) continue;

      stampCircle(mask.playerMask, sx, sy, BRUSH_RADIUS);

      const cellIdx = sy * CANVAS_SIZE + sx;
      if (mask.toleranceMask[cellIdx] === 1) {
        stampCircle(mask.coveredMask, sx, sy, BRUSH_RADIUS + 6);
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (finishedRef.current || loadError) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pos = getCanvasCoords(e);
    drawingRef.current = true;
    lastPosRef.current = pos;
    cursorPosRef.current = pos;
    paintStroke(pos.x, pos.y, pos.x, pos.y);
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getCanvasCoords(e);
    cursorPosRef.current = pos;

    if (!drawingRef.current || finishedRef.current) {
      redrawCanvas();
      return;
    }

    const prev = lastPosRef.current ?? pos;
    paintStroke(prev.x, prev.y, pos.x, pos.y);
    lastPosRef.current = pos;
    redrawCanvas();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPosRef.current = null;
    const s = computeStats();
    redrawCanvas();

    if (s.coverage >= 95 && s.precision >= MIN_PRECISION) {
      finishRound(
        true,
        `Perfekcyjna robota! Pokrycie: ${s.coverage}%, czystość: ${s.precision}%.`,
        Math.round(s.coverage * (s.precision / 100) * 10 + timeLeft * 10)
      );
    }
  };

  const handleManualSubmit = () => {
    const s = computeStats();
    const passed = s.coverage >= TARGET_COVERAGE && s.precision >= MIN_PRECISION;
    finishRound(
      passed,
      passed
        ? `Wzór odtworzony! Pokrycie: ${s.coverage}%, czystość: ${s.precision}%.`
        : `Za słabe odwzorowanie (pokrycie ${s.coverage}%/${TARGET_COVERAGE}%, czystość ${s.precision}%/${MIN_PRECISION}%).`,
      Math.round(s.coverage * (s.precision / 100) * 10 + timeLeft * 10)
    );
  };

  const canSubmit = stats.coverage >= TARGET_COVERAGE && stats.precision >= MIN_PRECISION;

  return (
    <div className="fixed inset-0 bg-black/90 flex items-center justify-center p-3 z-50">
      <div className="bg-stone-900 text-stone-100 rounded-lg shadow-2xl max-w-lg w-full p-4 border-4 border-amber-700">
        {/* Nagłówek */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div>
            <h2 className="text-lg font-bold text-amber-400 uppercase tracking-widest leading-tight">
              Odtwórz wzorek
            </h2>
            <p className="text-[11px] text-stone-400">
              Obrysuj kalkomanię: min. <b>{TARGET_COVERAGE}%</b> pokrycia i <b>{MIN_PRECISION}%</b> czystości
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs px-2.5 py-1 rounded bg-stone-800 hover:bg-stone-700 border border-stone-700"
          >
            ✕
          </button>
        </div>

        {/* Wybór wzoru — widoczny wyłącznie w trybie DEBUG */}
        {debugMode && (
          <div className="flex flex-wrap items-center gap-1 mb-2">
            <span className="text-[10px] font-mono uppercase text-amber-400 mr-1">
              [DEBUG] Wzór:
            </span>
            {TATTOO_PATTERNS.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPatternIndex(idx)}
                className={`text-[11px] px-2 py-0.5 rounded font-mono border transition ${
                  patternIndex === idx
                    ? 'bg-amber-600 border-amber-400 text-white font-bold'
                    : 'bg-stone-800 border-stone-700 text-stone-300 hover:bg-stone-700'
                }`}
              >
                #{p.id}
              </button>
            ))}
          </div>
        )}

        {/* HUD */}
        <div className="grid grid-cols-3 gap-2 mb-2 text-xs font-mono bg-stone-950 p-2 rounded border border-stone-800">
          <div>
            <div className="text-stone-400 text-[10px]">POKRYCIE (CEL {TARGET_COVERAGE}%)</div>
            <div
              className={`text-sm font-bold ${
                stats.coverage >= TARGET_COVERAGE ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {stats.coverage}%
            </div>
          </div>
          <div>
            <div className="text-stone-400 text-[10px]">CZYSTOŚĆ (MIN {MIN_PRECISION}%)</div>
            <div
              className={`text-sm font-bold ${
                stats.precision >= MIN_PRECISION ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {stats.precision}%
            </div>
          </div>
          <div className="text-right">
            <div className="text-stone-400 text-[10px]">CZAS</div>
            <div
              className={`text-sm font-bold ${
                timeLeft <= 8 ? 'text-red-400' : 'text-sky-400'
              }`}
            >
              {timeLeft}s
            </div>
          </div>
        </div>

        {/* Obszar roboczy */}
        {loadError ? (
          <div className="bg-red-950/70 border border-red-600 text-red-200 text-xs p-4 rounded mb-3">
            {loadError}
          </div>
        ) : (
          <div className="flex justify-center mb-3">
            <canvas
              ref={canvasRef}
              width={CANVAS_SIZE}
              height={CANVAS_SIZE}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={() => {
                cursorPosRef.current = null;
                if (drawingRef.current) handlePointerUp();
                else redrawCanvas();
              }}
              className="w-full max-w-[360px] aspect-square rounded border-2 border-stone-700 cursor-crosshair touch-none select-none block"
            />
          </div>
        )}

        {/* Akcje lub ekran końca */}
        {!finalResult ? (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={clearInk}
              className="px-3 py-2 rounded bg-stone-800 hover:bg-stone-700 border border-stone-700 text-xs text-stone-300"
            >
              Wyczyść
            </button>

            <button
              type="button"
              onClick={handleManualSubmit}
              className={`px-4 py-2 rounded font-bold text-xs transition ${
                canSubmit
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-stone-700 hover:bg-stone-600 text-stone-200'
              }`}
            >
              {canSubmit ? '✓ Zatwierdź wzór' : 'Zakończ wcześniej'}
            </button>
          </div>
        ) : (
          <div className="text-center pt-1">
            <div
              className={`text-xl font-bold mb-1 ${
                finalResult.won ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {finalResult.won ? '🖋️ Wzór odtworzony!' : '❌ Nieudane odwzorowanie'}
            </div>
            <p className="text-xs text-stone-300 mb-3">
              {finalResult.details} Wynik: <b>{finalResult.score} pkt</b>
            </p>
            <div className="flex gap-2">
              {debugMode && (
                <button
                  type="button"
                  onClick={() => {
                    setPatternIndex((i) => (i + 1) % TATTOO_PATTERNS.length);
                  }}
                  className="bg-amber-600 hover:bg-amber-500 text-white flex-1 py-2.5 rounded font-bold transition text-sm"
                >
                  Następny wzór →
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="bg-stone-100 hover:bg-white text-stone-900 flex-1 py-2.5 rounded font-bold transition text-sm"
              >
                Zamknij
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}