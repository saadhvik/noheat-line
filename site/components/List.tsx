"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { changes, csv, type Line, remember, type Saved, type Seen, type Unmatched } from "@/lib/list";
import { save } from "./save";

type Answer = { today: string; buildings: Line[]; ask: { typed: string; choices: { bbl: string; label: string }[] }[]; missing: Unmatched[]; left: number; same: number };
const KEY = "noheat-list", EXAMPLE = "350 5th Avenue, Manhattan\n1 Centre Street, Manhattan\n100 Broadway\n9999 Grand Concourse, Bronx";
const day = (s: string) => new Date(`${s}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const signed = (n: number, one: string, many: string) => `${Math.abs(n)} ${n > 0 ? "more" : "fewer"} ${Math.abs(n) === 1 ? one : many}`;

export default function List() {
  const [text, setText] = useState(""), [answer, setAnswer] = useState<Answer | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [moved, setMoved] = useState<{ since: string; by: Seen } | null>(null), asked = useRef(0), box = useRef<HTMLTextAreaElement>(null);

  async function check(list: string) {
    const n = ++asked.current;
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/list", { method: "POST", body: list }), d = await r.json();
      if (n !== asked.current) return;
      if (!r.ok) setError(r.status === 400 || r.status === 413 ? d.error : `${d.error} Try again in a minute.`);
      else {
        const found = d as Answer, next = remember(read(), found.today, found.buildings, list);
        setMoved(next.base ? { since: next.base.on, by: changes(found.buildings, next.base.seen) } : null);
        setAnswer(found); write(next);
      }
    } catch { if (n === asked.current) setError("Couldn't reach the site. Check your connection and try again."); }
    if (n === asked.current) setBusy(false);
  }
  useEffect(() => { const old = read(); if (old?.text) { setText(old.text); check(old.text); } }, []);

  const pick = (typed: string, label: string) => { const next = text.split(/\r?\n/).map((l) => (l.trim() === typed ? label : l)).join("\n"); setText(next); check(next); };
  const count = text.split(/\r?\n/).filter((l) => l.trim()).length;
  return (
    <>
      <form className="paste no-print" onSubmit={(e) => { e.preventDefault(); if (text.trim()) check(text); else { setError("Paste at least one address."); box.current?.focus(); } }}>
        <label htmlFor="addresses">Addresses, one on each line</label>
        <textarea id="addresses" ref={box} rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} aria-describedby="addresses-help" spellCheck={false} />
        <p id="addresses-help" className="fine">Up to 50. Your list is saved in this browser and checked again each time you open this page.</p>
        <div className="row"><button disabled={busy}>{busy ? "Checking…" : count > 1 ? `Check ${Math.min(count, 50)} addresses` : "Check addresses"}</button>
          {!text && <button type="button" className="plain" onClick={() => { setText(EXAMPLE); check(EXAMPLE); }}>Try an example</button>}
          {text && !busy && <button type="button" className="plain" onClick={() => { asked.current++; setText(""); setAnswer(null); setMoved(null); setError(""); try { localStorage.removeItem(KEY); } catch {} box.current?.focus(); }}>Clear list</button>}
        </div>
      </form>
      <div aria-live="polite">
        {error && <p className="problem">{error}</p>}
        {answer && <p className="sum">{answer.buildings.length ? `${answer.buildings.length} found. ${answer.buildings.filter((b) => b.week).length || "None"} with new complaints this week.` : "No addresses matched."}
          {answer.left > 0 && ` ${answer.left} left out, because the limit is 50.`}{answer.same > 0 && ` ${answer.same} pointed to a building already on the list.`}</p>}
      </div>
      {answer && answer.ask.length > 0 && <div className="ask"><h2>Which one did you mean?</h2>
        {answer.ask.map((a) => <fieldset key={a.typed}><legend>{a.typed}</legend>{a.choices.map((c) => <button key={c.bbl} type="button" onClick={() => pick(a.typed, c.label)}>{c.label}</button>)}</fieldset>)}</div>}
      {answer && answer.missing.length > 0 && <div className="ask"><h2>Not found</h2><ul>{answer.missing.map((m) => <li key={m.typed}><b>{m.typed}</b> {m.why}.</li>)}</ul></div>}
      {answer && answer.buildings.length > 0 && <>
        {moved && <p className="sum">{Object.keys(moved.by).length ? `Changed since ${day(moved.since)}: ${Object.keys(moved.by).length}` : `Nothing has changed since ${day(moved.since)}.`}</p>}
        <div className="scroll" tabIndex={0} role="region" aria-label="Your buildings"><table className="grid">
          <caption>Most complaints this week first, then most open violations</caption>
          <thead><tr><th scope="col">Building</th><th scope="col">Complaints, last 7 days</th><th scope="col">Since October 1</th><th scope="col">Open serious violations</th></tr></thead>
          <tbody>{answer.buildings.map((b) => { const m = moved?.by[b.bbl]; return (
            <tr key={b.bbl}><th scope="row"><Link href={`/building/${b.bbl}`}>{b.label}</Link>
              {m && <small className="moved">{[m.season && signed(m.season, "complaint", "complaints"), m.violations && signed(m.violations, "open violation", "open violations")].filter(Boolean).join(", ")}</small>}</th>
              <td className={b.week ? "bad" : ""}>{b.week}</td><td>{b.season}{b.latest && <small>last {day(b.latest)}</small>}</td><td className={b.violations ? "bad" : ""}>{b.violations}{b.oldest && <small>oldest {day(b.oldest)}</small>}</td></tr>); })}</tbody>
        </table></div>
        <div className="row"><button type="button" onClick={() => save(`heat-list-${answer.today}.csv`, "\ufeff" + csv(answer.buildings, [...answer.ask.map((a) => ({ typed: a.typed, why: "More than one match" })), ...answer.missing]), "text/csv")}>Download spreadsheet</button></div>
        <p className="fine">Counts cover the whole tax lot, which can hold more than one building. Complaints are what people reported, not proof. City records can lag by a day.</p>
      </>}
    </>
  );
}
function read(): Saved | null { try { const s = JSON.parse(localStorage.getItem(KEY) ?? "null"); return typeof s?.text === "string" && s.seen && typeof s.seen === "object" ? s : null; } catch { return null; } }
function write(s: Saved) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }
