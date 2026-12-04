// End-to-end test of the service worker logic with an in-memory chrome.* and a fake GitHub API.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const blobSha = (text) => {
  const body = Buffer.from(text, 'utf8');
  return createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${body.length}\0`), body])).digest('hex');
};

// ---------- fake chrome ----------
function makeArea(name, listeners) {
  let data = {};
  return {
    _reset() { data = {}; },
    async get(keys) {
      if (keys == null) return { ...data };
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out = {};
      for (const k of list) if (k in data) out[k] = structuredClone(data[k]);
      return out;
    },
    async set(obj) {
      const changes = {};
      for (const [k, v] of Object.entries(obj)) {
        changes[k] = { oldValue: data[k], newValue: v };
        data[k] = structuredClone(v);
      }
      listeners.forEach((l) => l(changes, name));
    },
    async remove(keys) {
      for (const k of [].concat(keys)) delete data[k];
    },
  };
}
const storageListeners = [];
const messageListeners = [];
const badges = {};
globalThis.chrome = {
  storage: {
    local: makeArea('local', storageListeners),
    session: makeArea('session', storageListeners),
    onChanged: { addListener: (l) => storageListeners.push(l) },
  },
  runtime: {
    onMessage: { addListener: (l) => messageListeners.push(l) },
    onInstalled: { addListener: () => {} },
    openOptionsPage: () => {},
  },
  tabs: { onRemoved: { addListener: () => {} } },
  action: {
    setBadgeText: async ({ tabId, text }) => { badges[tabId] = text; },
    setBadgeBackgroundColor: async () => {},
  },
};

function send(msg, tabId) {
  return new Promise((resolve) => {
    const sender = tabId != null ? { tab: { id: tabId } } : {};
    for (const l of messageListeners) l(msg, sender, resolve);
  });
}

// ---------- fake GitHub ----------
let repoFiles; // path -> content
let requests;
globalThis.fetch = async (url, init = {}) => {
  const method = init.method || 'GET';
  const u = new URL(url);
  requests.push({ method, path: u.pathname, body: init.body ? JSON.parse(init.body) : null, auth: init.headers?.Authorization });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  if (init.headers?.Authorization !== 'Bearer github_pat_TEST') return json(401, { message: 'Bad credentials' });
  if (u.pathname === '/user') return json(200, { login: 'ganesh-tadigadapa' });
  if (u.pathname === '/repos/ganesh-tadigadapa/DSA_007') {
    return json(200, { full_name: 'ganesh-tadigadapa/DSA_007', default_branch: 'main', private: false, permissions: { push: true }, html_url: 'https://github.com/ganesh-tadigadapa/DSA_007' });
  }
  if (u.pathname === '/repos/ganesh-tadigadapa/DSA_007/git/trees/main') {
    return json(200, { truncated: false, tree: Object.entries(repoFiles).map(([path, text]) => ({ path, type: 'blob', sha: blobSha(text) })) });
  }
  const m = u.pathname.match(/^\/repos\/ganesh-tadigadapa\/DSA_007\/contents\/(.+)$/);
  if (m && method === 'GET') {
    const path = decodeURIComponent(m[1]);
    if (repoFiles[path] == null) return json(404, { message: 'Not Found' });
    return json(200, {
      path,
      sha: blobSha(repoFiles[path]),
      content: Buffer.from(repoFiles[path], 'utf8').toString('base64'),
      html_url: `https://github.com/ganesh-tadigadapa/DSA_007/blob/main/${path}`,
    });
  }
  if (m && method === 'PUT') {
    const path = decodeURIComponent(m[1]);
    const body = JSON.parse(init.body);
    if (repoFiles[path] && !body.sha) return json(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
    if (body.sha && (!repoFiles[path] || blobSha(repoFiles[path]) !== body.sha)) return json(409, { message: `${path} does not match ${body.sha}` });
    repoFiles[path] = Buffer.from(body.content, 'base64').toString('utf8');
    return json(201, {
      content: { path, html_url: `https://github.com/ganesh-tadigadapa/DSA_007/blob/main/${path}` },
      commit: { sha: 'abc123', html_url: 'https://github.com/ganesh-tadigadapa/DSA_007/commit/abc123' },
    });
  }
  return json(404, { message: 'Not Found' });
};

