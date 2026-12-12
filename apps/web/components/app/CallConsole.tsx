"use client";
import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Line = { role: "agent" | "user"; text: string; at: string };

export interface CallSetup {
  contractId: string;
  kind: "maker" | "founder";
  day: string;
  breachId?: string;
  title: string;
  brief: string;
  payUsd: number;
  feeUsd: number;
  vars: Record<string, string | number>;
}

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

function Console({ s }: { s: CallSetup }) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [pay, setPay] = useState<{ before: number; after: number } | null>(null);
  const [note, setNote] = useState<string>("");
  const [error, setError] = useState<string>("");
  const meta = useRef({ id: "", startedAt: "", conversationId: "", outcome: "" });
  const linesRef = useRef<Line[]>([]);
  const push = (l: Line) => { linesRef.current = [...linesRef.current, l]; setLines(linesRef.current); };
  const base = `/api/contracts/${s.contractId}`;

  const conv = useConversation({
    clientTools: {
      record_explanation: async (p: { category?: string; from_hour?: number; to_hour?: number; venue?: string; statement?: string }) => {
        const r = await fetch(`${base}/explanations`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
          day: s.day, breachId: s.breachId, category: p.category, fromHour: p.from_hour, toHour: p.to_hour, venue: p.venue, statement: p.statement ?? "", callId: meta.current.id,
        }) });
        const j = await r.json();
        if (!r.ok) return `Could not record it: ${j.error}`;
        setPay({ before: j.payBefore, after: j.payAfter });
        setNote(j.accepted ? "Explanation checked out against the data." : "Explanation recorded, not supported by the data.");
        meta.current.outcome = j.accepted ? `Explanation accepted. Pay ${money(j.payBefore)} to ${money(j.payAfter)}.` : "Explanation recorded. Not supported by the data.";
        return j.say as string;
      },
      record_founder_decision: async (p: { choice?: string; release_pct?: number; statement?: string }) => {
        const r = await fetch(`${base}/founder`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
          day: s.day, choice: p.choice, releasePct: p.release_pct, statement: p.statement ?? "", callId: meta.current.id,
        }) });
        const j = await r.json();
        if (!r.ok) return `Could not record it: ${j.error}`;
        setPay({ before: j.payBefore, after: j.payAfter });
        setNote(p.choice === "approve_hold" ? "The founder approved the hold." : "The founder released money.");
        meta.current.outcome = `Founder decided: ${p.choice}. ${money(j.payAfter)} to the maker, ${money(j.heldAfter)} held.`;
        return j.say as string;
      },
    },
    onConnect: ({ conversationId }: { conversationId: string }) => { meta.current.conversationId = conversationId; },
    onMessage: (m: { message: string; source: "user" | "ai" }) => push({ role: m.source === "ai" ? "agent" : "user", text: m.message, at: new Date().toISOString() }),
    onError: (e: unknown) => setError(typeof e === "string" ? e : "The call dropped."),
    onDisconnect: async () => {
      if (!meta.current.id || !linesRef.current.length) return;
      await fetch(`${base}/calls`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        id: meta.current.id, kind: s.kind, day: s.day, breachId: s.breachId, startedAt: meta.current.startedAt,
        conversationId: meta.current.conversationId, transcript: linesRef.current, outcome: meta.current.outcome || undefined,
      }) });
      router.refresh();
    },
  } as Parameters<typeof useConversation>[0]);

  const start = async () => {
    setError(""); setLines([]); linesRef.current = []; setPay(null); setNote("");
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch { setError("Earnest needs your microphone for the call."); return; }
    const r = await fetch(`/api/eleven/signed-url?kind=${s.kind}`);
    const j = await r.json();
    if (!r.ok) { setError(j.error); return; }
    meta.current = { id: `call-${Date.now().toString(36)}`, startedAt: new Date().toISOString(), conversationId: "", outcome: "" };
    conv.startSession({ signedUrl: j.signedUrl, dynamicVariables: s.vars } as Parameters<typeof conv.startSession>[0]);
  };

  const live = conv.status === "connected" || conv.status === "connecting";
  return (
    <div className="cert"><div className="cert-in" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.3fr)", gap: "clamp(20px, 3vw, 44px)" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="h3">{s.title}</div>
        <p className="small" style={{ margin: 0, fontSize: 15 }}>{s.brief}</p>
        <div>
          <div className="small">Pay for the day</div>
          <div className="figure num" style={{ fontSize: 38, display: "flex", gap: 14, alignItems: "baseline", flexWrap: "wrap" }}>
            {pay && pay.before !== pay.after && <span style={{ textDecoration: "line-through", textDecorationColor: "var(--stamp)", color: "var(--quiet)", fontSize: 26 }}>{money(pay.before)}</span>}
            <span>{money(pay ? pay.after : s.payUsd)}</span>
          </div>
          <div className="small">of {money(s.feeUsd)}{note ? `. ${note}` : ""}</div>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          {!live
            ? <button type="button" className="btn btn-ink" onClick={start}>{s.kind === "maker" ? "Start the call with the maker" : "Start the call with the founder"}</button>
            : <button type="button" className="btn btn-line" onClick={() => conv.endSession()}>End the call</button>}
          <span className="small" aria-live="polite">{conv.status === "connecting" ? "Connecting" : conv.status === "connected" ? (conv.isSpeaking ? "Earnest is speaking" : "Listening") : ""}</span>
        </div>
        {error && <p className="small" style={{ color: "var(--stamp)", margin: 0 }}>{error}</p>}
        <p className="small" style={{ margin: 0 }}>The call runs in this browser. Whoever is at the microphone plays the {s.kind === "maker" ? "maker's desk" : "founder"}.</p>
      </div>
      <div className="transcript" aria-live="polite" style={{ alignContent: "start", minHeight: 160, borderLeft: "1px solid var(--rule)", paddingLeft: "clamp(16px, 2vw, 28px)" }}>
        {lines.length === 0 && <p className="small" style={{ margin: 0 }}>The transcript appears here as the call goes, and is saved with the day&rsquo;s statement when it ends.</p>}
        {lines.map((l, i) => (
          <p key={i} className={l.role} style={{ margin: 0 }}><span className="who">{l.role === "agent" ? "Earnest" : s.kind === "maker" ? "Maker" : "Founder"}</span>{l.text}</p>
        ))}
      </div>
    </div></div>
  );
}

export function CallConsole(props: { setup: CallSetup }) {
  return <ConversationProvider><Console s={props.setup} /></ConversationProvider>;
}
