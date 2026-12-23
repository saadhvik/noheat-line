import type { StormCall } from "./score.ts";
import type { Row } from "./playback.ts";
export type Runs = { runs: Record<string, { outage: number[]; rows: Row[] }> };
export const NAMES: Record<string, string> = { "none-naive": "Simple workflow, nothing breaks", "none-hardened": "NoHeat Line, nothing breaks", "crm-naive": "Simple workflow, ticket system down",
  "crm-hardened": "NoHeat Line, ticket system down", "n8n-naive": "Simple workflow, n8n down", "n8n-hardened": "NoHeat Line, n8n down" };

/** The calls every agent has to handle. Runs start a call within moments of each other, so the earliest start is used. */
export function stormOf({ runs }: Runs): StormCall[] {
  const all = Object.values(runs);
  return all[0].rows.map((r, i) => ({ id: String(i + 1), at: Math.min(...all.map((x) => x.rows[i][0])), emergency: r[3] === 1 }));
}
export const stormCsv = (d: Runs) => ["id,at_s,emergency,lon,lat", ...stormOf(d).map((c, i) => [c.id, c.at, +c.emergency, d.runs[Object.keys(d.runs)[0]].rows[i][1] ?? "", d.runs[Object.keys(d.runs)[0]].rows[i][2] ?? ""].join(","))].join("\n");
export const resultCsv = (rows: Row[]) => ["id,event,at_s", ...rows.flatMap((r, i) => [r[4] !== null && `${i + 1},ticket,${r[4]}`, r[5] !== null && `${i + 1},page,${r[5]}`].filter(Boolean))].join("\n");
