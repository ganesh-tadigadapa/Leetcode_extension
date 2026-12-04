import {
  DEFAULT_SETTINGS,
  planUpload,
  toBase64Utf8,
  ensureTrailingNewline,
  joinPath,
  nextVersion,
  versionedFilename,
  gfgTopicTags,
} from './lib/format.js';
import { addApproach } from './lib/complexity.js';
import * as github from './lib/github.js';

const SYNCED_KEY = 'syncedSubmissions';
const MAX_SYNCED = 500;
const tabKey = (tabId) => `tab:${tabId}`;

// ---------- settings / persistent state ----------

async function getSettings() {
  const stored = await chrome.storage.local.get(['token', 'owner', 'repo', 'basePath', 'gfgBasePath', 'autoSync', 'duplicateAction']);
  const settings = { ...DEFAULT_SETTINGS };
  for (const [k, v] of Object.entries(stored)) if (v !== undefined && v !== '') settings[k] = v;
  return settings;
}

async function getSyncedMap() {
  return (await chrome.storage.local.get(SYNCED_KEY))[SYNCED_KEY] || {};
}

async function markSynced(submissionId, result) {
  const map = await getSyncedMap();
  map[submissionId] = { ...result, at: Date.now() };
  const ids = Object.keys(map);
  if (ids.length > MAX_SYNCED) {
    ids.sort((a, b) => map[a].at - map[b].at).slice(0, ids.length - MAX_SYNCED).forEach((id) => delete map[id]);
  }
  await chrome.storage.local.set({ [SYNCED_KEY]: map });
}

// ---------- per-tab state (chrome.storage.session, survives service-worker restarts) ----------

