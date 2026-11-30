import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import type { MinigameProps, MinigameResult } from './types';

const CANVAS_W = 420;
const CANVAS_H = 520;

const ROAD_LEFT = 74;
const ROAD_RIGHT = 334;
const ROAD_W = ROAD_RIGHT - ROAD_LEFT;
const LANE_COUNT = 4;
const LANE_W = ROAD_W / LANE_COUNT;

const PLAYER_W = 28;
const PLAYER_H = 48;
const PLAYER_Y = CANVAS_H - 96;

const TARGET_DISTANCE = 4200; // metry do mety
const MAX_SPEED = 400; // km/h
const CRUISE_SPEED = 115; // km/h bez gazu
const PX_PER_METER = 7.2;

type EntityKind = 'car' | 'swerve' | 'truck' | 'fuel' | 'oil';

interface RoadEntity {
  id: number;
  kind: EntityKind;
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number; // km/h
  color: string;
  targetX?: number;
  swerveTriggered?: boolean;
  blinkPhase: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  timer: number;
}

interface Runtime {
  playerX: number;
  speed: number;
  fuel: number;
  distance: number;
  score: number;
  roadOffset: number;
  skidTimer: number;
  skidDir: number;
  crashTimer: number;
  crashX: number;
  invulnTimer: number;
  nextSpawnDist: number;
  nextFuelDist: number;
  nextEntityId: number;
  entities: RoadEntity[];
  floats: FloatingText[];
  keys: {
    left: boolean;
    right: boolean;
    up: boolean;
    down: boolean;
  };
  ended: boolean;
  result: MinigameResult | null;
}

function laneCenter(lane: number): number {
  return ROAD_LEFT + LANE_W * lane + LANE_W / 2;
}

function createRuntime(): Runtime {
  return {
    playerX: laneCenter(1) + LANE_W / 2,
    speed: 0,
    fuel: 100,
    distance: 0,
    score: 0,
    roadOffset: 0,
    skidTimer: 0,
    skidDir: 0,
    crashTimer: 0,
    crashX: CANVAS_W / 2,
    invulnTimer: 1.0,
    nextSpawnDist: 110,
    nextFuelDist: 560,
    nextEntityId: 1,
    entities: [],
    floats: [],
    keys: { left: false, right: false, up: false, down: false },
    ended: false,
    result: null,
  };
}

function drawCarShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bodyColor: string,
  accentColor: string,
  isTruck = false
) {
  const left = x - w / 2;
  const top = y - h / 2;

  // Koła
  ctx.fillStyle = '#09090b';
  ctx.fillRect(left - 3, top + 6, 4, 11);
  ctx.fillRect(left + w - 1, top + 6, 4, 11);
  ctx.fillRect(left - 3, top + h - 17, 4, 11);
  ctx.fillRect(left + w - 1, top + h - 17, 4, 11);
  if (isTruck) {
    ctx.fillRect(left - 3, top + h / 2 - 5, 4, 11);
    ctx.fillRect(left + w - 1, top + h / 2 - 5, 4, 11);
  }

  // Nadwozie
  ctx.fillStyle = bodyColor;
  ctx.fillRect(left, top, w, h);

  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(left + 0.5, top + 0.5, w - 1, h - 1);

  if (isTruck) {
    // Naczepa + kabina
    ctx.fillStyle = accentColor;
    ctx.fillRect(left + 3, top + 22, w - 6, h - 26);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(left + 5, top + 7, w - 10, 9);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(left + 3, top + 1, 5, 3);
    ctx.fillRect(left + w - 8, top + 1, 5, 3);
  } else {
    // Szyba przednia i tylna
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(left + 4, top + 11, w - 8, 9);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(left + 5, top + h - 14, w - 10, 6);

    // Pasek / dach
    ctx.fillStyle = accentColor;
    ctx.fillRect(left + 5, top + 20, w - 10, h - 34);

    // Światła
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(left + 3, top + 1, 5, 3);
    ctx.fillRect(left + w - 8, top + 1, 5, 3);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(left + 3, top + h - 3, 5, 2.5);
    ctx.fillRect(left + w - 8, top + h - 3, 5, 2.5);
  }
}

