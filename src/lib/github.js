// Minimal GitHub REST client (https://docs.github.com/en/rest) used by the service worker.

const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.data = data;
  }
}

function friendlyError(status, data, headers) {
  const apiMessage = (data && typeof data === 'object' && data.message) || '';
  if (status === 401) return 'GitHub rejected the token (expired or revoked). Create a new one in Settings.';
  if (status === 403 && headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(headers.get('x-ratelimit-reset')) * 1000;
    return `GitHub API rate limit reached. Try again after ${new Date(reset).toLocaleTimeString()}.`;
  }
  if (status === 403) {
    return `GitHub denied access: ${apiMessage || 'forbidden'}. The token needs "Contents: Read and write" on the repository.`;
  }
  if (status === 404) return 'Repository not found, or the token has no access to it.';
  return apiMessage ? `GitHub API error ${status}: ${apiMessage}` : `GitHub API error ${status}`;
}

async function request(token, method, path, body) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new GitHubError(`Network error talking to GitHub: ${e.message}`, 0, null);
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) throw new GitHubError(friendlyError(res.status, data, res.headers), res.status, data);
  return data;
}

const enc = (s) => encodeURIComponent(s);
const encPath = (p) => p.split('/').map(enc).join('/');

export async function getUser(token) {
  return request(token, 'GET', '/user');
}

export async function getRepo(token, owner, repo) {
  return request(token, 'GET', `/repos/${enc(owner)}/${enc(repo)}`);
}

export async function verifyConnection(token, owner, repo) {
  const [user, repoInfo] = await Promise.all([getUser(token), getRepo(token, owner, repo)]);
  return {
    login: user.login,
    fullName: repoInfo.full_name,
    defaultBranch: repoInfo.default_branch,
    private: repoInfo.private,
    canPush: repoInfo.permissions ? Boolean(repoInfo.permissions.push) : null,
    htmlUrl: repoInfo.html_url,
  };
}

async function getContent(token, owner, repo, branch, path) {
  try {
    return await request(token, 'GET', `/repos/${enc(owner)}/${enc(repo)}/contents/${encPath(path)}?ref=${enc(branch)}`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

// Finds already-committed solutions for the same problem number + language anywhere under
// basePath (even in a different category folder, with a slightly different title, or saved as
// a _v2/_v3 version). Returns [{ path, sha, htmlUrl }] (sha = git blob sha), possibly empty.
export async function findExistingSolutions(token, owner, repo, branch, { basePath, number, ext, path, isSameProblem }) {
  const blobUrl = (p) => `https://github.com/${owner}/${repo}/blob/${encPath(branch)}/${encPath(p)}`;

  let tree;
  try {
    tree = await request(token, 'GET', `/repos/${enc(owner)}/${enc(repo)}/git/trees/${enc(branch)}?recursive=1`);
  } catch (e) {
    // 409: empty repository (no commits yet). 404: branch has no tree yet.
    if (e.status === 409 || e.status === 404) return [];
    throw e;
  }

  const prefix = basePath ? `${basePath.toLowerCase()}/` : '';
  const numberPrefix = `${number.toLowerCase()}_`;
  const suffix = `.${ext.toLowerCase()}`;
  const matches = (tree.tree || [])
    .filter((entry) => {
      if (entry.type !== 'blob') return false;
      const p = entry.path.toLowerCase();
      if (!p.startsWith(prefix)) return false;
      const base = p.slice(p.lastIndexOf('/') + 1);
      if (isSameProblem) return isSameProblem(base);
      return base.startsWith(numberPrefix) && base.endsWith(suffix);
    })
    .map((entry) => ({ path: entry.path, sha: entry.sha, htmlUrl: blobUrl(entry.path) }));
  if (matches.length) return matches;

  if (tree.truncated) {
    // Very large repo: the recursive listing is incomplete, fall back to an exact-path check.
    const existing = await getContent(token, owner, repo, branch, path);
    if (existing) return [{ path, sha: existing.sha, htmlUrl: existing.html_url || blobUrl(path) }];
  }
  return [];
}

function decodeBase64Utf8(b64) {
  const binary = atob(String(b64 || '').replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// Current text + blob sha of a file, or null if it doesn't exist.
export async function getFileText(token, owner, repo, branch, path) {
  const data = await getContent(token, owner, repo, branch, path);
  if (!data || Array.isArray(data)) return null;
  let b64 = data.content;
  if (!b64 && data.sha) {
    // Files over 1 MB come back without content: read the blob instead.
    b64 = (await request(token, 'GET', `/repos/${enc(owner)}/${enc(repo)}/git/blobs/${enc(data.sha)}`)).content;
  }
  return { text: decodeBase64Utf8(b64), sha: data.sha, htmlUrl: data.html_url };
}

// Replaces an existing file. Only called after an explicit user action, or when the user has
// chosen "update automatically" in Settings. `sha` must be the current blob sha; if the file
// changed on GitHub in the meantime, GitHub rejects the write (409) instead of clobbering it.
export async function updateFile(token, owner, repo, branch, { path, sha, contentBase64, message }) {
  try {
    const data = await request(token, 'PUT', `/repos/${enc(owner)}/${enc(repo)}/contents/${encPath(path)}`, {
      message,
      content: contentBase64,
      branch,
      sha,
    });
    return {
      path: data.content.path,
      htmlUrl: data.content.html_url,
      commitUrl: data.commit.html_url,
      commitSha: data.commit.sha,
    };
  } catch (e) {
    if (e.status === 409) {
      throw new GitHubError('The file changed on GitHub since it was checked. Try again.', 409, e.data);
    }
    throw e;
  }
}

// Git blob sha-1 of a UTF-8 string, identical to the `sha` GitHub reports for a file with this
// content. Used to skip commits when the new solution is byte-for-byte the same.
export async function gitBlobSha(text) {
  const body = new TextEncoder().encode(text);
  const header = new TextEncoder().encode(`blob ${body.length}\0`);
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header);
  bytes.set(body, header.length);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Creates a NEW file. No `sha` is sent, so GitHub refuses (422) if the file already exists:
// an existing solution can never be overwritten by this call.
export async function createFile(token, owner, repo, branch, { path, contentBase64, message }) {
  try {
    const data = await request(token, 'PUT', `/repos/${enc(owner)}/${enc(repo)}/contents/${encPath(path)}`, {
      message,
      content: contentBase64,
      branch,
    });
    return {
      path: data.content.path,
      htmlUrl: data.content.html_url,
      commitUrl: data.commit.html_url,
      commitSha: data.commit.sha,
    };
  } catch (e) {
    if (e.status === 422 && /sha/i.test(JSON.stringify(e.data || ''))) {
      const dup = new GitHubError('A file already exists at this path.', 422, e.data);
      dup.duplicate = true;
      throw dup;
    }
    throw e;
  }
}
