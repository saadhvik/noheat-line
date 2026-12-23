import type { Metadata } from "next";
import Log from "@/components/Log";
import Top from "@/components/Top";

export const metadata: Metadata = { title: "Heat log | NoHeat Line", description: "Write down how cold your home is. Each reading is checked against the legal minimum for that hour, and the log is ready to print." };
export default function Page() {
  return <><Top at="/heat-log" /><main className="tool"><h1>Heat log</h1><p className="lead">Write down how cold your home is. Each reading is checked against the legal minimum for that hour, and the log is ready to print.</p><p className="fine no-print">Your readings and address stay in this browser. No one else can see them.</p><Log /></main></>;
}
