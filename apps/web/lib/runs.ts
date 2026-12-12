/** The agent's GitHub Actions runs, read from GitHub's public API. */

export interface AgentRun {
  id: number;
  status: string;
  conclusion: string | null;
  event: string;
  createdAt: string;
  runStartedAt: string | null;
  updatedAt: string;
  htmlUrl: string;
  headSha: string;
}

export const AGENT_RUNS_URL = "https://github.com/barisparlakk/earnest/actions/workflows/agent.yml";
const API = "https://api.github.com/repos/barisparlakk/earnest/actions/workflows/agent.yml/runs?per_page=6";

/** The latest runs of the agent workflow, newest first, or null when GitHub can't be reached. Never throws. */
export async function agentRuns(): Promise<AgentRun[] | null> {
  try {
    const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "earnest-site" };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const res = await fetch(API, { headers, next: { revalidate: 300 } });
    if (!res.ok) return null;
    const body = (await res.json()) as { workflow_runs?: Record<string, unknown>[] };
    if (!Array.isArray(body.workflow_runs)) return null;
    return body.workflow_runs.map((r) => ({
      id: Number(r.id),
      status: String(r.status ?? ""),
      conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
      event: String(r.event ?? ""),
      createdAt: String(r.created_at ?? ""),
      runStartedAt: typeof r.run_started_at === "string" ? r.run_started_at : null,
      updatedAt: String(r.updated_at ?? ""),
      htmlUrl: String(r.html_url ?? ""),
      headSha: String(r.head_sha ?? ""),
    }));
  } catch {
    return null;
  }
}