export function RoadFighterGame({ onFinish, onClose }: MinigameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runtimeRef = useRef<Runtime>(createRuntime());
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const [hud, setHud] = useState({
    speed: 0,
    fuel: 100,
    progressPct: 0,
    score: 0,
  });
  const [finalResult, setFinalResult] = useState<MinigameResult | null>(null);

  const restart = () => {
    runtimeRef.current = createRuntime();
    setFinalResult(null);
    setHud({ speed: 0, fuel: 100, progressPct: 0, score: 0 });
  };

  // Klawiatura
  useEffect(() => {
    const setKey = (key: string, pressed: boolean, e: KeyboardEvent) => {
      const k = runtimeRef.current.keys;
      if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
        e.preventDefault();
        k.left = pressed;
      } else if (key === 'ArrowRight' || key === 'd' || key === 'D') {
        e.preventDefault();
        k.right = pressed;
      } else if (key === 'ArrowUp' || key === 'w' || key === 'W' || key === ' ') {
        e.preventDefault();
        k.up = pressed;
      } else if (key === 'ArrowDown' || key === 's' || key === 'S') {
        e.preventDefault();
        k.down = pressed;
      }
    };

    const onDown = (e: KeyboardEvent) => setKey(e.key, true, e);
    const onUp = (e: KeyboardEvent) => setKey(e.key, false, e);
    const onBlur = () => {
      runtimeRef.current.keys = { left: false, right: false, up: false, down: false };
    };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Pętla gry 60 FPS
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let hudTimer = 0;

    const finishGame = (g: Runtime, res: MinigameResult) => {
      if (g.ended) return;
      g.ended = true;
      g.result = res;
      setFinalResult(res);
      onFinishRef.current?.(res);
    };

    const triggerCrash = (g: Runtime) => {
      g.crashTimer = 1.05;
      g.crashX = g.playerX;
      g.speed = 0;
      g.skidTimer = 0;
      g.fuel = Math.max(0, g.fuel - 14);
      g.floats.push({
        x: g.playerX,
        y: PLAYER_Y - 26,
        text: 'KRAKSA! -14% PALIWA',
        color: '#f87171',
        timer: 1.0,
      });
    };

    const spawnTraffic = (g: Runtime) => {
      // Sprawdzamy, które pasy są zajęte na górze ekranu, by zawsze zostawić wolny przejazd
      const blockedLanes = new Set<number>();
      for (const e of g.entities) {
        if (e.y < 145) {
          const lane = Math.min(
            LANE_COUNT - 1,
            Math.max(0, Math.floor((e.x - ROAD_LEFT) / LANE_W))
          );
          blockedLanes.add(lane);
        }
      }

      const freeLanes = [0, 1, 2, 3].filter((l) => !blockedLanes.has(l));
      if (freeLanes.length <= 1) return;

      const lane = freeLanes[Math.floor(Math.random() * freeLanes.length)];
      const roll = Math.random();

      let entity: RoadEntity;
      if (roll < 0.16) {
        entity = {
          id: g.nextEntityId++,
          kind: 'oil',
          x: laneCenter(lane),
          y: -40,
          w: 38,
          h: 24,
          speed: 0,
          color: '#18181b',
          blinkPhase: 0,
        };
      } else if (roll < 0.34) {
        entity = {
          id: g.nextEntityId++,
          kind: 'truck',
          x: laneCenter(lane),
          y: -70,
          w: 34,
          h: 84,
          speed: 110 + Math.random() * 25,
          color: '#d97706',
          blinkPhase: 0,
        };
      } else if (roll < 0.62) {
        entity = {
          id: g.nextEntityId++,
          kind: 'swerve',
          x: laneCenter(lane),
          y: -50,
          w: 28,
          h: 48,
          speed: 145 + Math.random() * 45,
          color: '#2563eb',
          blinkPhase: 0,
        };
      } else {
        entity = {
          id: g.nextEntityId++,
          kind: 'car',
          x: laneCenter(lane),
          y: -50,
          w: 28,
          h: 48,
          speed: 130 + Math.random() * 55,
          color: '#eab308',
          blinkPhase: 0,
        };
      }

      g.entities.push(entity);
    };

    const spawnFuelCar = (g: Runtime) => {
      const lane = Math.floor(Math.random() * LANE_COUNT);
      g.entities.push({
        id: g.nextEntityId++,
        kind: 'fuel',
        x: laneCenter(lane),
        y: -50,
        w: 28,
        h: 48,
        speed: 155,
        color: '#10b981',
        blinkPhase: 0,
      });
    };

    const update = (g: Runtime, dt: number) => {
      // Animacje unoszących się napisów
      for (const f of g.floats) {
        f.y -= 36 * dt;
        f.timer -= dt;
      }
      g.floats = g.floats.filter((f) => f.timer > 0);

      if (g.ended) return;

      if (g.invulnTimer > 0) g.invulnTimer = Math.max(0, g.invulnTimer - dt);

      // Obsługa trwającej kraksy
      if (g.crashTimer > 0) {
        g.crashTimer -= dt;
        if (g.crashTimer <= 0) {
          g.crashTimer = 0;
          g.playerX = ROAD_LEFT + ROAD_W / 2;
          g.invulnTimer = 1.8;
          // Usuwamy auta zbyt blisko miejsca respawnu
          g.entities = g.entities.filter((e) => Math.abs(e.y - PLAYER_Y) > 130);
          if (g.fuel <= 0) {
            finishGame(g, {
              won: false,
              score: Math.round(g.score),
              details: 'Skończyło się paliwo po kraksie.',
            });
          }
        }
        return;
      }

      // Przyspieszenie i hamowanie
      if (g.fuel > 0) {
        if (g.keys.up) {
          g.speed = Math.min(MAX_SPEED, g.speed + 235 * dt);
        } else if (g.keys.down) {
          g.speed = Math.max(0, g.speed - 340 * dt);
        } else if (g.speed < CRUISE_SPEED) {
          g.speed = Math.min(CRUISE_SPEED, g.speed + 150 * dt);
        } else {
          g.speed = Math.max(CRUISE_SPEED, g.speed - 110 * dt);
        }
      } else {
        // Brak paliwa — auto toczy się bezwładnie do zatrzymania
        g.speed = Math.max(0, g.speed - 145 * dt);
        if (g.speed <= 1 && g.distance < TARGET_DISTANCE) {
          finishGame(g, {
            won: false,
            score: Math.round(g.score),
            details: 'Skończyło się paliwo przed metą!',
          });
          return;
        }
      }

      // Spalanie paliwa (stały drenaż + lekki wzrost przy pełnym gazie)
      const burnRate = 2.15 + (g.speed / MAX_SPEED) * 0.65;
      g.fuel = Math.max(0, g.fuel - burnRate * dt);

      // Dystans i przewijanie asfaltu
      const metersDelta = (g.speed / 3.6) * dt;
      g.distance += metersDelta;
      g.score += metersDelta * 1.5;
      g.roadOffset = (g.roadOffset + metersDelta * PX_PER_METER) % 64;

      if (g.distance >= TARGET_DISTANCE) {
        g.score += Math.round(g.fuel * 25);
        finishGame(g, {
          won: true,
          score: Math.round(g.score),
          details: `Dojechałeś do mety! Zapas paliwa: ${Math.round(g.fuel)}%.`,
        });
        return;
      }

      // Sterowanie poziome + fizyka poślizgu (jak w Road Fighterze)
      const steerSpeed = 165 + (g.speed / MAX_SPEED) * 115;
      let vx = 0;
      if (g.keys.left) vx -= steerSpeed;
      if (g.keys.right) vx += steerSpeed;

      if (g.skidTimer > 0) {
        g.skidTimer -= dt;
        // Kontrowanie w przeciwną stronę szybko gasi poślizg
        if ((g.skidDir > 0 && g.keys.left) || (g.skidDir < 0 && g.keys.right)) {
          g.skidTimer -= dt * 2.6;
        }
        vx = g.skidDir * 195 + vx * 0.45;
      }

      g.playerX += vx * dt;

      // Barierki boczne
      const minX = ROAD_LEFT + PLAYER_W / 2 + 2;
      const maxX = ROAD_RIGHT - PLAYER_W / 2 - 2;
      if (g.playerX < minX || g.playerX > maxX) {
        g.playerX = Math.max(minX, Math.min(maxX, g.playerX));
        if (g.skidTimer > 0 && g.invulnTimer <= 0) {
          triggerCrash(g);
          return;
        } else {
          // Lekkie otarcie o barierkę bez poślizgu tylko przyhamowuje
          g.speed = Math.max(80, g.speed - 140 * dt);
        }
      }

      // Generowanie ruchu i aut z paliwem (przestajemy tuż przed metą)
      if (g.distance < TARGET_DISTANCE - 160) {
        if (g.distance >= g.nextSpawnDist) {
          spawnTraffic(g);
          const progress = g.distance / TARGET_DISTANCE;
          const gap = Math.max(58, 128 - progress * 48) + Math.random() * 45;
          g.nextSpawnDist = g.distance + gap;
        }
        if (g.distance >= g.nextFuelDist) {
          spawnFuelCar(g);
          g.nextFuelDist = g.distance + 620 + Math.random() * 140;
        }
      }

      // Ruch obiektów i kolizje
      const remaining: RoadEntity[] = [];
      for (const e of g.entities) {
        e.blinkPhase += dt * 10;

        // Relatywna prędkość względem gracza
        const relMeters = ((g.speed - e.speed) / 3.6) * dt;
        e.y += relMeters * PX_PER_METER;

        // Niebieskie auta zjeżdżają na sąsiedni pas, gdy się zbliżają
        if (e.kind === 'swerve') {
          if (!e.swerveTriggered && e.y > 90 && e.y < PLAYER_Y - 70) {
            e.swerveTriggered = true;
            const curLane = Math.min(
              LANE_COUNT - 1,
              Math.max(0, Math.floor((e.x - ROAD_LEFT) / LANE_W))
            );
            const playerLane = Math.min(
              LANE_COUNT - 1,
              Math.max(0, Math.floor((g.playerX - ROAD_LEFT) / LANE_W))
            );
            let nextLane = curLane;
            if (playerLane > curLane) nextLane = Math.min(LANE_COUNT - 1, curLane + 1);
            else if (playerLane < curLane) nextLane = Math.max(0, curLane - 1);
            else nextLane = curLane === 0 ? 1 : curLane - 1;
            e.targetX = laneCenter(nextLane);
          }
          if (e.targetX !== undefined) {
            const diff = e.targetX - e.x;
            const step = 95 * dt;
            if (Math.abs(diff) <= step) e.x = e.targetX;
            else e.x += Math.sign(diff) * step;
          }
        }

        // Usuwanie obiektów daleko poza ekranem
        if (e.y > CANVAS_H + 140 || e.y < -260) {
          if (e.y > CANVAS_H + 100 && e.kind !== 'oil' && e.kind !== 'fuel') {
            g.score += 50;
          }
          continue;
        }

        // Test kolizji (lekko wybaczający hitbox)
        const dx = Math.abs(g.playerX - e.x);
        const dy = Math.abs(PLAYER_Y - e.y);
        const hitX = (PLAYER_W + e.w) / 2 - 4;
        const hitY = (PLAYER_H + e.h) / 2 - 5;

        if (dx < hitX && dy < hitY) {
          if (e.kind === 'fuel') {
            g.fuel = Math.min(100, g.fuel + 24);
            g.score += 300;
            g.floats.push({
              x: e.x,
              y: e.y - 16,
              text: '+24% PALIWA!',
              color: '#4ade80',
              timer: 0.9,
            });
            continue; // zebrane
          }

          if (g.invulnTimer <= 0) {
            if (e.kind === 'oil') {
              if (g.skidTimer <= 0) {
                g.skidTimer = 0.72;
                g.skidDir = g.playerX < e.x ? -1 : 1;
                g.floats.push({
                  x: g.playerX,
                  y: PLAYER_Y - 24,
                  text: 'POŚLIZG! KONTRUJ!',
                  color: '#facc15',
                  timer: 0.7,
                });
              }
            } else {
              // Boczne otarcie vs czołowe uderzenie w tył auta
              const isSideBump = e.kind !== 'truck' && dx > hitX * 0.58 && dy < hitY * 0.72;
              if (isSideBump) {
                const pushDir = g.playerX < e.x ? -1 : 1;
                g.playerX += pushDir * 10;
                g.skidTimer = 0.55;
                g.skidDir = pushDir;
                g.speed = Math.max(90, g.speed * 0.85);
                g.floats.push({
                  x: g.playerX,
                  y: PLAYER_Y - 24,
                  text: 'OTARCIE!',
                  color: '#fb923c',
                  timer: 0.55,
                });
              } else {
                triggerCrash(g);
                return;
              }
            }
          }
        }

        remaining.push(e);
      }

      g.entities = remaining;
    };

    const draw = (g: Runtime, now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 1. Pobocza (trawa)
      ctx.fillStyle = '#14532d';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Paski zieleni dające poczucie pędu
      ctx.fillStyle = '#166534';
      for (let y = -64 + (g.roadOffset % 64); y < CANVAS_H; y += 64) {
        ctx.fillRect(0, y, ROAD_LEFT, 32);
        ctx.fillRect(ROAD_RIGHT, y, CANVAS_W - ROAD_RIGHT, 32);
      }

      // Drzewka i słupki na lewym poboczu
      for (let y = -64 + ((g.roadOffset * 1) % 64); y < CANVAS_H + 64; y += 64) {
        ctx.fillStyle = '#052e16';
        ctx.beginPath();
        ctx.arc(32, y + 18, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.arc(30, y + 15, 11, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Asfalt i barierki
      ctx.fillStyle = '#27272a';
      ctx.fillRect(ROAD_LEFT, 0, ROAD_W, CANVAS_H);

      // Krawężniki (czerwono-białe pasy jak na torze)
      for (let y = -32 + (g.roadOffset % 32); y < CANVAS_H; y += 32) {
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(ROAD_LEFT - 6, y, 6, 16);
        ctx.fillRect(ROAD_RIGHT, y, 6, 16);
        ctx.fillStyle = '#f4f4f5';
        ctx.fillRect(ROAD_LEFT - 6, y + 16, 6, 16);
        ctx.fillRect(ROAD_RIGHT, y + 16, 6, 16);
      }

      // Przerywane linie pasów
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      for (let lane = 1; lane < LANE_COUNT; lane++) {
        const lx = ROAD_LEFT + lane * LANE_W - 2;
        for (let y = -64 + (g.roadOffset % 64); y < CANVAS_H; y += 64) {
          ctx.fillRect(lx, y, 4, 28);
        }
      }

      // 3. Linia mety (szachownica), gdy zbliżamy się do końca trasy
      const finishY = PLAYER_Y - (TARGET_DISTANCE - g.distance) * PX_PER_METER;
      if (finishY > -40 && finishY < CANVAS_H + 40) {
        const sq = 14;
        const cols = Math.ceil(ROAD_W / sq);
        for (let r = 0; r < 2; r++) {
          for (let c = 0; c < cols; c++) {
            ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#09090b';
            const rx = ROAD_LEFT + c * sq;
            const rw = Math.min(sq, ROAD_RIGHT - rx);
            ctx.fillRect(rx, finishY - sq + r * sq, rw, sq);
          }
        }
      }

      // 4. Plamy oleju (pod autami)
      for (const e of g.entities) {
        if (e.kind !== 'oil') continue;
        ctx.fillStyle = '#09090b';
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(99, 102, 241, 0.35)';
        ctx.beginPath();
        ctx.ellipse(e.x - 5, e.y - 3, e.w / 4, e.h / 4, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Inne pojazdy
      for (const e of g.entities) {
        if (e.kind === 'oil') continue;
        if (e.kind === 'fuel') {
          const flash = Math.sin(e.blinkPhase) > 0;
          drawCarShape(
            ctx,
            e.x,
            e.y,
            e.w,
            e.h,
            flash ? '#10b981' : '#f59e0b',
            '#ecfdf5',
            false
          );
          ctx.fillStyle = '#052e16';
          ctx.font = 'bold 11px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('F', e.x, e.y + 4);
        } else if (e.kind === 'truck') {
          drawCarShape(ctx, e.x, e.y, e.w, e.h, '#d97706', '#fde68a', true);
        } else {
          drawCarShape(
            ctx,
            e.x,
            e.y,
            e.w,
            e.h,
            e.color,
            e.kind === 'swerve' ? '#93c5fd' : '#fef08a',
            false
          );
          // Migacz przy zmianie pasa
          if (e.kind === 'swerve' && e.targetX !== undefined && Math.abs(e.targetX - e.x) > 2) {
            if (Math.floor(now / 110) % 2 === 0) {
              const side = e.targetX > e.x ? e.w / 2 - 2 : -e.w / 2 - 2;
              ctx.fillStyle = '#fb923c';
              ctx.fillRect(e.x + side, e.y - 16, 4, 6);
            }
          }
        }
      }

      // 6. Auto gracza albo wybuch kraksy
      if (g.crashTimer > 0) {
        const p = 1 - g.crashTimer / 1.05;
        ctx.fillStyle = `rgba(239, 68, 68, ${1 - p})`;
        ctx.beginPath();
        ctx.arc(g.crashX, PLAYER_Y, 12 + p * 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(250, 204, 21, ${1 - p})`;
        ctx.beginPath();
        ctx.arc(g.crashX, PLAYER_Y, 6 + p * 20, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const blinkHide = g.invulnTimer > 0 && Math.floor(now / 75) % 2 === 0;
        if (!blinkHide) {
          ctx.save();
          ctx.translate(g.playerX, PLAYER_Y);
          if (g.skidTimer > 0) {
            ctx.rotate(g.skidDir * 0.28);
          } else if (g.keys.left) {
            ctx.rotate(-0.07);
          } else if (g.keys.right) {
            ctx.rotate(0.07);
          }
          drawCarShape(ctx, 0, 0, PLAYER_W, PLAYER_H, '#dc2626', '#ffffff', false);
          ctx.restore();
        }
      }

      // 7. Prawy pionowy pasek postępu (klasyk z Road Fightera)
      const barX = ROAD_RIGHT + 26;
      const barTop = 36;
      const barBottom = CANVAS_H - 36;
      const barH = barBottom - barTop;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(barX - 12, barTop - 16, 48, barH + 32);

      ctx.strokeStyle = '#71717a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(barX + 12, barTop);
      ctx.lineTo(barX + 12, barBottom);
      ctx.stroke();

      // Flaga na górze paska
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('META', barX + 12, barTop - 5);

      const ratio = Math.min(1, Math.max(0, g.distance / TARGET_DISTANCE));
      const markerY = barBottom - ratio * barH;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(barX + 6, markerY - 6, 12, 12);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(barX + 6, markerY - 6, 12, 12);

      // 8. Napisy informacyjne
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      for (const f of g.floats) {
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillText(f.text, f.x + 1, f.y + 1);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const g = runtimeRef.current;
      update(g, dt);
      draw(g, now);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        setHud({
          speed: Math.round(g.speed),
          fuel: Math.round(g.fuel),
          progressPct: Math.min(100, Math.round((g.distance / TARGET_DISTANCE) * 100)),
          score: Math.round(g.score),
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

const holdKey = (key: keyof Runtime['keys'], pressed: boolean) => {
    runtimeRef.current.keys[key] = pressed;
  };

  const touchBtnStyle = {
    touchAction: 'none',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    WebkitTouchCallout: 'none',
  } as CSSProperties;

  const bindTouchKey = (key: keyof Runtime['keys']) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      holdKey(key, true);
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      holdKey(key, false);
    },
    onPointerCancel: () => holdKey(key, false),
    onLostPointerCapture: () => holdKey(key, false),
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    style: touchBtnStyle,
  });

  const fuelColor =
    hud.fuel > 40 ? 'bg-emerald-500' : hud.fuel > 20 ? 'bg-amber-400' : 'bg-red-500';

  return (
    <div className="fixed inset-0 bg-black/90 flex items-center justify-center p-3 z-50">
      <div className="bg-stone-900 text-stone-100 rounded-lg shadow-2xl max-w-md w-full p-4 border-4 border-amber-700">
        {/* Górny pasek */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div>
            <h2 className="text-lg font-bold text-amber-400 uppercase tracking-widest leading-tight">
              Road Fighter
            </h2>
            <p className="text-[11px] text-stone-400">
              Dojedź do mety, łap migające auta <b className="text-emerald-400">[F]</b> po paliwo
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

        {/* HUD: Prędkość, Paliwo, Wynik */}
        <div className="grid grid-cols-3 gap-2 mb-2 text-xs font-mono bg-stone-950 p-2 rounded border border-stone-800">
          <div>
            <div className="text-stone-400 text-[10px]">PRĘDKOŚĆ</div>
            <div className="text-sm font-bold text-sky-400">{hud.speed} km/h</div>
          </div>
          <div>
            <div className="text-stone-400 text-[10px]">PALIWO ({hud.fuel}%)</div>
            <div className="h-2.5 bg-stone-800 rounded overflow-hidden mt-1 border border-stone-700">
              <div
                className={`h-full transition-all duration-100 ${fuelColor}`}
                style={{ width: `${hud.fuel}%` }}
              />
            </div>
          </div>
          <div className="text-right">
            <div className="text-stone-400 text-[10px]">TRASA / PKT</div>
            <div className="text-sm font-bold text-amber-300">
              {hud.progressPct}% · {hud.score}
            </div>
          </div>
        </div>

        {/* Canvas */}
        <div className="flex justify-center mb-3">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="w-full max-w-[360px] aspect-[420/520] rounded border-2 border-stone-700 bg-black block select-none"
          />
        </div>

        {/* Sterowanie lub ekran końca */}
{!finalResult ? (
          <div
            className="flex flex-col items-center gap-2 select-none touch-none"
            style={touchBtnStyle}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="flex items-center justify-center gap-2 w-full">
              <button
                type="button"
                {...bindTouchKey('left')}
                className="bg-stone-700 hover:bg-stone-600 active:bg-stone-500 flex-1 h-11 rounded font-bold text-lg touch-none"
              >
                ←
              </button>
              <button
                type="button"
                {...bindTouchKey('down')}
                className="bg-red-900 hover:bg-red-800 active:bg-red-700 w-16 h-11 rounded font-bold text-xs touch-none"
              >
                HAM
              </button>
              <button
                type="button"
                {...bindTouchKey('up')}
                className="bg-emerald-700 hover:bg-emerald-600 active:bg-emerald-500 w-20 h-11 rounded font-bold text-xs touch-none"
              >
                GAZ ↑
              </button>
              <button
                type="button"
                {...bindTouchKey('right')}
                className="bg-stone-700 hover:bg-stone-600 active:bg-stone-500 flex-1 h-11 rounded font-bold text-lg touch-none"
              >
                →
              </button>
            </div>
            <p className="text-[11px] text-stone-400 text-center">
              <b>← / →</b> (lub A/D) skręt · <b>↑ / W / Spacja</b> gaz · <b>↓ / S</b> hamulec
            </p>
          </div>
        ) : (
          <div className="text-center pt-1">
            <div
              className={`text-xl font-bold mb-1 ${
                finalResult.won ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {finalResult.won ? '🏁 Meta osiągnięta!' : '⛽ Koniec wyścigu'}
            </div>
            <p className="text-xs text-stone-300 mb-3">
              {finalResult.details} Wynik: <b>{finalResult.score} pkt</b>
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={restart}
                className="bg-amber-600 hover:bg-amber-500 text-white flex-1 py-2.5 rounded font-bold transition"
              >
                Jeszcze raz
              </button>
              <button
                type="button"
                onClick={onClose}
                className="bg-stone-100 hover:bg-white text-stone-900 flex-1 py-2.5 rounded font-bold transition"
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