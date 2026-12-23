"use client";
export default function Broken({ reset }: { reset: () => void }) {
  return <main className="tool"><h1>City records aren&apos;t answering</h1><p className="lead">This page reads live city data, and it didn&apos;t load. Try again in a minute.</p><div className="row"><button onClick={reset}>Try again</button></div></main>;
}
