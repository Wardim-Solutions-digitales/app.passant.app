import { useEffect, useRef } from 'react';

import { DOTS, LAND } from './land';

const TURN_MS = 80_000;
const TILT = 0.38;
const PULSE_MS = 2600;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const SWAY = 0.6;
const SWAY_MS = 24_000;
const RADIANS = Math.PI / 180;

/** A place to light up: where it is, and how much it weighs against the largest (0 to 1). */
export interface Mark {
  lat: number;
  lon: number;
  weight: number;
}

/**
 * The Earth drawn in dots. Without marks it is decorative: it turns slowly and
 * a few places light up at random, no real data. With marks it faces the first
 * one, sways around it so the others stay in view, and lights those places up;
 * the same figures are in a table next to it.
 */
export function Globe({ marks }: { marks?: Mark[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // The marks come anew with every refresh of the figures: only restart for new values.
  const signature = marks?.map((mark) => `${mark.lat},${mark.lon},${mark.weight}`).join(' ');

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    // Evenly spread points (Fibonacci sphere); only those on land are kept.
    // Longitude 0 faces the viewer at the start and east is to the right.
    const mask = atob(LAND);
    const points: Array<readonly [number, number, number]> = [];
    for (let i = 0; i < DOTS; i++) {
      if (!((mask.charCodeAt(i >> 3) >> (i & 7)) & 1)) continue;
      const y = 1 - (2 * (i + 0.5)) / DOTS;
      const radius = Math.sqrt(1 - y * y);
      points.push([Math.cos(i * GOLDEN_ANGLE) * radius, y, Math.sin(i * GOLDEN_ANGLE) * radius]);
    }
    const pulses = Array.from({ length: 7 }, (_, k) => ({ at: 0, cycle: -1, start: (k * PULSE_MS) / 7 }));
    const places = (marks ?? []).map((mark) => {
      const lat = mark.lat * RADIANS;
      const lon = mark.lon * RADIANS;
      return { at: [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)] as const, weight: mark.weight };
    });
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cosTilt = Math.cos(TILT);
    const sinTilt = Math.sin(TILT);

    const draw = (now: number) => {
      const size = canvas.clientWidth;
      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(size * scale)) canvas.width = canvas.height = Math.round(size * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const centre = size / 2;
      const r = size * 0.45;
      // A full turn when decorative; with marks, a sway around the first of them.
      const spin = marks
        ? -(marks[0]?.lon ?? 0) * RADIANS + (still ? 0 : Math.sin((now / SWAY_MS) * Math.PI * 2) * SWAY)
        : (now / TURN_MS) * Math.PI * 2;
      const dim = marks ? 0.5 : 1;
      const cosSpin = Math.cos(spin);
      const sinSpin = Math.sin(spin);
      // Turn around the vertical axis, then lean the axis towards the viewer.
      const project = ([x, y, z]: readonly [number, number, number]) => {
        const x1 = x * cosSpin + z * sinSpin;
        const z1 = z * cosSpin - x * sinSpin;
        return [centre + x1 * r, centre - (y * cosTilt - z1 * sinTilt) * r, y * sinTilt + z1 * cosTilt] as const;
      };

      // The sphere itself: a faint disc, so the oceans read as part of it.
      const sea = ctx.createRadialGradient(centre - r * 0.3, centre - r * 0.3, 0, centre, centre, r);
      sea.addColorStop(0, 'rgba(255, 214, 10, 0.1)');
      sea.addColorStop(1, 'rgba(255, 214, 10, 0.03)');
      ctx.fillStyle = sea;
      ctx.beginPath();
      ctx.arc(centre, centre, r, 0, Math.PI * 2);
      ctx.fill();

      for (const point of points) {
        const [px, py, depth] = project(point);
        if (depth <= 0) continue;
        ctx.fillStyle = `rgba(255, 214, 10, ${(0.3 + depth * 0.7) * dim})`;
        ctx.beginPath();
        ctx.arc(px, py, 0.9 + depth * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }

      places.forEach((place, index) => {
        const [px, py, depth] = project(place.at);
        if (depth <= 0.05) return;
        const size = 3 + Math.sqrt(place.weight) * 5;
        const life = still ? 0.5 : ((now + index * 400) % PULSE_MS) / PULSE_MS;
        ctx.strokeStyle = `rgba(255, 236, 140, ${(1 - life) * depth * 0.8})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(px, py, size + life * (8 + size), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(255, 236, 140, ${0.35 + depth * 0.65})`;
        ctx.beginPath();
        ctx.arc(px, py, size, 0, Math.PI * 2);
        ctx.fill();
      });

      for (const pulse of marks ? [] : pulses) {
        const age = now - pulse.start;
        if (age < 0) continue;
        const cycle = Math.floor(age / PULSE_MS);
        if (cycle !== pulse.cycle) {
          pulse.cycle = cycle;
          pulse.at = Math.floor(Math.random() * points.length);
        }
        const [px, py, depth] = project(points[pulse.at]!);
        if (depth <= 0.15) continue;
        const life = (age % PULSE_MS) / PULSE_MS;
        ctx.strokeStyle = `rgba(255, 214, 10, ${(1 - life) * depth})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(px, py, 3 + life * 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(255, 236, 140, ${Math.min(1, (1 - life) * 1.6) * depth})`;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // Without motion: one frame, redrawn when the size changes.
    if (still) {
      const frame = () => draw(PULSE_MS / 2);
      frame();
      window.addEventListener('resize', frame);
      return () => window.removeEventListener('resize', frame);
    }
    let frame = requestAnimationFrame(function loop(now) {
      draw(now);
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [signature]);

  return <canvas ref={ref} className="globe" aria-hidden="true" />;
}
