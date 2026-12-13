import Link from "next/link";
import { fmtTime, type View } from "@/lib/data";
import { plural } from "@/lib/ledger";
import { AGENT_RUNS_URL, agentRuns, type AgentRun } from "@/lib/runs";
import { PARTY_LABEL, noticesOf } from "@/lib/notices";

const STOPPED_AFTER_MIN = 15;

function ago(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 1) return "less than a minute ago";
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return `${Math.floor(h / 24)} days ago`;
}

const since = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit" }) + " UTC";

function currentRun(runs: AgentRun[]) {
  const run = runs.find((r) => r.status === "in_progress");
  if (!run) return "No run is in progress right now.";
  const how = run.event === "schedule" ? "GitHub's schedule started it." : run.event === "workflow_dispatch" ? "The previous run queued it, or someone started it by hand." : `It was started by ${run.event}.`;
  return <>The current run has been going since {since(run.runStartedAt ?? run.createdAt)}. {how} <a className="link" href={run.htmlUrl}>Open it</a>.</>;
}

function nextRun(runs: AgentRun[]) {
  const queued = runs.find((r) => r.status !== "in_progress" && r.status !== "completed");
  if (queued) return "The next run is queued.";
  return runs.some((r) => r.status === "in_progress") ? "The current run queues the next one when it ends." : "No run is queued.";
}

/** Whether the agent is running on its own, from its latest reading and its latest GitHub runs. */
export async function AgentStatus({ v, now = Date.now() }: { v: View; now?: number }) {
  if (v.source === "preview") {
    return (
      <p className="small agent-status" style={{ marginTop: 18, maxWidth: "46em" }}>
        This sample is generated data. The live contracts are read by the agent every 2 to 9 minutes. <Link className="link" href="/app">See the live contracts</Link>
      </p>
    );
  }
  const today = v.days[v.days.length - 1];
  const cov = today?.judgment.coverage;
  const last = v.lastReadingAt ? new Date(v.lastReadingAt).getTime() : null;
  const age = last === null ? null : now - last;
  const stopped = age === null || age > STOPPED_AFTER_MIN * 60_000;
  const [runs, notices] = await Promise.all([agentRuns(), noticesOf(v)]);
  const lastNotice = notices[0];
  return (
    <section className="agent-status" aria-labelledby="agent-status-h" style={{ marginTop: 18 }}>
      <h2 id="agent-status-h" className="small" style={{ fontWeight: 540, color: "var(--ink)", margin: "0 0 8px" }}>The agent</h2>
      <dl className="kv">
        <dt>Last reading</dt>
        <dd>
          {last === null ? "None yet." : <><span className="num">{ago(age!)}</span>, at <span className="num">{fmtTime(v.lastReadingAt!)}</span>.</>}
          {stopped && <> <b style={{ color: "var(--stamp)", fontWeight: 540 }}>{last === null ? "The agent hasn't recorded anything for this contract yet." : `The agent looks stopped: nothing recorded for more than ${STOPPED_AFTER_MIN} minutes.`}</b></>}
        </dd>
        <dt>Today</dt>
        <dd className="num">
          {today ? `${today.judgment.sampleCount.toLocaleString("en-US")} reading${today.judgment.sampleCount === 1 ? "" : "s"}` : "No readings"}
          {cov ? (cov.hours > 0 ? `, ${cov.recorded} of ${plural(cov.hours, "contract hour")} recorded so far` : ", no contract hour has ended yet") : ""}
        </dd>
        <dt>Runs</dt>
        <dd>
          {runs === null ? "GitHub didn't answer, so the runs can't be shown right now." : <>{currentRun(runs)} {nextRun(runs)}</>}
          {" "}<a className="link" href={AGENT_RUNS_URL}>All agent runs on GitHub</a>
        </dd>
        <dt>Last notice</dt>
        <dd>
          {lastNotice
            ? <>{ago(now - new Date(lastNotice.at).getTime())}, to {lastNotice.to.map((p) => PARTY_LABEL(v, p)).join(" and ")}: {lastNotice.subject}. </>
            : "None in the last 36 hours. "}
          <Link className="link" href={`/app/contracts/${v.contract.id}/notices`}>All notices</Link>
        </dd>
      </dl>
    </section>
  );
}
