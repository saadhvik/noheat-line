import type { Metadata } from "next";
import List from "@/components/List";
import Top from "@/components/Top";

export const metadata: Metadata = { title: "Morning building list | NoHeat Line", description: "See which of your buildings have new heat complaints or open violations. Paste the addresses once, then just open this page each morning." };
export default function Page() {
  return <><Top at="/list" /><main className="tool"><h1>Morning building list</h1><p className="lead">See which of your buildings have new heat complaints or open violations. Paste the addresses once, then just open this page each morning.</p><List /></main></>;
}
