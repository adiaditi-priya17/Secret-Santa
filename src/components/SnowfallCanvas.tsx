import { useEffect, useRef } from 'react';
import { atmospherePulse } from '../lib/atmosphere.ts';

interface Flake {
  x: number;
  y: number;
  r: number;
  layer: 0 | 1 | 2;
  speedY: number;
  swayAmp: number;
  swayPhase: number;
  swayFreq: number;
  alpha: number;
  warm: boolean;
}

interface SnowfallCanvasProps {
  reducedMotion: boolean;
  density?: 'normal' | 'lush';
}

export function SnowfallCanvas({ reducedMotion, density = 'normal' }: SnowfallCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const buildFlakes = (): Flake[] => {
      const baseCount = Math.min(
        density === 'lush' ? 165 : 115,
        Math.max(55, Math.floor((width * height) / (density === 'lush' ? 11000 : 16500))),
      );
      const list: Flake[] = [];
      for (let i = 0; i < baseCount; i += 1) {
        const roll = Math.random();
        const layer: 0 | 1 | 2 = roll < 0.5 ? 0 : roll < 0.84 ? 1 : 2;
        list.push({
          x: Math.random() * width,
          y: Math.random() * height,
          r: layer === 0 ? 0.8 + Math.random() * 0.8 : layer === 1 ? 1.5 + Math.random() * 1.1 : 2.6 + Math.random() * 1.8,
          layer,
          speedY: layer === 0 ? 0.22 + Math.random() * 0.25 : layer === 1 ? 0.52 + Math.random() * 0.45 : 0.92 + Math.random() * 0.65,
          swayAmp: layer === 0 ? 0.22 : layer === 1 ? 0.48 : 0.85,
          swayPhase: Math.random() * Math.PI * 2,
          swayFreq: 0.008 + Math.random() * 0.012,
          alpha: layer === 0 ? 0.26 + Math.random() * 0.24 : layer === 1 ? 0.42 + Math.random() * 0.28 : 0.34 + Math.random() * 0.28,
          warm: layer === 2 && Math.random() < 0.28,
        });
      }
      return list;
    };

    let flakes = buildFlakes();

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      flakes = buildFlakes();
      if (reducedMotion) {
        drawFrame(false);
      }
    };

    const drawFrame = (advance: boolean) => {
      ctx.clearRect(0, 0, width, height);
      const breeze = advance ? (atmospherePulse.breeze - 0.35) * 1.25 : 0;
      const chimeEnergy = advance ? atmospherePulse.chimeEnergy : 0;
      const chimePx = atmospherePulse.lastChimeX * width;

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        if (advance) {
          f.swayPhase += f.swayFreq;
          const layerWind = f.layer === 0 ? 0.35 : f.layer === 1 ? 0.8 : 1.35;
          f.y += f.speedY * (0.88 + atmospherePulse.breeze * 0.35);
          f.x += Math.sin(f.swayPhase) * f.swayAmp + breeze * layerWind;

          if (f.y > height + 8) {
            f.y = -8;
            f.x = Math.random() * width;
          }
          if (f.x > width + 10) f.x = -10;
          if (f.x < -10) f.x = width + 10;
        }

        // Subtle golden lantern shimmer synchronized with ambient chimes
        let glint = 0;
        if (chimeEnergy > 0.05 && f.layer >= 1) {
          const dist = Math.abs(f.x - chimePx) / (width * 0.28);
          if (dist < 1) {
            glint = (1 - dist) * chimeEnergy * 0.55;
          }
        }

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r + glint * 0.8, 0, Math.PI * 2);
        if (f.warm || glint > 0.16) {
          ctx.fillStyle = `rgba(246, 217, 152, ${Math.min(0.85, f.alpha + glint)})`;
        } else {
          ctx.fillStyle = `rgba(240, 244, 250, ${f.alpha})`;
        }
        ctx.fill();
      }
    };

    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    if (!reducedMotion) {
      const tick = () => {
        drawFrame(true);
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    } else {
      drawFrame(false);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [reducedMotion, density]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30"
    />
  );
}
