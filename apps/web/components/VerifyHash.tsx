"use client";
import { useState } from "react";

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function VerifyHash({ canonical, expected, fileName }: { canonical: string; expected: string; fileName: string }) {
  const [state, setState] = useState<"idle" | "ok" | "bad">("idle");
  const [got, setGot] = useState("");
  const run = async () => {
    const h = await sha256(canonical);
    setGot(h);
    setState(h === expected ? "ok" : "bad");
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([canonical], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = fileName; a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btn btn-line" onClick={run} style={{ minHeight: 40, fontSize: 14.5 }}>Check the hash in your browser</button>
        <button type="button" className="btn btn-line" onClick={download} style={{ minHeight: 40, fontSize: 14.5, borderColor: "transparent", textDecoration: "underline", textUnderlineOffset: 4 }}>Download the evidence</button>
      </div>
      <p aria-live="polite" className="small" style={{ margin: 0, minHeight: 21 }}>
        {state === "ok" && <span style={{ color: "var(--ink)" }}>Your browser hashed {canonical.length.toLocaleString("en-US")} bytes of evidence and got the same sha256 as the memo.</span>}
        {state === "bad" && <span style={{ color: "var(--stamp)" }}>Mismatch: got {got.slice(0, 16)}…</span>}
      </p>
    </div>
  );
}
