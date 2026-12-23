import a from "../data/aftermath.json";
import storm from "../data/storm.json";
import { title } from "@/lib/match";

// 2020 Census, U.S. Census Bureau.
const PEOPLE: Record<string, number> = { BRONX: 1472654, BROOKLYN: 2736074, MANHATTAN: 1694251, QUEENS: 2405464, "STATEN ISLAND": 495747 };
export default function Areas() {
  const rows = Object.entries(storm.boroughs as Record<string, number>).map(([name, n]) => ({ name, n, per: (n / PEOPLE[name]) * 10000 })).sort((x, y) => y.per - x.per);
  return (
    <section className="areas" aria-labelledby="areas-title">
      <div><h2 id="areas-title">The Bronx was hit hardest</h2><p>Brooklyn had slightly more complaints. For its size, the Bronx had almost twice as many.</p></div>
      <div>
        <table className="bars"><caption>Heat complaints for every 10,000 people, February 8, 2026</caption>
          <thead className="sr"><tr><th scope="col">Borough</th><th scope="col">For every 10,000 people</th><th scope="col">Complaints</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.name}><th scope="row">{title(r.name)}</th><td><span style={{ width: `${(r.per / rows[0].per) * 100}%` }} /><b>{r.per.toFixed(1)}</b></td><td>{r.n.toLocaleString("en-US")} in all</td></tr>)}</tbody></table>
        <details><summary>All {a.zips.length} ZIP codes</summary><div className="scroll zips" tabIndex={0} role="region" aria-label="Complaints by ZIP code"><table className="grid"><thead><tr><th scope="col">ZIP code</th><th scope="col">Borough</th><th scope="col">Complaints</th></tr></thead>
          <tbody>{a.zips.map(([zip, boro, n], i) => <tr key={i}><th scope="row">{zip ?? "Not given"}</th><td>{boro}</td><td>{n}</td></tr>)}</tbody></table></div></details>
      </div>
    </section>
  );
}
