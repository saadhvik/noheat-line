"use client";
import { useEffect, useRef, useState } from "react";
import { judge, type Reading, requestText, when } from "@/lib/heat";

const KEY = "noheat-log";
const nowInNewYork = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" }).format(new Date()).replace(" ", "T");

export default function Log() {
  const [address, setAddress] = useState(""), [readings, setReadings] = useState<Reading[]>([]), [ready, setReady] = useState(false);
  const [at, setAt] = useState(""), [inside, setInside] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setAt(nowInNewYork());
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (Array.isArray(s?.readings)) { setReadings(s.readings.filter((r: Reading) => typeof r?.at === "string" && typeof r.inside === "number")); setAddress(String(s.address ?? "")); }
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => { if (ready) try { localStorage.setItem(KEY, JSON.stringify({ address, readings })); } catch {} }, [address, readings, ready]);

  async function add(e: React.FormEvent) {
    e.preventDefault(); setNote("");
    const f = Number(inside);
    if (!inside.trim() || !Number.isFinite(f) || f < -20 || f > 120) { setError("Enter the room temperature in °F, between -20 and 120."); field.current?.focus(); return; }
    if (!at || at > nowInNewYork()) { setError("Pick a time that has already passed in New York."); return; }
    setBusy(true); setError("");
    let outside: number | null = null, why = "";
    try {
      const r = await fetch(`/api/weather?day=${at.slice(0, 10)}`), d = await r.json();
      if (r.ok) outside = d.hours?.[+at.slice(11, 13)] ?? null; else why = d.error;
    } catch {}
    setBusy(false);
    if (why) { setError(why); return; }
    setReadings((all) => [...all.filter((x) => x.at !== at), { at, inside: f, outside }].sort((a, b) => b.at.localeCompare(a.at)));
    setInside(""); setNote(`Added ${when(at)}.${outside === null ? " The outside temperature wasn't available." : ""}`); field.current?.focus();
  }
  const text = requestText(address, readings), low = readings.filter((r) => judge(r).verdict === "below").length;
  return (
    <>
      <form className="log-form no-print" onSubmit={add} noValidate>
        <div><label htmlFor="log-at">When, New York time</label><input id="log-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></div>
        <div><label htmlFor="log-in">Room temperature, °F</label><input id="log-in" ref={field} inputMode="decimal" value={inside} onChange={(e) => setInside(e.target.value)} aria-invalid={!!error} aria-describedby="log-msg" /></div>
        <button disabled={busy || !ready}>{busy ? "Adding…" : "Add reading"}</button>
      </form>
      <p id="log-msg" className={error ? "problem no-print" : "fine no-print"} aria-live="polite">{error || note || "Use a thermometer away from windows, doors and radiators."}</p>
      <div className="paper">
        <h2>Heat log</h2>
        <p className="address"><label htmlFor="log-place">Address and apartment</label><input id="log-place" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Shown on your printed log" maxLength={120} autoComplete="off" /></p>
        {readings.length ? <>
          <p className="sum">{low ? `${low} of ${readings.length} ${readings.length === 1 ? "reading was" : "readings were"} below the legal minimum.` : "No reading is below the legal minimum."}</p>
          <div className="scroll" tabIndex={0} role="region" aria-label="Your readings"><table className="grid"><thead><tr><th scope="col">When</th><th scope="col">Inside</th><th scope="col">Result</th><th scope="col">Legal minimum</th><th scope="col">Outside</th><th scope="col" className="no-print"><span className="sr">Remove</span></th></tr></thead>
            <tbody>{readings.map((r) => { const j = judge(r); return (
              <tr key={r.at}><th scope="row">{when(r.at)}, {r.at.slice(0, 4)}</th><td>{r.inside}°F</td>
                <td className={j.verdict === "below" ? "bad" : ""}>{{ below: `${j.short}°F too cold`, ok: "Meets the minimum", none: "No minimum then", unknown: "Can't tell" }[j.verdict]}</td>
                <td>{j.verdict === "unknown" ? "68°F if under 55°F outside" : j.need ? `${j.need}°F` : "None then"}</td><td>{r.outside === null ? "Not known" : `${Math.round(r.outside)}°F`}</td>
                <td className="no-print"><button type="button" className="plain" aria-label={`Remove ${when(r.at)}`} onClick={() => { setReadings((all) => all.filter((x) => x.at !== r.at)); setNote(`Removed ${when(r.at)}.`); }}>Remove</button></td></tr>); })}</tbody></table></div>
        </> : <p>No readings yet. Add one above, morning and night if you can. Readings you add show here.</p>}
        <p className="fine">Outside temperatures are hourly estimates for Central Park from <a href="https://open-meteo.com/">Open-Meteo</a>, so they can differ by a few degrees near you. This log is your own record. It isn't legal advice.</p>
      </div>
      {readings.length > 0 && <div className="row no-print">
        <button type="button" onClick={() => window.print()}>Print or save as PDF</button>
        {text && <button type="button" className="line" onClick={async () => { try { await navigator.clipboard.writeText(text); setNote("Copied. Paste it into your 311 complaint."); } catch { setNote("Couldn't copy. Select the text below instead."); } }}>Copy text for 311</button>}
      </div>}
      {text && <div className="no-print request"><h2>Text for your 311 complaint</h2><pre>{text}</pre><p>You send it yourself: use <a href="https://portal.311.nyc.gov/">the 311 website</a> or call 311. Nothing is sent from this page.</p></div>}
    </>
  );
}
