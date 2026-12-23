"use client";
import { useState } from "react";
export default function CopyLink() {
  const [said, say] = useState("");
  return <div className="row"><button type="button" className="line" onClick={() => navigator.clipboard.writeText(location.href).then(() => say("Link copied."), () => say("Couldn't copy. Use the address bar."))}>Copy link to this page</button><span aria-live="polite">{said}</span></div>;
}
