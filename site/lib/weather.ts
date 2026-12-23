import { get } from "./city";

const WHERE = "latitude=40.78&longitude=-73.97&temperature_unit=fahrenheit&timezone=America%2FNew_York"; // Central Park

/** 24 hourly temperatures for one New York day, or null when nobody has them. */
export async function dayTemperatures(day: string, today: string): Promise<(number | null)[] | null> {
  const old = Date.parse(today) - Date.parse(day) > 80 * 864e5, host = old ? "archive-api.open-meteo.com/v1/archive" : "api.open-meteo.com/v1/forecast";
  try { return (await get(`https://${host}?${WHERE}&hourly=temperature_2m&start_date=${day}&end_date=${day}`, day === today ? 1800 : 86400)).hourly.temperature_2m; } catch { return null; }
}
export async function temperatureNow(): Promise<number | null> {
  try { return (await get(`https://api.open-meteo.com/v1/forecast?${WHERE}&current=temperature_2m`, 600)).current.temperature_2m; } catch { return null; }
}
/** New York wall clock right now, as YYYY-MM-DDTHH:MM. */
export const newYorkNow = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" }).format(new Date()).replace(" ", "T");
