"use client";
import { useState } from "react";
import { atRisk } from "@/lib/estimate";
import { NAMES } from "@/lib/open-test";
import { type Score as Result, score, type StormCall } from "@/lib/score";

export function Score({ storm }: { storm: StormCall[] }) {
  const [name, setName] = useState(""), [r, setR] = useState<Result | null>(null);
  const run = (label: string, text: string) => { setName(label); setR(score(storm, text)); };
  const seconds = (s: number | null) => (s === null ? "No pages" : `${s.toFixed(1)} s`);
  return (
    <div className="score">
      <div className="row">
        <label className="file">Score your results file<input type="file" accept=".csv,text/csv,text/plain" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 2e6) { setName(f.name); setR({ ok: false, why: "The file is over 2 MB. Results for this test are much smaller." }); } else run(f.name, await f.text()); e.target.value = ""; }} /></label>
        <label className="pick">or score one of mine <select value="" onChange={async (e) => { const k = e.target.value; if (k) try { run(NAMES[k], await (await fetch(`/open-test/${k}.csv`)).text()); } catch { setName(NAMES[k]); setR({ ok: false, why: "It couldn't be loaded. Check your connection." }); } }}>
          <option value="">Choose a recording</option>{Object.entries(NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <div aria-live="polite">{r && (r.ok ? <><h3>{name}</h3><dl className="facts">
        <div className={r.noTicket ? "hot" : ""}><dt>Calls with no ticket</dt><dd>{r.noTicket}</dd><p>of {r.calls}</p></div>
        <div className={r.unpaged ? "hot" : ""}><dt>Emergencies nobody was paged for</dt><dd>{r.unpaged}</dd><p>of {r.emergencies}</p></div>
        <div className={r.copies ? "hot" : ""}><dt>Duplicate tickets</dt><dd>{r.copies}</dd></div>
        <div><dt>Longest wait for a page</dt><dd>{seconds(r.pageMax)}</dd><p>half within {seconds(r.pageP50)}</p></div></dl></> : <p className="problem">Couldn&apos;t score {name}. {r.why}</p>)}</div>
      <p className="fine">Your file is scored in this browser and never uploaded. My recordings keep only the first ticket for each call, so they always show 0 duplicates here.</p>
    </div>
  );
}
export function Estimate() {
  const [calls, setCalls] = useState("60"), [mins, setMins] = useState("20"), n = atRisk(Number(calls), Number(mins));
  return (
    <div className="estimate">
      <div><label htmlFor="est-calls">Calls in an hour</label><input id="est-calls" inputMode="numeric" value={calls} onChange={(e) => setCalls(e.target.value.replace(/[^\d.]/g, "").slice(0, 7))} /></div>
      <div><label htmlFor="est-mins">Minutes the ticket system is down</label><input id="est-mins" inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value.replace(/[^\d.]/g, "").slice(0, 7))} /></div>
      <p className="big" aria-live="polite">About {n.toLocaleString("en-US")} {n === 1 ? "call" : "calls"} at risk</p>
      <p className="fine">An estimate: calls in an hour × minutes down ÷ 60. It assumes calls arrive evenly and nothing is saved or retried. With a queue, those calls wait instead of being lost.</p>
    </div>
  );
}
