// POST /api/refresh: starts the GitHub Actions refresh, at most once per 10 minutes for everyone.
// GET  /api/refresh: when the last refresh started and whether it is still running.
// The cooldown is read from GitHub's own run list, so no storage is needed.
// Env (Pages secrets): GH_TOKEN = fine-grained token, this repo only, Actions read and write. GH_REPO = "owner/name".
export const COOLDOWN_MS = 10 * 60 * 1000;
const WORKFLOW = 'refresh.yml';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function gh(env, path, init = {}) {
  return fetch(`https://api.github.com/repos/${env.GH_REPO}/actions/workflows/${WORKFLOW}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'popdex-analytics', 'x-github-api-version': '2022-11-28', ...init.headers },
  });
}

// The decision, kept pure so it can be tested without GitHub.
export function decide(run, now) {
  if (!run) return { ok: true };
  if (run.status !== 'completed') return { ok: false, code: 409, reason: 'running', started: run.created_at };
  const wait = Date.parse(run.created_at) + COOLDOWN_MS - now;
  if (wait > 0) return { ok: false, code: 429, reason: 'cooldown', retryInSeconds: Math.ceil(wait / 1000), started: run.created_at };
  return { ok: true };
}

// GitHub's answer is reused for 15 s, so hammering this endpoint cannot burn the token's 5,000 calls/hour.
// ponytail: per-isolate memo; a flood spread over many Cloudflare isolates still reaches GitHub. Add a WAF rate limit if that ever happens.
export const MEMO_MS = 15000;
let memo = { at: 0, run: null };
async function latest(env) {
  if (Date.now() - memo.at < MEMO_MS) return memo.run;
  const r = await gh(env, '/runs?per_page=1');
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const run = (await r.json()).workflow_runs?.[0];
  memo = { at: Date.now(), run: run ? { status: run.status, conclusion: run.conclusion, created_at: run.created_at, event: run.event } : null };
  return memo.run;
}

export async function onRequestGet({ env }) {
  try { return json({ last: await latest(env), cooldownMinutes: COOLDOWN_MS / 60000 }); }
  catch (e) { return json({ error: e.message }, 502); }
}

export async function onRequestPost({ env }) {
  try {
    const d = decide(await latest(env), Date.now());
    if (!d.ok) return json(d, d.code);
    const r = await gh(env, '/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }), headers: { 'content-type': 'application/json' } });
    if (r.status !== 204) return json({ error: `GitHub ${r.status}` }, 502);
    memo = { at: Date.now(), run: { status: 'queued', created_at: new Date().toISOString(), event: 'workflow_dispatch' } }; // GitHub lists the new run a few seconds late
    return json({ started: true }, 202);
  } catch (e) { return json({ error: e.message }, 502); }
}