await import('../src/background.js');

const problem = {
  questionId: '283',
  questionFrontendId: '283',
  title: 'Move Zeroes',
  titleSlug: 'move-zeroes',
  difficulty: 'Easy',
  topicTags: [{ name: 'Array', slug: 'array' }, { name: 'Two Pointers', slug: 'two-pointers' }],
};
const code = 'class Solution {\npublic:\n    void moveZeroes(vector<int>& nums) {}\n};';
const TAB = 7;
const tabState = async () => (await chrome.storage.session.get(`tab:${TAB}`))[`tab:${TAB}`];
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  chrome.storage.local._reset();
  chrome.storage.session._reset();
  repoFiles = { 'README.md': '# DSA_007' };
  requests = [];
  await chrome.storage.local.set({ owner: 'ganesh-tadigadapa', repo: 'DSA_007', basePath: 'LeetCode', autoSync: true, token: 'github_pat_TEST' });
  await settle();
  requests = [];
});

test('connection test reports the GitHub user and repo', async () => {
  const res = await send({ type: 'TEST_CONNECTION' });
  assert.equal(res.ok, true);
  assert.equal(res.result.state, 'connected');
  assert.equal(res.result.login, 'ganesh-tadigadapa');
  assert.equal(res.result.fullName, 'ganesh-tadigadapa/DSA_007');
});

test('auto-sync: Accepted submission is committed to LeetCode/Arrays/283_Move_Zeroes.cpp', async () => {
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'SUBMISSION_STATUS', submissionId: '111', slug: 'move-zeroes', status: 'Judging…', lang: 'cpp' }, TAB);
  await send({ type: 'ACCEPTED', submission: { id: '111', slug: 'move-zeroes', lang: 'cpp', code, live: true }, problem }, TAB);

  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'], `${code}\n`);
  const put = requests.find((r) => r.method === 'PUT');
  assert.equal(put.body.message, 'Add LeetCode: 283 Move Zeroes');
  assert.equal(put.body.sha, undefined, 'must never send sha (no overwrite)');
  assert.equal(put.body.branch, 'main');
  const state = await tabState();
  assert.equal(state.sync.state, 'uploaded');
  assert.equal(state.sync.path, 'LeetCode/Arrays/283_Move_Zeroes.cpp');
  assert.equal(badges[TAB], '✓');
});

test('duplicate: existing solution (even in another folder) is not overwritten', async () => {
  await chrome.storage.local.set({ duplicateAction: 'ask' });
  repoFiles['LeetCode/Two_Pointers/283_Move_Zeroes.cpp'] = 'old';
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'ACCEPTED', submission: { id: '222', slug: 'move-zeroes', lang: 'cpp', code, live: true }, problem }, TAB);

  assert.equal(repoFiles['LeetCode/Two_Pointers/283_Move_Zeroes.cpp'], 'old');
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'], undefined);
  assert.ok(!requests.some((r) => r.method === 'PUT'));
  const state = await tabState();
  assert.equal(state.sync.state, 'duplicate');
  assert.equal(state.sync.path, 'LeetCode/Two_Pointers/283_Move_Zeroes.cpp');
});

test('same problem in a different language is a separate file', async () => {
  repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'] = 'old';
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'ACCEPTED', submission: { id: '333', slug: 'move-zeroes', lang: 'python3', code: 'class Solution: pass', live: true }, problem }, TAB);
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes.py'], 'class Solution: pass\n');
});

