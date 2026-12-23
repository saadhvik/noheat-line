"use client";
import { type RefObject, useEffect, useState, useSyncExternalStore } from "react";

export function useVisible(ref: RefObject<Element | null>) {
  const [on, set] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => set(e.isIntersecting), { threshold: 0.15 });
    if (ref.current) o.observe(ref.current);
    return () => o.disconnect();
  }, [ref]);
  return on;
}
const query = "(prefers-reduced-motion: reduce)";
export const useStill = () => useSyncExternalStore(
  (f) => { const m = matchMedia(query); m.addEventListener("change", f); return () => m.removeEventListener("change", f); },
  () => matchMedia(query).matches, () => false);

/** Size a canvas for the screen's pixel density. Returns CSS pixels. */
export function sizeCanvas(c: HTMLCanvasElement) {
  const r = c.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return { w: r.width, h: r.height, d };
}
