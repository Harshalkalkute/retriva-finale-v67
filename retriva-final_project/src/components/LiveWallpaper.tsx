import React, { useEffect, useRef, useState } from 'react';

// Cursor/touch "lamp" light with fading amber pixels. Drifts by itself when idle.
export const LiveWallpaper: React.FC = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const [calm] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [lit, setLit] = useState(calm);

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    const heat = new Map<string, number>();
    let W = 0, H = 0, x = innerWidth / 2, y = innerHeight * 0.35, tx = x, ty = y, last = -9999, frame = 0;
    const size = () => {
      const d = devicePixelRatio || 1;
      W = innerWidth; H = innerHeight;
      cv.width = W * d; cv.height = H * d;
      g.setTransform(d, 0, 0, d, 0, 0);
    };
    const move = (a: number, b: number) => { tx = a; ty = b; last = performance.now(); };
    const pointer = (e: PointerEvent) => move(e.clientX, e.clientY);
    const touch = (e: TouchEvent) => move(e.touches[0].clientX, e.touches[0].clientY);
    size();
    addEventListener('resize', size);
    addEventListener('pointermove', pointer);
    addEventListener('pointerdown', pointer);
    addEventListener('touchstart', touch, { passive: true });
    addEventListener('touchmove', touch, { passive: true });
    const draw = (t: number) => {
      if (!calm && t - last > 2500) {
        tx = W * (0.5 + 0.35 * Math.sin(t / 2600));
        ty = H * (0.5 + 0.3 * Math.sin(t / 3700));
      }
      x += (tx - x) * 0.12; y += (ty - y) * 0.12;
      shade.current?.style.setProperty('--x', `${x}px`);
      shade.current?.style.setProperty('--y', `${y}px`);
      if (!calm) for (let a = -8; a <= 8; a++) for (let b = -8; b <= 8; b++) {
        const v = 1 - Math.hypot(a, b) / 9;
        const k = `${Math.round(x / 22) + a},${Math.round(y / 22) + b}`;
        if (v > 0) heat.set(k, Math.max(v, heat.get(k) || 0));
      }
      g.clearRect(0, 0, W, H);
      for (let i = 0; i * 22 < W; i++) for (let j = 0; j * 22 < H; j++) {
        const k = `${i},${j}`, v = heat.get(k) || 0;
        g.fillStyle = v ? `rgba(232,180,128,${0.2 + v * 0.8})` : '#ffffff24';
        g.fillRect(i * 22, j * 22, 2 + v * 3, 2 + v * 3);
        if (v) v < 0.02 ? heat.delete(k) : heat.set(k, v * 0.975);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('resize', size);
      removeEventListener('pointermove', pointer);
      removeEventListener('pointerdown', pointer);
      removeEventListener('touchstart', touch);
      removeEventListener('touchmove', touch);
    };
  }, [calm]);

  return (
    <>
      <canvas ref={canvas} aria-hidden className="fixed inset-0 w-full h-full -z-10 pointer-events-none" />
      <div ref={shade} aria-hidden hidden={lit} className="fixed inset-0 z-30 pointer-events-none"
        style={{ background: 'radial-gradient(circle clamp(380px,55vmax,760px) at var(--x, 50%) var(--y, 35%), #ffdca012, #0000 50%, #0000008c)' }} />
      <button onClick={() => setLit(v => !v)} className="fixed bottom-6 left-4 z-40 px-3 py-2 rounded-lg text-xs bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">
        {lit ? 'Lamp mode' : 'Room lights'}
      </button>
    </>
  );
};