test('auto-sync OFF: nothing uploads until the popup Upload button is used (with custom folder)', async () => {
  await chrome.storage.local.set({ autoSync: false });
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'ACCEPTED', submission: { id: '444', slug: 'move-zeroes', lang: 'java', code: 'class Solution {}', live: true }, problem }, TAB);
  assert.ok(!requests.some((r) => r.method === 'PUT'));
  assert.equal((await tabState()).sync, null);

  const res = await send({ type: 'UPLOAD', tabId: TAB, category: 'Two_Pointers' });
  assert.equal(res.ok, true);
  assert.equal(repoFiles['LeetCode/Two_Pointers/283_Move_Zeroes.java'], 'class Solution {}\n');
});

test('old submissions (not live) are not auto-synced', async () => {
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'ACCEPTED', submission: { id: '555', slug: 'move-zeroes', lang: 'cpp', code, live: false }, problem }, TAB);
  assert.ok(!requests.some((r) => r.method === 'PUT'));
});

test('a submission already synced is not uploaded twice', async () => {
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'ACCEPTED', submission: { id: '666', slug: 'move-zeroes', lang: 'typescript', code: 'x', live: true }, problem }, TAB);
  const puts = requests.filter((r) => r.method === 'PUT').length;
  await send({ type: 'ACCEPTED', submission: { id: '666', slug: 'move-zeroes', lang: 'typescript', code: 'x', live: true }, problem }, TAB);
  assert.equal(requests.filter((r) => r.method === 'PUT').length, puts);
  assert.equal((await tabState()).sync.state, 'uploaded');
});

test('unsupported language and missing token give clear errors', async () => {
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'ACCEPTED', submission: { id: '777', slug: 'move-zeroes', lang: 'golang', code: 'package main', live: true }, problem }, TAB);
  assert.match((await tabState()).sync.message, /Unsupported language/);

  await chrome.storage.local.remove('token');
  await send({ type: 'ACCEPTED', submission: { id: '888', slug: 'move-zeroes', lang: 'cpp', code, live: true }, problem }, TAB);
  const res = await send({ type: 'UPLOAD', tabId: TAB });
  assert.equal(res.ok, true);
  assert.match((await tabState()).sync.message, /not connected/i);
});

test('bad token surfaces a readable GitHub error', async () => {
  await chrome.storage.local.set({ token: 'github_pat_WRONG' });
  await settle();
  const res = await send({ type: 'TEST_CONNECTION' });
  assert.equal(res.result.state, 'error');
  assert.match(res.result.message, /rejected the token/);
});

// ---------- re-solving a problem that is already in the repo ----------

async function acceptedDuplicate(id, newCode = 'NEW SOLUTION') {
  repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'] = 'OLD SOLUTION\n';
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'ACCEPTED', submission: { id, slug: 'move-zeroes', lang: 'cpp', code: newCode, live: true }, problem }, TAB);
}

test('re-solve, duplicateAction=ask: warns, does not touch the file', async () => {
  await chrome.storage.local.set({ duplicateAction: 'ask' });
  await acceptedDuplicate('900');
  const state = await tabState();
  assert.equal(state.sync.state, 'duplicate');
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'], 'OLD SOLUTION\n');
  assert.ok(!requests.some((r) => r.method === 'PUT'));
});

test('re-solve, popup "Update existing file": replaces the file with an Update commit', async () => {
  await acceptedDuplicate('901');
  const res = await send({ type: 'UPLOAD', tabId: TAB, mode: 'update' });
  assert.equal(res.ok, true);
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'], 'NEW SOLUTION\n');
  const put = requests.find((r) => r.method === 'PUT');
  assert.equal(put.body.message, 'Update LeetCode: 283 Move Zeroes');
  assert.equal(put.body.sha, blobSha('OLD SOLUTION\n'));
  const state = await tabState();
  assert.equal(state.sync.state, 'updated');
  assert.equal(state.sync.path, 'LeetCode/Arrays/283_Move_Zeroes.cpp');
});

