"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import land from "../data/land.json";
import { drawLand, fit } from "../lib/geo";
import { clock, countUpTo } from "../lib/playback";
import { embers } from "./embers";
import { sizeCanvas, useStill, useVisible } from "./useVisible";

type Data = { points: number[][]; temperature_f: number[] };
const DAY = 86400, SPEED = DAY / 48, BINS = 96;

export default function Storm() {
  const root = useRef<HTMLElement>(null), ground = useRef<HTMLCanvasElement>(null), lights = useRef<HTMLCanvasElement>(null), space = useRef<HTMLDivElement>(null);
  const now = useRef(0), still = useStill(), visible = useVisible(root);
  const [data, setData] = useState<Data | null>(null), [shown, setShown] = useState(0), [playing, setPlaying] = useState(true);
  useEffect(() => { import("../data/storm.json").then((m) => setData(m.default as Data)); }, []);
  useEffect(() => { if (still) { setPlaying(false); now.current = DAY; setShown(DAY); } }, [still]);

  const times = useMemo(() => data?.points.map((p) => p[0]) ?? [], [data]);
  const bars = useMemo(() => {
    const b = Array<number>(BINS).fill(0);
    times.forEach((t) => b[Math.min(BINS - 1, Math.floor((t / DAY) * BINS))]++);
    return b;
  }, [times]);

  useEffect(() => {
    if (!data || !lights.current || !ground.current || !space.current) return;
    const g = ground.current, l = lights.current, box = space.current, draw = embers(l, data.points);
    let raf = 0, last = 0, told = -1;
    const paint = () => {
      const { w, h, d } = sizeCanvas(l), a = l.getBoundingClientRect(), b = box.getBoundingClientRect();
      const f = fit(b.left - a.left, b.top - a.top, b.width, b.height);
      draw?.(f, w, h, d, now.current);
      return { f, w, h };
    };
    const layout = () => {
      const { d } = sizeCanvas(g), { f, w, h } = paint(), c = g.getContext("2d")!;
      c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); drawLand(c, land, f, "#14283d", "#24405c");
    };
    const step = (ms: number) => {
      const dt = last ? Math.min(100, ms - last) : 0; last = ms;
      now.current = Math.min(DAY, now.current + (dt / 1000) * SPEED);
      paint();
      if (now.current >= DAY) { setShown(DAY); setPlaying(false); return; }
      if (Math.floor(now.current / 180) !== told) { told = Math.floor(now.current / 180); setShown(now.current); }
      raf = requestAnimationFrame(step);
    };
    layout();
    const seen = new ResizeObserver(layout); seen.observe(l);
    const jump = () => paint(); l.addEventListener("jump", jump);
    if (playing && visible) raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); seen.disconnect(); l.removeEventListener("jump", jump); };
  }, [data, playing, visible]);

  const seek = (t: number) => { now.current = t; setShown(t); lights.current?.dispatchEvent(new Event("jump")); };
  const toggle = () => { if (!playing && now.current >= DAY) seek(0); setPlaying(!playing); };
  const c = clock(shown), count = countUpTo(times, shown), hour = Math.min(23, Math.floor(shown / 3600)), top = Math.max(1, ...bars);

  return (
    <section ref={root} className="storm" aria-labelledby="title">
      <canvas ref={ground} aria-hidden /><canvas ref={lights} role="img" aria-label={`Map of New York City with ${count.toLocaleString("en-US")} heat complaints lit up`} />
      <div className="storm-words">
        <h1 id="title">The day New York called for heat</h1>
        <p className="lede">On February 8, 2026 the city logged 6,118 heat and hot water complaints. Each light is one of them, where and when it came in.</p>
        <dl className="now">
          <div><dt>Time</dt><dd>{c.time}<small>{c.half}</small></dd></div>
          <div><dt>Outside</dt><dd>{data ? Math.round(data.temperature_f[hour]) : "–"}<small>°F</small></dd></div>
          <div className="hot"><dt>Complaints</dt><dd>{count.toLocaleString("en-US")}</dd></div>
        </dl>
      </div>
      <div ref={space} className="storm-map" />
      <div className="scrub">
        <button onClick={toggle} disabled={!data} aria-label={playing ? "Pause the day" : "Play the day"}>{playing ? "Pause" : "Play"}</button>
        <div className="track">
          <svg viewBox={`0 0 ${BINS} 40`} preserveAspectRatio="none" aria-hidden>
            {bars.map((n, i) => <rect key={i} x={i + 0.12} width={0.76} y={40 - (n / top) * 40} height={(n / top) * 40} className={(i / BINS) * DAY < shown ? "past" : ""} />)}
          </svg>
          <input type="range" min={0} max={DAY} step={300} value={shown} aria-label="Time of day" aria-valuetext={`${c.time} ${c.half}, ${count} complaints so far`}
            onPointerDown={() => setPlaying(false)} onKeyDown={() => setPlaying(false)} onChange={(e) => seek(+e.target.value)} />
          <div className="ticks" aria-hidden><span>Midnight</span><span>6 am</span><span>Noon</span><span>6 pm</span><span>Midnight</span></div>
        </div>
      </div>
    </section>
  );
}
