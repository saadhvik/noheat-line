import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--archivo", display: "swap" });
const title = "The day New York called for heat", description =
  "6,118 real heat complaints from one freezing day, and what happens to them when the software behind the phone breaks.";
const base = process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3218");
export const metadata: Metadata = { metadataBase: new URL(base), title: `${title} | NoHeat Line`, description, openGraph: { title, description, type: "website", siteName: "NoHeat Line" }, twitter: { card: "summary_large_image" } };
export const viewport: Viewport = { themeColor: "#0b1828" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={archivo.variable}><body>{children}</body></html>;
}
