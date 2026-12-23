import Link from "next/link";
import After from "@/components/After";
import Areas from "@/components/Areas";
import Break from "@/components/Break";
import Call from "@/components/Call";
import Check from "@/components/Check";
import Storm from "@/components/Storm";
import Top from "@/components/Top";
import { legalMinimumAt } from "@/lib/heat";
import { newYorkNow, temperatureNow } from "@/lib/weather";

export const revalidate = 600;

const BROKE: [string, string][] = [
  ["The safe version was hiding a fault", "No call was lost, so it looked perfect. But most pages were going out through the emergency backup, because one slow ticket held up fifteen others. Each sender now works alone."],
  ["It refused every caller and looked healthy", "The voice framework turns calls away when the computer is busy. Nothing showed an error. It now counts the calls in progress instead."],
  ["“No heat and I smell gas” was not treated as danger", "The rule that ignores “no gas smell” saw the word “no” and cancelled the warning. Now a “no” only counts right next to the hazard."],
  ["The model made up answers", "Nobody mentioned a baby or a sick person, so it wrote down that there was none. Its answers are now checked against the caller's own words."],
  ["A wave of repeat pages blocked everyone else", "1,349 repeat pages kept one urgent ticket waiting for almost four minutes. One sender now always takes the oldest ticket."],
  ["Help was sent to the wrong building", "East 14th Street became West 14th Street. The first version mixed up 15 of 3,237 real addresses. On a day it had never seen, the fixed version mixed up none of 2,890."],
];

export default async function Page() {
  const now = newYorkNow(), outside = await temperatureNow(), minimum = legalMinimumAt(now, outside), night = +now.slice(11, 13) >= 22 || +now.slice(11, 13) < 6;
  const out = outside === null ? null : Math.round(outside), summer = +now.slice(5, 7) >= 6 && +now.slice(5, 7) <= 9;
  return (
    <main>
      <Top at="/" />
      <Storm />
      <Areas />
      <Break />
      <section className="all" aria-labelledby="all-title">
        <h2 id="all-title">Everything failing at once</h2>
        <p>Three busy hours of real complaints, squeezed into ten minutes. The ticket system went down, its replies failed at random, and n8n was killed.</p>
        <div className="scroll"><table>
          <thead><tr><td /><th scope="col">Simple workflow</th><th scope="col">NoHeat Line</th></tr></thead>
          <tbody>
            <tr><th scope="row">Calls that never got a ticket</th><td>384 of 1,397</td><td>0</td></tr>
            <tr><th scope="row">Emergencies nobody was paged for</th><td>440 of 1,341</td><td>0</td></tr>
            <tr><th scope="row">Duplicate tickets</th><td>41</td><td>0</td></tr>
          </tbody></table></div>
        <p className="fine">n8n was down for 27.5 seconds in the simple run and 27.6 in the other. Both ran on an otherwise idle laptop.</p>
      </section>
      <section className="follow" aria-labelledby="follow-title">
        <div><h2 id="follow-title">Follow one call</h2><p>The tenant hung up halfway through. Here is what the agent did with it.</p></div>
        <Call />
      </section>
      <After />
      <section className="day" aria-labelledby="day-title">
        <div className="day-words">
          <h2 id="day-title">Check a building</h2>
          <p>Look up any New York City address in the city's own records.</p>
          <div className="law"><b>{minimum ? `${minimum}°F` : "None"}</b><p>{minimum
            ? <>is the lowest legal indoor temperature in New York right now, {night ? "as it is every night from October to May" : out === null ? "if it's under 55°F outside" : `with ${out}°F outside`}.</>
            : <>is the legal minimum indoors right now, because {summer ? "heat season runs from October to May" : `it's ${out}°F outside`}.</>} No heat? Call 311. In danger? Call 911.</p></div>
          <p><Link href="/list">Check a whole list of buildings</Link> or <Link href="/heat-log">keep a log of how cold it is</Link>.</p>
        </div>
        <Check />
      </section>
      <section className="broke" aria-labelledby="broke-title">
        <h2 id="broke-title">What broke while I built it</h2>
        <div>{BROKE.map(([q, a]) => <article key={q}><h3>{q}</h3><p>{a}</p></article>)}</div>
      </section>
      <footer>
        <p><b>What is real:</b> every complaint, address record and violation comes from <a href="https://opendata.cityofnewyork.us/">NYC Open Data</a>. Map positions are rounded to about 100 metres.</p>
        <p><b>What is not:</b> there are no customers, and nobody is sent out. The agent takes 10 to 20 seconds to answer on my laptop, which is too slow for a real line. Claude is wired in but has not been tested yet; the results here use fixed rules and a small local model.</p>
        <p>Built by <a href="https://saadhvik.github.io">Saadhvik Muddana</a> with LiveKit, n8n, Python, Postgres and Next.js. Not connected to the City of New York. Address search by <a href="https://geosearch.planninglabs.nyc/">NYC Planning Labs</a>. Weather by <a href="https://open-meteo.com/">Open-Meteo</a>. Population from the 2020 Census.</p>
      </footer>
    </main>
  );
}
