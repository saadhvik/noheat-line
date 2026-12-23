import Link from "next/link";
const LINKS = [["/list", "Building list"], ["/heat-log", "Heat log"], ["/decide", "You decide"], ["/open-test", "Open test"]] as const;
export default function Top({ at }: { at?: string }) {
  return (
    <header className="top">
      <Link href="/" className="brand" aria-current={at === "/" ? "page" : undefined}>NoHeat Line</Link>
      <nav aria-label="Tools">{LINKS.map(([to, name]) => <Link key={to} href={to} aria-current={at === to ? "page" : undefined}>{name}</Link>)}</nav>
    </header>
  );
}
