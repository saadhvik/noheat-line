import Link from "next/link";
import Top from "@/components/Top";
export default function Missing() { return <><Top /><main className="tool"><h1>Page not found</h1><p className="lead">That link doesn&apos;t lead anywhere. <Link href="/#day-title">Check a building</Link> or <Link href="/">start from the storm</Link>.</p></main></>; }
