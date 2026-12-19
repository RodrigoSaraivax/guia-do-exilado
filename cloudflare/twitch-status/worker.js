// Every 15 min (cron) asks Twitch if the channel is live and writes twitch.json to a separate status repo.
// The app reads that file from GitHub only, so app users never hit this Worker (the free plan's 100k/day is account-wide).
// Dashboard secrets: TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, GITHUB_TOKEN (fine-grained, Contents read/write on the status repo only).
// Optional vars: STATUS_REPO, STATUS_BRANCH, TWITCH_CHANNEL.

const DEFAULT_CHANNEL = 'zahduk';
// A repo of its own, so a leaked token can only touch this one file.
const DEFAULT_REPO = 'zahduk/guia-do-exilado-status';
const DEFAULT_BRANCH = 'main';
const STATUS_FILE = 'twitch.json';
const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9_./-]{1,100}$/;

class GitHubError extends Error {
  constructor(status) {
    super(`github HTTP ${status}`);
    this.status = status;
  }
}

function target(env) {
  const repo = env.STATUS_REPO || DEFAULT_REPO;
  const branch = env.STATUS_BRANCH || DEFAULT_BRANCH;
  if (!REPO_RE.test(repo) || !BRANCH_RE.test(branch) || branch.includes('..')) throw new Error('STATUS_REPO ou STATUS_BRANCH invalido');
  return { repo, branch };
}

let token = { value: '', expires: 0 };

async function getToken(env) {
  if (token.value && Date.now() < token.expires) return token.value;
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.TWITCH_CLIENT_ID,
      client_secret: env.TWITCH_CLIENT_SECRET,
      grant_type: 'client_credentials',
    }),
  });
  if (!res.ok) throw new Error('token HTTP ' + res.status);
  const data = await res.json();
  if (!data.access_token) throw new Error('token sem access_token');
  token = { value: data.access_token, expires: Date.now() + Math.max(60, (data.expires_in || 3600) - 300) * 1000 };
  return token.value;
}

async function queryStatus(env) {
  const channel = (env.TWITCH_CHANNEL || DEFAULT_CHANNEL).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const url = 'https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(channel) + '&first=1';
  let res = await fetch(url, { headers: { 'Client-Id': env.TWITCH_CLIENT_ID, Authorization: 'Bearer ' + (await getToken(env)) } });
  if (res.status === 401) {
    token = { value: '', expires: 0 };
    res = await fetch(url, { headers: { 'Client-Id': env.TWITCH_CLIENT_ID, Authorization: 'Bearer ' + (await getToken(env)) } });
  }
  if (!res.ok) throw new Error('streams HTTP ' + res.status);
  const data = await res.json();
  const s = (data.data || []).find((x) => x && x.type === 'live');
  return {
    live: !!s,
    title: s ? String(s.title || '').slice(0, 140) : '',
    game: s ? String(s.game_name || '').slice(0, 80) : '',
    viewers: s ? Number(s.viewer_count) || 0 : 0,
    updated: new Date().toISOString(),
  };
}

async function github(env, repo, method, path, body) {
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: {
      Authorization: 'Bearer ' + env.GITHUB_TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'guia-twitch-status',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new GitHubError(res.status);
  return res.json();
}

// One parentless commit, force-pushed: the branch never grows a history.
async function publish(env, status) {
  const { repo, branch } = target(env);
  const tree = await github(env, repo, 'POST', '/git/trees', {
    tree: [{ path: STATUS_FILE, mode: '100644', type: 'blob', content: JSON.stringify(status) + '\n' }],
  });
  const commit = await github(env, repo, 'POST', '/git/commits', { message: 'Twitch status', tree: tree.sha, parents: [] });
  await github(env, repo, 'PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: true });
}

export default {
  // The public URL is switched off; answer nothing so re-enabling it can't become a per-user poll again.
  async fetch() {
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event, env) {
    if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET || !env.GITHUB_TOKEN) throw new Error('segredos nao configurados');
    const status = await queryStatus(env);
    try {
      await publish(env, status);
    } catch (err) {
      // Shows in the Worker's logs; 401/403 usually means the token expired or lost access to the repo.
      console.error(`twitch status: GitHub write failed (${err instanceof GitHubError ? err.status : 'network'})`);
      throw err;
    }
  },
};

export { queryStatus, publish };
