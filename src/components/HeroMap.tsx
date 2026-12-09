import { useEffect, useRef } from 'react';
import { SCORE_RAMP } from '../map/MapView';

// Decorative score map behind the login form, as the demo's live background: smooth noise drawn as coloured squares
// (no data, no network; the caption of the demo says "Temsili veri" for the same reason).
function hash(x: number, y: number) { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export default function HeroMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!, ctx = cv.getContext('2d')!;
    const draw = () => {
      cv.width = innerWidth; cv.height = innerHeight;
      const cs = 22;
      for (let y = 0; y < cv.height / cs; y++) for (let x = 0; x < cv.width / cs; x++) {
        const v = 0.6 * noise(x / 7, y / 7) + 0.3 * noise(x / 3.5 + 9, y / 3.5) + 0.1 * noise(x / 1.7, y / 1.7);
        if (v < 0.3) continue;                                     // gaps: water, parks (eliminated areas)
        ctx.fillStyle = SCORE_RAMP[Math.min(SCORE_RAMP.length - 1, Math.floor(((v - 0.3) / 0.6) * SCORE_RAMP.length))];
        ctx.fillRect(x * cs, y * cs, cs - 1, cs - 1);
      }
    };
    draw();
    addEventListener('resize', draw);
    return () => removeEventListener('resize', draw);
  }, []);
  return <canvas ref={ref} className="login-bg" aria-hidden="true" />;
}
