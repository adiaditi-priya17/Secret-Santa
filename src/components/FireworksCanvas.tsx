import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';

export interface FireworksHandle {
  burst: (count?: number) => void;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

const PALETTE = ['#f4d38c', '#e8be6b', '#e05a68', '#fff5df', '#8ecaa7'];

export const FireworksCanvas = forwardRef<FireworksHandle, { reducedMotion: boolean }>(
  function FireworksCanvas({ reducedMotion }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const sparksRef = useRef<Spark[]>([]);
    const runningRef = useRef(false);

    useImperativeHandle(ref, () => ({
      burst(count = 3) {
        if (reducedMotion) return;
        const w = window.innerWidth;
        const h = window.innerHeight;
        for (let b = 0; b < count; b += 1) {
          const cx = w * (0.2 + Math.random() * 0.6);
          const cy = h * (0.16 + Math.random() * 0.34);
          const color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
          const total = 44;
          for (let i = 0; i < total; i += 1) {
            const angle = (Math.PI * 2 * i) / total + (Math.random() - 0.5) * 0.14;
            const speed = 1.8 + Math.random() * 4.4;
            sparksRef.current.push({
              x: cx,
              y: cy,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 0.8,
              life: 0,
              maxLife: 48 + Math.random() * 26,
              color: i % 5 === 0 ? '#fff7e6' : color,
              size: 1.8 + Math.random() * 1.8,
            });
          }
        }
        if (!runningRef.current) {
          runningRef.current = true;
          window.dispatchEvent(new CustomEvent('sss-fireworks-wake'));
        }
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(window.innerWidth * dpr);
        canvas.height = Math.floor(window.innerHeight * dpr);
        canvas.style.width = `${window.innerWidth}px`;
        canvas.style.height = `${window.innerHeight}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize();
      window.addEventListener('resize', resize);

      let rafId = 0;
      const tick = () => {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        const list = sparksRef.current;
        for (let i = list.length - 1; i >= 0; i -= 1) {
          const s = list[i];
          s.life += 1;
          s.x += s.vx;
          s.y += s.vy;
          s.vy += 0.065;
          s.vx *= 0.985;
          const alpha = Math.max(0, 1 - s.life / s.maxLife);
          if (alpha <= 0) {
            list.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = alpha;
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size * alpha + 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (list.length > 0) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          runningRef.current = false;
        }
      };

      const onWake = () => {
        if (!rafId) rafId = window.requestAnimationFrame(tick);
      };
      window.addEventListener('sss-fireworks-wake', onWake);

      return () => {
        window.removeEventListener('resize', resize);
        window.removeEventListener('sss-fireworks-wake', onWake);
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }, []);

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-50"
      />
    );
  },
);
