import type { Metadata } from "next";
import Decide from "@/components/Decide";
import Top from "@/components/Top";

export const metadata: Metadata = { title: "Should the AI decide? | NoHeat Line", description: "Five real situations from public City Council hearings. Say how urgent each one is, then see what the phone agent's rules say. Picture each call coming in at 9 am on February 8, with 3°F outside." };
export default function Page() {
  return <><Top at="/decide" /><main className="tool"><h1>Should the AI decide?</h1><p className="lead">Five real situations from public City Council hearings. Say how urgent each one is, then see what the phone agent's rules say. Picture each call coming in at 9 am on February 8, with 3°F outside.</p><Decide /><div className="notes"><h2>What this does and does not show</h2><p>In the phone agent, a model only fills in facts. Fixed rules choose the urgency, so every choice can be explained. I never asked a model to choose the urgency, so this page cannot say which would do better.</p><p>On 11 short clips, the local model got 17 of 19 facts right. Simple word rules also got 17. That is a small set, and I used it while building.</p><p className="fine">Situations are retold in my words, without names. Source: <a href="https://citymeetings.nyc/">citymeetings.nyc</a>. Your choices are not sent or counted.</p></div></main></>;
}
