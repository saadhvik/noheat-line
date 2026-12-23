"use client";
import { useState } from "react";
import data from "../data/debate.json";

const LEVELS = ["Leave now and call 911", "Wake someone up now", "Open a ticket for today", "Wait for office hours"];
const CASES: Record<string, [string, string]> = {
  "after-surgery": ["A tenant had surgery last week and has had no hot water for three days.", "The rule puts every hot water call on today's list, even this one. It never looks at who is asking. That may be too simple."],
  "weekend-cancer-patient": ["A tenant with cancer went a whole weekend without heat.", "Illness or freezing weather is enough to wake someone up. The law doesn't rank calls. I chose that."],
  "seniors-not-turned-on": ["Someone says older tenants were told the heat stays off unless they sign new leases.", "The rule sees older people and no heat. It doesn't notice that this may be a legal problem, not a broken boiler."],
  "not-no-heat": ["A tenant says the problem isn't missing heat. The apartment gets too much.", "This answer is wrong. The local model wrote down “no hot water”, and the rule trusted it. A good rule can't fix a wrong fact."],
  "inadequate-and-co": ["Someone describes weak heat, no hot water, and tenants already poisoned by carbon monoxide from a faulty boiler.", "The words “carbon monoxide” trigger this before any model runs. The poisoning was in the past, so it may be a false alarm. I chose false alarms over missed ones."],
};
const FACTS: Record<string, string> = { no_hot_water: "no hot water", no_heat: "no heat", both: "no heat and no hot water", apartment: "one apartment", building: "whole building" };
const facts = (f: { problem?: string; scope?: string; vulnerable?: boolean }) => [f.problem && FACTS[f.problem], f.scope && FACTS[f.scope], f.vulnerable && "someone vulnerable at home"].filter(Boolean).join(", ");

export default function Decide() {
  const [picks, setPicks] = useState<Record<string, number>>({}), done = data.filter((c) => c.id in picks), agree = done.filter((c) => picks[c.id] === c.level).length;
  return (
    <>
      <ol className="cases">{data.map((c) => { const mine = picks[c.id]; return (
        <li key={c.id}><fieldset><legend>{CASES[c.id][0]}</legend>
          <div className="levels">{LEVELS.map((name, i) => <label key={name}><input type="radio" name={c.id} checked={mine === i} onChange={() => setPicks({ ...picks, [c.id]: i })} /><span>{name}</span></label>)}</div></fieldset>
          <div aria-live="polite">{mine !== undefined && <div className="verdict">
            <p className="big">{mine === c.level ? "The rules agree with you." : `The rules say: ${LEVELS[c.level].toLowerCase()}.`}</p>
            <p><b>Why:</b> {c.reasons.join(", ").replace(/(\d)F\b/g, "$1°F")}.</p>
            <p><b>What the local model wrote down:</b> {facts(c.facts)}.</p>
            <p>{CASES[c.id][1]}</p></div>}</div></li>); })}</ol>
      <p className="sum" aria-live="polite">{done.length === data.length ? `You and the rules agreed on ${agree} of ${data.length}.` : `${done.length} of ${data.length} decided`}</p>
    </>
  );
}
