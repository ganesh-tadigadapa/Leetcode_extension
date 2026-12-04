// GeeksforGeeks support: path/tag/language rules, and the gfg.js + gfg-interceptor.js flow
// (Submit click -> "Problem Solved Successfully" -> ACCEPTED with the submitted code).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { planUpload, getLanguage, gfgTopicTags, categorize } from '../src/lib/format.js';

const settings = { basePath: 'LeetCode', gfgBasePath: 'GeeksforGeeks' };
const problem = {
  platform: 'gfg',
  title: 'Second Largest',
  titleSlug: 'second-largest3735',
  topicTags: gfgTopicTags(['Arrays', 'Searching']),
};

test('gfg: path, filename and commit message', () => {
  const plan = planUpload({ problem, submission: { lang: 'cpp' }, settings });
  assert.equal(plan.path, 'GeeksforGeeks/Arrays/Second_Largest.cpp');
  assert.equal(plan.message, 'Add GFG: Second Largest');
  assert.equal(plan.versionMessage(2), 'Add GFG: Second Largest (v2)');
});

test('gfg: duplicate matching uses the title, including _vN versions', () => {
  const plan = planUpload({ problem, submission: { lang: 'python3' }, settings });
  assert.ok(plan.isSameProblem('second_largest.py'));
  assert.ok(plan.isSameProblem('second_largest_v3.py'));
  assert.ok(!plan.isSameProblem('second_largest.cpp'));
  assert.ok(!plan.isSameProblem('second_largest_element.py'));
});

test('gfg: tag names map to the same folders as LeetCode', () => {
  assert.equal(categorize(gfgTopicTags(['Strings', 'Dynamic Programming'])), 'Dynamic_Programming');
  assert.equal(categorize(gfgTopicTags(['Bit Magic'])), 'Bit_Manipulation');
  assert.equal(categorize(gfgTopicTags(['Mathematical'])), 'Math');
  assert.equal(categorize(gfgTopicTags(['Tree', 'Data Structures'])), 'Trees');
  assert.equal(categorize(gfgTopicTags([])), 'Misc');
});

test('gfg: language names from GFG requests, dropdown and Ace modes', () => {
  assert.equal(getLanguage('C++ (g++ 5.4)').ext, 'cpp');
  assert.equal(getLanguage('Java (1.8)').ext, 'java');
  assert.equal(getLanguage('Python3').ext, 'py');
  assert.equal(getLanguage('ace/mode/python').ext, 'py');
  assert.equal(getLanguage('ace/mode/c_cpp').ext, 'cpp');
  assert.equal(getLanguage('JavaScript (Node)').ext, 'js');
  assert.equal(getLanguage('c').ext, 'c');
  assert.equal(getLanguage('C#'), null);
});

test('leetcode plans are unchanged (no isSameProblem)', () => {
  const plan = planUpload({
    problem: { questionFrontendId: '283', title: 'Move Zeroes', topicTags: [{ name: 'Array', slug: 'array' }] },
    submission: { lang: 'cpp' },
    settings,
  });
  assert.equal(plan.path, 'LeetCode/Arrays/283_Move_Zeroes.cpp');
  assert.equal(plan.isSameProblem, undefined);
});

