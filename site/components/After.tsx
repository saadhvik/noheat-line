import a from "../data/aftermath.json";
const n = (x: number) => x.toLocaleString("en-US");
export default function After() {
  const rows = a.outcomes.filter(([, k]) => +k > 5) as [string, number][], top = Math.max(...rows.map((r) => r[1])), share = Math.round((a.again_within_7_days / a.closed_buildings) * 100);
  return (
    <section className="after-day" aria-labelledby="after-title">
      <div><h2 id="after-title">Closed, but was it fixed?</h2>
        <p>Most of that day's reports were closed because someone told the city the heat was back.</p>
        <p className="again"><b>{share}%</b><span>of buildings had another heat complaint within 7 days of the city closing one. That is {n(a.again_within_7_days)} of {n(a.closed_buildings)}.</span></p>
        <p className="fine">A new complaint doesn't prove the first was never fixed. It can come from another apartment, or the heat can fail again.</p></div>
      <div><table className="bars wide"><caption>How the city closed {n(a.problems)} heat and hot water problems reported on February 8, 2026</caption>
        <tbody>{rows.map(([label, k]) => <tr key={label}><th scope="row">{label}</th><td><span style={{ width: `${(k / top) * 100}%` }} /><b>{n(k)}</b></td></tr>)}</tbody></table>
        <p className="fine">Grouped from the city's own closing notes. One report can list more than one problem. {n(a.copied_from_first)} of these copy the outcome of an earlier complaint about the same building.</p></div>
    </section>
  );
}
