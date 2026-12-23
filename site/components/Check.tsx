"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

type Place = { bbl: string; bin?: string; label: string };
type Result = { bbl: string; violations: number; oldest: string | null; season: string; complaints: number; latest: string | null; months: { month: string; n: number }[] };
const day = (s: string) => new Date(`${s}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export default function Check() {
  const id = useId(), [text, setText] = useState(""), [places, setPlaces] = useState<Place[] | null>(null), [at, setAt] = useState(0), [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place | null>(null), [result, setResult] = useState<Result | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const asked = useRef(0);

  useEffect(() => {
    if (text.trim().length < 4 || text === place?.label) { setPlaces(null); return; }
    const stop = new AbortController(), wait = setTimeout(async () => {
      try {
        const d = await (await fetch(`/api/suggest?q=${encodeURIComponent(text)}`, { signal: stop.signal })).json();
        setError(d.error ? `${d.error} Try again in a minute.` : ""); setPlaces(d.places ?? null); setAt(0); setOpen(true);
      } catch (e) { if ((e as Error).name !== "AbortError") setError("Couldn't reach the address search. Check your connection."); }
    }, 180);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [text, place]);

  async function choose(p: Place) {
    const n = ++asked.current;
    setPlace(p); setText(p.label); setOpen(false); setResult(null); setError(""); setBusy(true);
    try {
      const r = await fetch(`/api/building?bbl=${p.bbl}&bin=${p.bin ?? ""}`), d = await r.json();
      if (n !== asked.current) return;
      if (r.ok) setResult(d); else setError(`${d.error} Try again in a minute.`);
    } catch { if (n === asked.current) setError("Couldn't load this building. Check your connection."); }
    if (n === asked.current) setBusy(false);
  }
  const list = open && places ? places : [], top = Math.max(1, ...(result?.months.map((m) => m.n) ?? []));
  return (
    <div className="check">
      <label htmlFor={`${id}q`}>New York City address</label>
      <div className="combo">
        <input id={`${id}q`} value={text} placeholder="350 5th Avenue, Manhattan" autoComplete="off" role="combobox" aria-expanded={list.length > 0} aria-controls={`${id}l`}
          aria-activedescendant={list[at] ? `${id}${at}` : undefined} aria-autocomplete="list" onChange={(e) => setText(e.target.value)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            if (!list.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length); }
            if (e.key === "Enter") { e.preventDefault(); choose(list[at]); }
          }} />
        <ul id={`${id}l`} role="listbox" aria-label="Matching addresses" hidden={!list.length}>
          {list.map((p, i) => <li key={p.bbl + p.label} id={`${id}${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(p)}>{p.label}</li>)}
        </ul>
      </div>
      <div className="answer" aria-live="polite">
        {error && <p className="problem">{error}</p>}
        {open && places?.length === 0 && !error && <p>No address matches that. Include the house number and street.</p>}
        {busy && <p>Looking up the city's records…</p>}
        {result && <>
          <dl>
            <div className={result.violations ? "hot" : ""}><dt>Open serious heat or hot water violations</dt><dd>{result.violations}</dd>{result.oldest && result.violations > 0 && <p>The oldest is from {day(result.oldest)}.</p>}</div>
            <div><dt>Heat complaints since {day(result.season)}</dt><dd>{result.complaints}</dd>{result.latest && <p>The latest came in on {day(result.latest)}.</p>}</div>
          </dl>
          {result.months.length > 1 && <table className="months"><caption>Months with complaints, past year</caption><tbody>
            {result.months.map((m) => <tr key={m.month}><th scope="row">{new Date(`${m.month}-15T12:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</th><td><span style={{ width: `${(m.n / top) * 100}%` }} /><b>{m.n}</b></td></tr>)}
          </tbody></table>}
          <p><Link href={`/building/${result.bbl}`}>See two years of records for this building</Link></p>
          <p className="fine">Counts cover the whole tax lot, which can hold more than one building. Complaints are what people reported, not proof.</p>
        </>}
      </div>
    </div>
  );
}
