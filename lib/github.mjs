// Read-only GitHub, through the Sprites connector when there is one.

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function makeGitHub(cfg) {
  const base = cfg.base.replace(/\/$/, '');
  let calls = 0;

  async function get(path) {
    calls += 1;
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'leftovers-fridge',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (cfg.devToken) headers.Authorization = `Bearer ${cfg.devToken}`;
    let res;
    try {
      res = await fetch(base + path, { headers, signal: AbortSignal.timeout(12000) });
    } catch (err) {
      throw new GitHubError(0, `GitHub did not answer (${err.name})`);
    }
    if (res.status === 404) throw new GitHubError(404, 'not found');
    if (res.status === 403 || res.status === 429) {
      const body = await res.text();
      throw new GitHubError(res.status, /rate limit/i.test(body) ? 'rate limit' : 'refused');
    }
    if (res.status === 409) return { json: [], link: '' }; // empty repository
    if (!res.ok) throw new GitHubError(res.status, `GitHub said ${res.status}`);
    return { json: await res.json(), link: res.headers.get('link') || '' };
  }

  // The last page number in a Link header, when per_page=1, is the item count.
  function lastPage(link) {
    const m = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link);
    return m ? Number(m[1]) : null;
  }

  return {
    get calls() {
      return calls;
    },

    async owner(login) {
      const { json } = await get(`/users/${login}`);
      return {
        login: json.login,
        name: json.name || json.login,
        avatar: json.avatar_url,
        kind: json.type === 'Organization' ? 'org' : 'person',
        repos: json.public_repos,
        since: json.created_at,
      };
    },

    // Public repositories the account owns, most recently pushed first.
    async repos(login, pages = 3) {
      const page = (n) => get(`/users/${login}/repos?per_page=100&sort=pushed&type=owner&page=${n}`).then((r) => r.json);
      const first = await page(1);
      if (first.length < 100 || pages < 2) return first;
      const more = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2)));
      return [first, ...more].flat();
    },

    // How many commits, and what the last one said.
    async lastWords(full) {
      const { json, link } = await get(`/repos/${full}/commits?per_page=1`);
      const c = json[0];
      if (!c) return { commits: 0, message: '', at: null };
      return {
        commits: lastPage(link) || 1,
        message: (c.commit?.message || '').split('\n')[0].slice(0, 120),
        at: c.commit?.committer?.date || c.commit?.author?.date || null,
      };
    },

    async readme(full) {
      try {
        const { json } = await get(`/repos/${full}/readme`);
        const text = Buffer.from(json.content || '', 'base64').toString('utf8');
        return text.slice(0, 2400);
      } catch (err) {
        if (err.status === 404) return '';
        throw err;
      }
    },

    // Top two levels of the default branch: enough to know what is in the box.
    async tree(full, branch) {
      try {
        const { json } = await get(`/repos/${full}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
        return (json.tree || [])
          .filter((t) => t.type === 'blob' && t.path.split('/').length <= 3)
          .map((t) => t.path)
          .slice(0, 400);
      } catch (err) {
        if (err.status === 404) return [];
        throw err;
      }
    },

    async recentCommits(full, n = 6) {
      const { json } = await get(`/repos/${full}/commits?per_page=${n}`);
      return json.map((c) => (c.commit?.message || '').split('\n')[0].slice(0, 100));
    },

    async openIssues(full, n = 5) {
      const { json } = await get(`/repos/${full}/issues?state=open&per_page=${n}`);
      return json.filter((i) => !i.pull_request).map((i) => i.title.slice(0, 100));
    },
  };
}