// ---------- content-script flow ----------
const src = (p) => readFileSync(new URL(`../src/content/${p}`, import.meta.url), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function setup({ editorCode = 'EDITOR CODE', submitBody = null } = {}) {
  const pathname = '/problems/second-largest3735/1';
  const location = { origin: 'https://www.geeksforgeeks.org', href: `https://www.geeksforgeeks.org${pathname}`, pathname };
  const listeners = { content: [], page: [] };
  const sent = [];
  let clickHandler = null;
  const body = { innerText: 'Problem editor' };

  const postMessage = (data) => {
    const event = { source: null, origin: location.origin, data };
    for (const fn of [...listeners.content, ...listeners.page]) fn({ ...event, source: fn.win });
  };

  const contentWin = { postMessage };
  const pageWin = { postMessage };
  const addTo = (key, win) => (type, fn) => {
    if (type === 'message') { fn.win = win; listeners[key].push(fn); }
  };
  contentWin.addEventListener = addTo('content', contentWin);
  pageWin.addEventListener = addTo('page', pageWin);

  const contentCtx = {
    window: contentWin,
    location,
    document: {
      body,
      querySelectorAll: () => [],
      addEventListener: (type, fn) => { if (type === 'click') clickHandler = fn; },
    },
    chrome: {
      runtime: {
        sendMessage: async (m) => {
          sent.push(m);
          if (m.type === 'GFG_PROBLEM_FETCH') return { ok: true, result: { ...problem } };
          return { ok: true };
        },
        onMessage: { addListener: () => {} },
      },
    },
    setInterval: (...a) => setInterval(...a).unref(),
    setTimeout, clearTimeout, clearInterval, Promise, Map, Date, Math, String,
  };
  vm.createContext(contentCtx);

  const pageCtx = {
    window: pageWin,
    location,
    document: { querySelector: (s) => (s === '.ace_editor' ? {} : null) },
    URL, URLSearchParams, Request, Response, Promise, JSON, String, Object,
    XMLHttpRequest: class { open() {} send() {} addEventListener() {} },
    fetch: async () => new Response(JSON.stringify({ status: 'SUCCESS', message: 'Problem Solved Successfully' })),
  };
  pageWin.ace = { edit: () => ({ getValue: () => editorCode, session: { getMode: () => ({ $id: 'ace/mode/c_cpp' }) } }) };
  pageWin.fetch = pageCtx.fetch;
  vm.createContext(pageCtx);
  // interceptor reads window.* for fetch/ace; expose page globals through window
  Object.assign(pageWin, { XMLHttpRequest: pageCtx.XMLHttpRequest });

  vm.runInContext(src('gfg-interceptor.js'), pageCtx);
  vm.runInContext(src('gfg.js'), contentCtx);

  return {
    sent,
    body,
    click: () => clickHandler({ target: { closest: () => ({ textContent: ' Submit ' }) } }),
    pageFetch: (url, init) => pageWin.fetch(url, init),
  };
}

test('gfg flow: DOM success after Submit sends ACCEPTED with editor code', async () => {
  const env = setup();
  await wait(20);
  assert.equal(env.sent.find((m) => m.type === 'PROBLEM').problem.title, 'Second Largest');
  env.click();
  env.body.innerText = 'Problem Solved Successfully';
  await wait(1300);
  const acc = env.sent.find((m) => m.type === 'ACCEPTED');
  assert.ok(acc, 'ACCEPTED sent');
  assert.equal(acc.submission.code, 'EDITOR CODE');
  assert.equal(acc.submission.lang, 'ace/mode/c_cpp');
  assert.equal(acc.submission.live, true);
  assert.equal(acc.problem.platform, 'gfg');
});

test('gfg flow: network submit body + solved response wins over the editor', async () => {
  const env = setup();
  await wait(20);
  await env.pageFetch('https://practiceapiorigin.geeksforgeeks.org/api/latest/problems/second-largest3735/submit/compile/', {
    method: 'POST',
    body: JSON.stringify({ language: 'python3', user_code: 'def f(): pass' }),
  });
  await env.pageFetch('https://practiceapiorigin.geeksforgeeks.org/api/latest/problems/submission/submit/result/', { method: 'POST', body: 'sub_id=1' });
  await wait(100);
  const acc = env.sent.filter((m) => m.type === 'ACCEPTED');
  assert.equal(acc.length, 1);
  assert.equal(acc[0].submission.code, 'def f(): pass');
  assert.equal(acc[0].submission.lang, 'python3');
});

test('gfg flow: old success text still on screen does not trigger without a new result', async () => {
  const env = setup();
  env.body.innerText = 'Problem Solved Successfully';
  await wait(20);
  env.click();
  await wait(1300);
  assert.equal(env.sent.filter((m) => m.type === 'ACCEPTED').length, 0);
});

test('gfg flow: nothing happens without clicking Submit', async () => {
  const env = setup();
  await wait(20);
  env.body.innerText = 'Problem Solved Successfully';
  await wait(1300);
  assert.equal(env.sent.filter((m) => m.type === 'ACCEPTED').length, 0);
});