test('re-solve, popup "Save as new version": keeps both files (_v2, then _v3)', async () => {
  await chrome.storage.local.set({ duplicateAction: 'ask' });
  await acceptedDuplicate('902');
  await send({ type: 'UPLOAD', tabId: TAB, mode: 'version' });
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'], 'OLD SOLUTION\n');
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes_v2.cpp'], 'NEW SOLUTION\n');
  assert.equal(requests.find((r) => r.method === 'PUT').body.message, 'Add LeetCode: 283 Move Zeroes (v2)');
  assert.equal((await tabState()).sync.version, 2);

  await send({ type: 'ACCEPTED', submission: { id: '903', slug: 'move-zeroes', lang: 'cpp', code: 'THIRD', live: true }, problem }, TAB);
  assert.equal((await tabState()).sync.state, 'duplicate');
  assert.equal((await tabState()).sync.path, 'LeetCode/Arrays/283_Move_Zeroes_v2.cpp', 'points at the newest version');
  await send({ type: 'UPLOAD', tabId: TAB, mode: 'version' });
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes_v3.cpp'], 'THIRD\n');
});

test('re-solve with identical code: no commit at all', async () => {
  await acceptedDuplicate('904', 'OLD SOLUTION');
  assert.equal((await tabState()).sync.state, 'identical');
  assert.ok(!requests.some((r) => r.method === 'PUT'));
});

test('Settings duplicateAction=update: auto-sync updates the file by itself', async () => {
  await chrome.storage.local.set({ duplicateAction: 'update' });
  await acceptedDuplicate('905');
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'], 'NEW SOLUTION\n');
  assert.equal((await tabState()).sync.state, 'updated');
  assert.equal((await tabState()).sync.auto, true);
});

test('Settings duplicateAction=version: auto-sync saves _v2 by itself', async () => {
  await chrome.storage.local.set({ duplicateAction: 'version' });
  await acceptedDuplicate('906');
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes_v2.cpp'], 'NEW SOLUTION\n');
});

test('update never clobbers a file that changed on GitHub after the check', async () => {
  await acceptedDuplicate('907');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === 'PUT') repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'] = 'EDITED ON GITHUB\n';
    return realFetch(url, init);
  };
  try {
    await send({ type: 'UPLOAD', tabId: TAB, mode: 'update' });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(repoFiles['LeetCode/Arrays/283_Move_Zeroes.cpp'], 'EDITED ON GITHUB\n');
  assert.match((await tabState()).sync.message, /changed on GitHub/);
});

// ---------- default: same file, old approach commented out, only for a different solution ----------

const FILE = 'LeetCode/Arrays/283_Move_Zeroes.cpp';
const brute = `class Solution {
public:
    void moveZeroes(vector<int>& nums) {
        for (int i = 0; i < nums.size(); i++)
            for (int j = 0; j + 1 < nums.size(); j++)
                if (nums[j] == 0) swap(nums[j], nums[j + 1]);
    }
};`;
const twoPointer = `class Solution {
public:
    void moveZeroes(vector<int>& nums) {
        int k = 0;
        for (int x : nums) if (x != 0) nums[k++] = x;
        while (k < nums.size()) nums[k++] = 0;
    }
};`;
const swapPointer = `class Solution {
public:
    void moveZeroes(vector<int>& nums) {
        for (int l = 0, r = 0; r < nums.size(); r++) {
            if (nums[r] != 0) {
                swap(nums[l], nums[r]);
                l++;
            }
        }
    }
};`;

async function resubmit(id, newCode) {
  await send({ type: 'PROBLEM', problem }, TAB);
  await send({ type: 'ACCEPTED', submission: { id, slug: 'move-zeroes', lang: 'cpp', code: newCode, live: true }, problem }, TAB);
}

