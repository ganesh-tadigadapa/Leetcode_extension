// Isolated-world content script on geeksforgeeks.org problem pages.
// - Tracks the current problem (/problems/<slug>/...) and asks the service worker for its details.
// - After you click Submit, waits for "Problem Solved Successfully" (from GFG's network response
//   via gfg-interceptor.js, or from the result panel in the page) and then sends the code to the
//   service worker, which does the GitHub upload.
// GFG has no public "submission details" API like LeetCode, so the code comes from what GFG's own
// submit request sent, or from the editor at the moment the success message appears.
(() => {
  if (window.__dsa007GfgContentLoaded) return;
  window.__dsa007GfgContentLoaded = true;

  const INTERCEPTOR = 'dsa007-gfg-interceptor';
  const REQUEST_SOURCE = 'dsa007-gfg-content';
  const SOLVED_RE = /problem solved successfully/i;
  const ARM_WINDOW_MS = 3 * 60 * 1000; // how long after clicking Submit a success still counts

  let currentSlug = null;
  let lastHref = '';
  let alive = true;
  let attempt = null; // { id, slug, startedAt, sawAbsent, code, lang, done }
  let editorRequests = 0;
  const editorWaiters = new Map();

  function send(message) {
    if (!alive) return Promise.resolve(null);
    try {
      return chrome.runtime.sendMessage(message).catch(() => null);
    } catch {
      alive = false; // extension reloaded: this script is orphaned
      return Promise.resolve(null);
    }
  }

  function slugFromPath(pathname) {
    const m = pathname.match(/^\/problems\/([^/]+)/);
    return m ? m[1] : null;
  }

  async function announceProblem(slug) {
    if (!slug) {
      send({ type: 'PROBLEM', problem: null });
      return;
    }
    const res = await send({ type: 'GFG_PROBLEM_FETCH', slug });
    if (slug !== currentSlug) return;
    const problem = res?.ok ? res.result : { platform: 'gfg', titleSlug: slug, error: res?.error || 'Could not load problem details' };
    send({ type: 'PROBLEM', problem });
  }

  function pageHasSolvedText() {
    const text = document.body?.innerText || '';
    return SOLVED_RE.test(text);
  }

  // Language label shown in GFG's language dropdown, e.g. "C++ (g++ 5.4)" or "Python3".
  function visibleLanguage() {
    const LANG_RE = /^(C\+\+|C|Java|Python ?3?|JavaScript|TypeScript)\b/i;
    for (const el of document.querySelectorAll('.divider.text, [class*="language"] [class*="selected"], [class*="dropdown"] .text')) {
      const t = (el.textContent || '').trim();
      if (t && t.length < 40 && LANG_RE.test(t)) return t;
    }
    return null;
  }

  function readEditor() {
    const requestId = ++editorRequests;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        editorWaiters.delete(requestId);
        resolve({ code: null, lang: null });
      }, 1500);
      editorWaiters.set(requestId, (data) => {
        clearTimeout(timer);
        resolve(data);
      });
      window.postMessage({ source: REQUEST_SOURCE, kind: 'editor', requestId }, location.origin);
    });
  }

  function startAttempt() {
    if (!currentSlug) return;
    if (attempt && !attempt.done && Date.now() - attempt.startedAt < 1500) return; // click + network for the same submit
    attempt = {
      id: `gfg-${currentSlug}-${Date.now()}`,
      slug: currentSlug,
      startedAt: Date.now(),
      sawAbsent: !pageHasSolvedText(),
      code: null,
      lang: null,
      done: false,
    };
    send({ type: 'SUBMISSION_STATUS', submissionId: attempt.id, slug: currentSlug, status: 'Judging…' });
  }

  async function onSolved() {
    const a = attempt;
    if (!a || a.done || a.slug !== currentSlug) return;
    a.done = true;

    let { code, lang } = a;
    const editor = await readEditor();
    if (!code) code = editor.code;
    lang = lang || visibleLanguage() || editor.lang;

    if (!code) {
      send({
        type: 'SUBMISSION_STATUS',
        submissionId: a.id,
        slug: a.slug,
        status: 'Accepted',
        error: 'Solved, but the code could not be read from the GFG editor.',
      });
      return;
    }

    const res = await send({ type: 'GFG_PROBLEM_FETCH', slug: a.slug });
    const problem = res?.ok ? res.result : { platform: 'gfg', titleSlug: a.slug, error: res?.error || 'Could not load problem details' };
    send({
      type: 'ACCEPTED',
      submission: { id: a.id, slug: a.slug, lang, code, timestamp: Math.floor(Date.now() / 1000), live: true },
      problem,
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== INTERCEPTOR) return;
    if (data.kind === 'editor') {
      editorWaiters.get(data.requestId)?.(data);
      editorWaiters.delete(data.requestId);
    } else if (data.kind === 'submit') {
      if (!attempt || attempt.done || Date.now() - attempt.startedAt > 1500) startAttempt();
      if (attempt) {
        attempt.code = data.code;
        attempt.lang = data.lang || attempt.lang;
      }
    } else if (data.kind === 'solved') {
      onSolved();
    }
  });

  // The Submit button (not "Compile & Run").
  document.addEventListener(
    'click',
    (event) => {
      const btn = event.target?.closest?.('button, [role="button"]');
      if (btn && /^\s*submit\s*$/i.test(btn.textContent || '')) startAttempt();
    },
    true,
  );

  function checkDom() {
    const a = attempt;
    if (!a || a.done) return;
    if (Date.now() - a.startedAt > ARM_WINDOW_MS) {
      a.done = true;
      return;
    }
    const present = pageHasSolvedText();
    if (!present) a.sawAbsent = true;
    else if (a.sawAbsent) onSolved();
  }

  function tick() {
    if (!alive) return;
    if (location.href !== lastHref) {
      lastHref = location.href;
      const slug = slugFromPath(location.pathname);
      if (slug !== currentSlug) {
        currentSlug = slug;
        attempt = null;
        announceProblem(slug);
      }
    }
    checkDom();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'REFRESH') {
      announceProblem(currentSlug);
      sendResponse({ ok: true, slug: currentSlug });
    }
    return false;
  });

  tick();
  const timer = setInterval(() => {
    if (!alive) clearInterval(timer);
    else tick();
  }, 1000);
})();
