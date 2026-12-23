import type { Metadata } from "next";
import { Estimate, Score } from "@/components/Score";
import Top from "@/components/Top";
import data from "@/data/runs.json";
import { type Runs, stormOf } from "@/lib/open-test";

export const metadata: Metadata = { title: "Test your own agent | NoHeat Line", description: "The busiest hour of the storm as a test for any phone agent, with the scoring rules." };
export default function Page() {
  const storm = stormOf(data as unknown as Runs);
  return <><Top at="/open-test" /><main className="tool">
    <h1>Test your own agent</h1>
    <p className="lead">The busiest hour of the storm, squeezed into three and a half minutes. {storm.length} calls, {storm.filter((c) => c.emergency).length} of them emergencies.</p>
    <ol className="steps">
      <li><h2>Get the calls</h2><p>Each row has a call number, the second it comes in, whether it&apos;s an emergency, and a rough location.</p><p><a href="/open-test/storm.csv" download>Download the storm (CSV)</a></p></li>
      <li><h2>Break something</h2><p>Send each call to your agent on time. Take down your ticket system or your workflow tool from second 70 to second 140.</p></li>
      <li><h2>Write down what happened</h2><p>Add one line each time a ticket is created or someone is paged. If a call gets two tickets, write two lines.</p><pre>{"id,event,at_s\n1,ticket,2.4\n1,page,3.1"}</pre></li>
      <li><h2>Score it</h2><Score storm={storm} /></li>
    </ol>
    <section className="plainly" aria-labelledby="rules"><h2 id="rules">Scoring rules</h2><ul><li>A call with no ticket by the end is lost, even if someone was paged.</li><li>An emergency with no page counts as unpaged, even if it has a ticket.</li><li>Every ticket after the first for one call is a duplicate.</li><li>The wait is from the call to its first page. Unpaged calls are not in the wait times.</li></ul>
      <p className="fine">What counts as an emergency comes from my own rules: no heat while it was freezing outside. Speech and address matching are not part of this test.</p></section>
    <section className="plainly" aria-labelledby="est"><h2 id="est">What would an outage cost you?</h2><Estimate /></section>
  </main></>;
}