test('default: a different approach is added to the same file, old one commented out', async () => {
  repoFiles[FILE] = `${brute}\n`;
  await resubmit('1001', twoPointer);

  const text = repoFiles[FILE];
  assert.match(text, /^\/\/ ===== Approach 1 · Time: O\(n\^2\) =====\n\/\/ class Solution \{\n\/\/ public:/);
  assert.match(text, /\n\n\/\/ ===== Approach 2 · Time: O\(n\) · \d{4}-\d{2}-\d{2} =====\nclass Solution \{\npublic:\n    void moveZeroes/);
  assert.ok(text.endsWith(`${twoPointer}\n`), 'new solution is live (uncommented) at the bottom');
  assert.equal(Object.keys(repoFiles).filter((p) => p.startsWith('LeetCode/')).length, 1, 'no extra files');
  const put = requests.find((r) => r.method === 'PUT');
  assert.equal(put.body.message, 'Add LeetCode: 283 Move Zeroes (approach 2, O(n))');
  assert.equal(put.body.sha, blobSha(`${brute}\n`));
  const state = await tabState();
  assert.equal(state.sync.state, 'appended');
  assert.equal(state.sync.approach, 2);
  assert.equal(state.sync.auto, true);
  assert.equal(badges[TAB], '+');
});

test('default: different approach with the SAME time complexity is still added', async () => {
  repoFiles[FILE] = `${twoPointer}\n`;
  await resubmit('1002', swapPointer);
  const text = repoFiles[FILE];
  assert.match(text, /Approach 1 · Time: O\(n\)/);
  assert.match(text, /Approach 2 · Time: O\(n\)/);
  assert.equal((await tabState()).sync.state, 'appended');
});

test('default: same solution with small edits (renamed variable, ++) is not added again', async () => {
  repoFiles[FILE] = `${twoPointer}\n`;
  await resubmit('1003', twoPointer.replace(/\bk\b/g, 'pos').replace('nums[pos++] = x', 'nums[pos++] = x; // keep order'));
  assert.equal(repoFiles[FILE], `${twoPointer}\n`);
  assert.ok(!requests.some((r) => r.method === 'PUT'));
  const state = await tabState();
  assert.equal(state.sync.state, 'same-approach');
  assert.equal(state.sync.approach, 1);
});

test('default: third approach -> 1 and 2 commented, 3 live; resubmitting approach 1 changes nothing', async () => {
  repoFiles[FILE] = `${brute}\n`;
  await resubmit('1004', twoPointer);
  await resubmit('1005', swapPointer);
  const text = repoFiles[FILE];
  assert.equal((text.match(/===== Approach \d/g) || []).length, 3);
  assert.ok(text.endsWith(`${swapPointer}\n`));
  // Approach 1 and 2 bodies are fully commented out
  const beforeLive = text.slice(0, text.indexOf('// ===== Approach 3'));
  for (const line of beforeLive.split('\n').filter(Boolean)) assert.ok(line.startsWith('//'), line);

  const puts = requests.filter((r) => r.method === 'PUT').length;
  await resubmit('1006', brute); // the old brute force again
  assert.equal(requests.filter((r) => r.method === 'PUT').length, puts);
  assert.equal((await tabState()).sync.state, 'same-approach');
  assert.equal((await tabState()).sync.approach, 1);
});

test('default: identical resubmission of the live approach makes no commit', async () => {
  repoFiles[FILE] = `${brute}\n`;
  await resubmit('1007', twoPointer);
  const puts = requests.filter((r) => r.method === 'PUT').length;
  await resubmit('1008', twoPointer);
  assert.equal(requests.filter((r) => r.method === 'PUT').length, puts);
});

test('popup "Add to the same file" works when Settings say ask', async () => {
  await chrome.storage.local.set({ duplicateAction: 'ask' });
  repoFiles[FILE] = `${brute}\n`;
  await resubmit('1009', twoPointer);
  assert.equal((await tabState()).sync.state, 'duplicate');
  const res = await send({ type: 'UPLOAD', tabId: TAB, mode: 'append' });
  assert.equal(res.ok, true);
  assert.equal((await tabState()).sync.state, 'appended');
  assert.ok(repoFiles[FILE].endsWith(`${twoPointer}\n`));
});
