"use client";
import { useEffect, useRef, useState } from "react";
import land from "../data/land.json";
import { drawLand, fit } from "../lib/geo";
import { lastEvent, type Row, stateAt, tally } from "../lib/playback";
import { sizeCanvas, useStill, useVisible } from "./useVisible";

type Run = { rows: Row[]; outage: number[] };
type Runs = { hour: number; run_s: number; runs: Record<string, Run> };
const OUTAGES = [["none", "Nothing breaks"], ["crm", "Take down the ticket system"], ["n8n", "Kill n8n"]] as const;
type Outage = (typeof OUTAGES)[number][0];
const SIDES = [["naive", "Simple workflow"], ["hardened", "NoHeat Line"]] as const;
const SPEED = 8, LEAD = 6;

function paint(c: HTMLCanvasElement, rows: Row[], t: number) {
  const { w, h, d } = sizeCanvas(c), x = c.getContext("2d")!, f = fit(14, 14, w - 28, h - 28);
  x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
  drawLand(x, land, f, "#17304a", "#28486a");
  const order = { ticket: 0, waiting: 1, lost: 2, ahead: 3 };
  const live = rows.map((r) => [r, stateAt(r, t)] as const).filter(([r, s]) => s !== "ahead" && r[1] !== null).sort((a, b) => order[a[1]] - order[b[1]]);
  for (const [r, s] of live) {
    const px = f.ox + r[1]! * f.sx, py = f.oy + r[2]! * f.sy;
    x.beginPath();
    if (s === "ticket") { const fresh = Math.max(0, 1 - (t - r[4]!) / 6); x.arc(px, py, 2.6 + fresh * 3, 0, 7); x.fillStyle = "#4393d0"; x.globalAlpha = 0.75 + fresh * 0.25; x.fill(); }
    else if (s === "waiting") { x.arc(px, py, 4.5, 0, 7); x.strokeStyle = "#f4f9fd"; x.lineWidth = 1.75; x.stroke(); }
    else { x.moveTo(px - 4, py - 4); x.lineTo(px + 4, py + 4); x.moveTo(px + 4, py - 4); x.lineTo(px - 4, py + 4); x.strokeStyle = "#ff7d3f"; x.lineWidth = 2.25; x.stroke(); }
    x.globalAlpha = 1;
  }
}

export default function Break() {
  const root = useRef<HTMLElement>(null), a = useRef<HTMLCanvasElement>(null), b = useRef<HTMLCanvasElement>(null);
  const visible = useVisible(root), still = useStill();
  const [data, setData] = useState<Runs | null>(null), [pick, setPick] = useState<Outage>("none"), [turn, setTurn] = useState(0), [t, setT] = useState(0);
  const now = useRef(0);
  useEffect(() => { import("../data/runs.json").then((m) => setData(m.default as unknown as Runs)); }, []);
  const has = (o: Outage) => !!data && SIDES.every(([k]) => data.runs[`${o}-${k}`]);
  const pair = data && has(pick) ? SIDES.map(([k]) => data.runs[`${pick}-${k}`]) : null;
  const end = pair ? Math.max(data!.run_s, ...pair.map((p) => lastEvent(p.rows))) : 1;

  useEffect(() => {
    if (!pair || !a.current || !b.current) return;
    const both = () => { paint(a.current!, pair[0].rows, now.current); paint(b.current!, pair[1].rows, now.current); };
    let raf = 0, last = 0, told = 0;
    const step = (ms: number) => {
      now.current = Math.min(end, now.current + (last ? Math.min(100, ms - last) / 1000 : 0) * SPEED); last = ms;
      both();
      if (ms - told > 100 || now.current >= end) { told = ms; setT(now.current); }
      if (now.current < end) raf = requestAnimationFrame(step);
    };
    if (still) { now.current = end; setT(end); }
    both();
    const seen = new ResizeObserver(both); seen.observe(a.current);
    if (visible && !still && now.current < end) raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); seen.disconnect(); };
  }, [data, pick, turn, visible, still]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (o: Outage) => {
    // Both recordings get the same calls until the outage, so the storm is joined just before it hits.
    const from = data!.runs[`${o}-naive`].outage[0];
    now.current = from ? from - LEAD : 0; setT(now.current); setPick(o); setTurn((n) => n + 1);
  };
  const scores = pair?.map((p) => tally(p.rows, t)), done = t >= end;
  const down = pair?.map((p) => p.outage.length === 2 && t >= p.outage[0] && t < p.outage[1]);
  const what = pick === "crm" ? "Ticket system down" : "n8n down";

  return (
    <section ref={root} className="break" aria-labelledby="break-title">
      <header>
        <h2 id="break-title">Now break something</h2>
        <p>This is the busiest hour of that day. The same calls go to a simple n8n workflow and to NoHeat Line. Choose what fails.</p>
      </header>
      <div className="choices" role="group" aria-label="What fails">
        {OUTAGES.map(([k, label]) => <button key={k} aria-pressed={pick === k} disabled={!has(k)} onClick={() => choose(k)}>{label}</button>)}
      </div>
      <div className="pair">
        {SIDES.map(([k, name], i) => {
          const s = scores?.[i];
          return (
            <figure key={k}>
              <figcaption><h3>{name}</h3><span className={`light ${down?.[i] ? "bad" : ""}`}>{down?.[i] ? what : "All systems up"}</span></figcaption>
              <canvas ref={i ? b : a} role="img" aria-label={s ? `${name}: ${s.ticket} tickets open, ${s.waiting} waiting, ${s.lost} lost` : `${name}: loading`} />
              <dl>
                <div><dt><i className="dot" />Has a ticket</dt><dd>{s?.ticket ?? 0}</dd></div>
                <div><dt><i className="ring" />Waiting</dt><dd>{s?.waiting ?? 0}</dd></div>
                <div className={s?.lost ? "hot" : ""}><dt><i className="cross" />Lost</dt><dd>{s?.lost ?? 0}</dd></div>
                <div className={s?.unpaged ? "hot" : ""}><dt>Emergencies, nobody paged</dt><dd>{s?.unpaged ?? 0}</dd></div>
              </dl>
            </figure>
          );
        })}
      </div>
      <div className="after">
        <div className="bar" aria-hidden><span style={{ transform: `scaleX(${t / end})` }} /></div>
        <p role="status">{!done || !scores ? "Playing a recorded run at 8 times speed." :
          scores[0].lost + scores[0].unpaged === 0 ? "When nothing breaks, the simple workflow does just as well." :
          `The simple workflow lost ${scores[0].lost} of ${scores[0].calls} calls. NoHeat Line lost ${scores[1].lost}.`}</p>
        <button className="plain" disabled={!pair} onClick={() => choose(pick)}>Play again</button>
      </div>
      <p className="fine">These are recordings of real test runs, not a simulation in your browser. The complaints are real. The outages were caused on purpose, and the ticket system and pager are stand-ins.</p>
    </section>
  );
}