let queue = Promise.resolve();
function serialized(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function readTab(tabId) {
  const key = tabKey(tabId);
  return (await chrome.storage.session.get(key))[key] || { problem: null, submission: null, sync: null };
}

function updateTab(tabId, updater) {
  return serialized(async () => {
    const current = await readTab(tabId);
    const next = { ...current, ...updater(current), updatedAt: Date.now() };
    await chrome.storage.session.set({ [tabKey(tabId)]: next });
    return next;
  });
}

async function setBadge(tabId, sync) {
  const map = {
    uploading: ['…', '#6b7280'],
    uploaded: ['✓', '#16a34a'],
    updated: ['✓', '#16a34a'],
    appended: ['+', '#16a34a'],
    identical: ['✓', '#16a34a'],
    'same-approach': ['✓', '#16a34a'],
    duplicate: ['!', '#d97706'],
    error: ['×', '#dc2626'],
  };
  const [text, color] = (sync && map[sync.state]) || ['', '#000000'];
  try {
    await chrome.action.setBadgeText({ tabId, text });
    if (text) await chrome.action.setBadgeBackgroundColor({ tabId, color });
  } catch {
    // tab may be gone
  }
}

async function setSync(tabId, sync) {
  await updateTab(tabId, () => ({ sync }));
  await setBadge(tabId, sync);
}

// ---------- GitHub connection ----------

async function testConnection() {
  const settings = await getSettings();
  let connection;
  if (!settings.token) {
    connection = { state: 'disconnected', checkedAt: Date.now() };
  } else {
    try {
      const info = await github.verifyConnection(settings.token, settings.owner, settings.repo);
      connection = { state: 'connected', ...info, checkedAt: Date.now() };
      if (info.canPush === false) {
        connection = { state: 'error', message: `@${info.login} has no write access to ${info.fullName}.`, checkedAt: Date.now() };
      }
    } catch (e) {
      connection = { state: 'error', message: e.message, checkedAt: Date.now() };
    }
  }
  await chrome.storage.local.set({ connection });
  return connection;
}

// ---------- upload ----------

const inFlight = new Set();

const VERSION_RE = /_v(\d+)\.[^./]+$/i;

// When several files exist for the problem (original + _v2, _v3…), the newest version is the one to update.
function latestSolution(existing) {
  const version = (e) => Number(e.path.match(VERSION_RE)?.[1] || 1);
  return [...existing].sort((a, b) => version(b) - version(a))[0];
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// mode: 'create' (normal upload) | 'append' (add as a new approach in the same file)
//     | 'update' (replace the existing file) | 'version' (save as _vN).
// When the problem is already in the repo and mode is 'create', the Settings choice
// (duplicateAction, default 'append') decides. Only 'update' ever drops the old code from the file.
async function upload(tabId, { categoryOverride = '', auto = false, mode = 'create' } = {}) {
  const state = await readTab(tabId);
  const submission = state.submission;
  const problem = submission?.problem || state.problem;

  if (!submission || submission.status !== 'Accepted' || !submission.code) {
    throw new Error('No Accepted submission with code on this tab yet.');
  }
  if (inFlight.has(submission.id)) return;

  const settings = await getSettings();
  if (!settings.token) {
    await setSync(tabId, { state: 'error', message: 'GitHub is not connected. Open Settings and add a token.', submissionId: submission.id });
    return;
  }

  let plan;
  try {
    plan = planUpload({ problem, submission, settings, categoryOverride });
  } catch (e) {
    await setSync(tabId, { state: 'error', message: e.message, submissionId: submission.id });
    return;
  }

  inFlight.add(submission.id);
  await setSync(tabId, { state: 'uploading', path: plan.path, auto, submissionId: submission.id });
  try {
    const { token, owner, repo } = settings;
    const repoInfo = await github.getRepo(token, owner, repo);
    const branch = repoInfo.default_branch;

    const content = ensureTrailingNewline(submission.code);
    const contentBase64 = toBase64Utf8(content);
    const existing = await github.findExistingSolutions(token, owner, repo, branch, plan);

    let action = 'create';
    if (existing.length) {
      // Same code already committed: nothing to do, and no empty commit.
      const newSha = await github.gitBlobSha(content);
      const same = existing.find((e) => e.sha === newSha);
      if (same) {
        const result = { state: 'identical', path: same.path, url: same.htmlUrl, submissionId: submission.id };
        await setSync(tabId, result);
        await markSynced(submission.id, result);
        return;
      }
      action = mode !== 'create' ? mode : settings.duplicateAction;
      if (!['append', 'update', 'version'].includes(action)) {
        const target = latestSolution(existing);
        const result = {
          state: 'duplicate',
          path: target.path,
          url: target.htmlUrl,
          count: existing.length,
          submissionId: submission.id,
        };
        await setSync(tabId, result);
        await markSynced(submission.id, result);
        return;
      }
    }

    let saved;
    let result;
    if (action === 'append') {
      // Same file: old approach(es) get commented out and the new one goes below, but only when
      // it really is a different solution (not the same code with small edits).
      const target = latestSolution(existing);
      const file = await github.getFileText(token, owner, repo, branch, target.path);
      if (!file) throw new Error(`Could not read ${target.path} from GitHub. Try again.`);
      const merged = addApproach(file.text, submission.code, plan.ext, { date: today() });
      if (merged.same) {
        const same = {
          state: 'same-approach',
          path: target.path,
          url: target.htmlUrl,
          approach: merged.approach,
          tc: merged.tc,
          auto,
          submissionId: submission.id,
        };
        await setSync(tabId, same);
        await markSynced(submission.id, same);
        return;
      }
      await setSync(tabId, { state: 'uploading', path: target.path, auto, submissionId: submission.id });
      saved = await github.updateFile(token, owner, repo, branch, {
        path: target.path,
        sha: file.sha,
        contentBase64: toBase64Utf8(merged.content),
        message: plan.approachMessage(merged.approach, merged.tc),
      });
      result = { state: 'appended', approach: merged.approach, tc: merged.tc };
    } else if (action === 'update') {
      const target = latestSolution(existing);
      await setSync(tabId, { state: 'uploading', path: target.path, auto, submissionId: submission.id });
      saved = await github.updateFile(token, owner, repo, branch, {
        path: target.path,
        sha: target.sha,
        contentBase64,
        message: plan.updateMessage,
      });
      result = { state: 'updated' };
    } else if (action === 'version') {
      const version = nextVersion(existing.map((e) => e.path));
      const folder = plan.path.slice(0, plan.path.lastIndexOf('/'));
      const path = joinPath(folder, versionedFilename(plan.filename, version));
      await setSync(tabId, { state: 'uploading', path, auto, submissionId: submission.id });
      saved = await github.createFile(token, owner, repo, branch, {
        path,
        contentBase64,
        message: plan.versionMessage(version),
      });
      result = { state: 'uploaded', version };
    } else {
      saved = await github.createFile(token, owner, repo, branch, { path: plan.path, contentBase64, message: plan.message });
      result = { state: 'uploaded' };
    }
    Object.assign(result, {
      path: saved.path,
      url: saved.htmlUrl,
      commitUrl: saved.commitUrl,
      auto,
      submissionId: submission.id,
    });
    await setSync(tabId, result);
    await markSynced(submission.id, result);
  } catch (e) {
    if (e.duplicate) {
      const result = { state: 'duplicate', path: plan.path, url: null, submissionId: submission.id };
      await setSync(tabId, result);
      await markSynced(submission.id, result);
    } else {
      await setSync(tabId, { state: 'error', message: e.message, path: plan.path, submissionId: submission.id });
    }
  } finally {
    inFlight.delete(submission.id);
  }
}

// ---------- GeeksforGeeks problem details ----------

const gfgProblemCache = new Map(); // slug -> Promise<problem>

export function gfgProblemFromApi(slug, results) {
  if (!results || !results.problem_name) throw new Error(`Problem "${slug}" not found on GeeksforGeeks`);
  return {
    platform: 'gfg',
    questionId: results.id != null ? String(results.id) : null,
    questionFrontendId: null,
    title: String(results.problem_name).trim(),
    titleSlug: results.slug || slug,
    difficulty: results.difficulty || results.problem_level_text || null,
    topicTags: gfgTopicTags(results.tags?.topic_tags),
  };
}

function fetchGfgProblem(slug) {
  if (!/^[A-Za-z0-9_-]+$/.test(slug || '')) return Promise.reject(new Error('Invalid problem slug'));
  if (!gfgProblemCache.has(slug)) {
    const p = (async () => {
      const res = await fetch(`https://practiceapi.geeksforgeeks.org/api/vr/problems/${encodeURIComponent(slug)}/`, {
        credentials: 'omit',
      });
      if (!res.ok) throw new Error(`GeeksforGeeks API HTTP ${res.status}`);
      const json = await res.json();
      return gfgProblemFromApi(slug, json.results);
    })();
    p.catch(() => gfgProblemCache.delete(slug));
    gfgProblemCache.set(slug, p);
  }
  return gfgProblemCache.get(slug);
}

// ---------- messages from content script ----------

async function onProblem(tabId, problem) {
  const prev = await readTab(tabId);
  const changed = (prev.problem?.titleSlug || null) !== (problem?.titleSlug || null);
  await updateTab(tabId, () => (changed ? { problem, submission: null, sync: null } : { problem }));
  if (changed) await setBadge(tabId, null);
}

async function onSubmissionStatus(tabId, msg) {
  await updateTab(tabId, (cur) => {
    if (cur.submission?.id === msg.submissionId && cur.submission.status === 'Accepted' && cur.submission.code) {
      return {}; // never downgrade a fully loaded accepted submission
    }
    return {
      submission: {
        id: msg.submissionId,
        slug: msg.slug || cur.problem?.titleSlug || null,
        status: msg.status,
        lang: msg.lang || null,
        error: msg.error || null,
      },
      sync: cur.sync?.submissionId === msg.submissionId ? cur.sync : null,
    };
  });
}

async function onAccepted(tabId, { submission, problem }) {
  await updateTab(tabId, (cur) => ({
    problem: problem && (!cur.problem || cur.problem.titleSlug === problem.titleSlug) ? problem : cur.problem,
    submission: { ...submission, status: 'Accepted', problem },
    sync: cur.sync?.submissionId === submission.id ? cur.sync : null,
  }));

  const synced = (await getSyncedMap())[submission.id];
  if (synced) {
    await setSync(tabId, synced);
    return;
  }

  const settings = await getSettings();
  if (submission.live && settings.autoSync && settings.token) {
    await upload(tabId, { auto: true });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const fromTab = sender.tab?.id;
  let work;
  switch (msg?.type) {
    // content script -> background
    case 'PROBLEM':
      if (fromTab != null) work = onProblem(fromTab, msg.problem);
      break;
    case 'SUBMISSION_STATUS':
      if (fromTab != null) work = onSubmissionStatus(fromTab, msg);
      break;
    case 'ACCEPTED':
      if (fromTab != null) work = onAccepted(fromTab, msg);
      break;
    case 'GFG_PROBLEM_FETCH':
      work = fetchGfgProblem(msg.slug);
      break;
    // popup / options -> background
    case 'UPLOAD':
      work = upload(msg.tabId, { categoryOverride: msg.category || '', auto: false, mode: msg.mode || 'create' });
      break;
    case 'TEST_CONNECTION':
      work = testConnection();
      break;
    case 'INJECT':
      work = injectInto(msg.tabId);
      break;
    default:
      return false;
  }
  if (!work) return false;
  work.then(
    (result) => sendResponse({ ok: true, result }),
    (error) => sendResponse({ ok: false, error: error?.message || String(error) }),
  );
  return true; // async response
});

chrome.tabs.onRemoved.addListener((tabId) => {
  serialized(() => chrome.storage.session.remove(tabKey(tabId)));
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.token || changes.owner || changes.repo) testConnection();
});

// ---------- keep already-open LeetCode tabs working ----------
// Chrome only injects manifest content scripts into pages loaded AFTER the extension is
// installed/reloaded. Tabs that were already open would silently do nothing until refreshed,
// so inject the scripts into them directly.

export const GFG_URL_RE = /^https:\/\/(www|practice)\.geeksforgeeks\.org\/problems\//;

async function injectInto(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (GFG_URL_RE.test(tab.url || '')) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/gfg-interceptor.js'], world: 'MAIN' });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/gfg.js'] });
    return;
  }
  await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/interceptor.js'], world: 'MAIN' });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/content.js'] });
}

async function injectIntoOpenLeetCodeTabs() {
  const tabs = await chrome.tabs.query({
    url: ['https://leetcode.com/*', 'https://www.geeksforgeeks.org/problems/*', 'https://practice.geeksforgeeks.org/problems/*'],
  });
  await Promise.all(tabs.map((tab) => injectInto(tab.id).catch(() => {})));
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  injectIntoOpenLeetCodeTabs().catch(() => {});

  // One-time switch of the old default ('ask') to the new default ('append'). A choice made
  // after this in Settings is kept.
  const { duplicateAction, appendDefaultApplied } = await chrome.storage.local.get(['duplicateAction', 'appendDefaultApplied']);
  if (!appendDefaultApplied) {
    await chrome.storage.local.set({
      appendDefaultApplied: true,
      ...(duplicateAction === 'ask' ? { duplicateAction: 'append' } : {}),
    });
  }

  const current = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  const missing = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) if (current[k] === undefined) missing[k] = v;
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);

  const { token } = await chrome.storage.local.get('token');
  if (reason === 'install' && !token) chrome.runtime.openOptionsPage();
  else testConnection();
});
