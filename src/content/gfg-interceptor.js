// Runs in the GeeksforGeeks page's MAIN world at document_start (see manifest.json).
// - Observes GFG's own submit/result network calls (never modifies them) and forwards the submitted
//   code + language and any "solved" result to the isolated content script (gfg.js).
// - Answers 'editor' requests by reading the code and language straight from the Ace/Monaco editor,
//   which is the fallback when the network format is not recognised.
(() => {
  if (window.__dsa007GfgHooked) return;
  Object.defineProperty(window, '__dsa007GfgHooked', { value: true });

  const SOURCE = 'dsa007-gfg-interceptor';
  const REQUEST_SOURCE = 'dsa007-gfg-content';
  const SOLVED_RE = /problem solved successfully/i;
  const CODE_KEYS = ['user_code', 'code', 'source', 'source_code', 'typed_code', 'usercode', 'sourceCode'];
  const LANG_KEYS = ['language', 'lang', 'language_name', 'languageName', 'lang_name'];

  function urlOf(input) {
    try {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : (input && input.url) || '';
      return new URL(raw, location.href);
    } catch {
      return null;
    }
  }

  // Any GFG API call that looks like a submission or its result.
  function isInteresting(url) {
    if (!url || !/(^|\.)geeksforgeeks\.org$/.test(url.hostname)) return false;
    return /submi|result|judge|compile/i.test(url.pathname);
  }

  const isSubmitPath = (url) => /submit/i.test(url.pathname) && !/result/i.test(url.pathname);

  function post(message) {
    window.postMessage({ source: SOURCE, ...message }, location.origin);
  }

  function pick(obj, keys) {
    if (!obj || typeof obj !== 'object') return null;
    for (const k of keys) if (typeof obj[k] === 'string' && obj[k]) return obj[k];
    return null;
  }

  function bodyFields(body) {
    if (body == null) return null;
    try {
      if (typeof FormData !== 'undefined' && body instanceof FormData) return Object.fromEntries(body.entries());
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return Object.fromEntries(body.entries());
      if (typeof body !== 'string') return null;
      const text = body.trim();
      if (text.startsWith('{')) return JSON.parse(text);
      if (text.includes('=')) return Object.fromEntries(new URLSearchParams(text).entries());
    } catch {
      // ignore
    }
    return null;
  }

  function handle(url, requestBody, responseText) {
    if (isSubmitPath(url)) {
      const fields = bodyFields(requestBody);
      const code = pick(fields, CODE_KEYS);
      if (code) post({ kind: 'submit', code, lang: pick(fields, LANG_KEYS) });
    }
    if (typeof responseText === 'string' && SOLVED_RE.test(responseText)) {
      post({ kind: 'solved' });
    }
  }

  // ---- fetch ----
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = function (input, init) {
      const url = urlOf(input);
      const watch = isInteresting(url);
      let bodyPromise = Promise.resolve(null);
      if (watch) {
        try {
          if (init && init.body != null) bodyPromise = Promise.resolve(init.body);
          else if (input instanceof Request) bodyPromise = input.clone().text().catch(() => null);
        } catch {
          // ignore
        }
      }
      const result = originalFetch.apply(this, arguments);
      if (watch) {
        result
          .then((response) => Promise.all([bodyPromise, response.clone().text()]))
          .then(([body, text]) => handle(url, body, text))
          .catch(() => {});
      }
      return result;
    };
  }

  // ---- XMLHttpRequest ----
  const XHR = XMLHttpRequest.prototype;
  const originalOpen = XHR.open;
  const originalSend = XHR.send;
  XHR.open = function (method, url) {
    this.__dsa007GfgUrl = urlOf(String(url));
    return originalOpen.apply(this, arguments);
  };
  XHR.send = function (body) {
    const url = this.__dsa007GfgUrl;
    if (isInteresting(url)) {
      this.addEventListener('load', () => {
        try {
          let text = null;
          if (this.responseType === '' || this.responseType === 'text') text = this.responseText;
          else if (this.responseType === 'json') text = JSON.stringify(this.response);
          handle(url, body, text);
        } catch {
          // ignore
        }
      });
    }
    return originalSend.apply(this, arguments);
  };

  // ---- editor fallback ----
  function readEditor() {
    try {
      const aceEl = document.querySelector('.ace_editor');
      if (aceEl && window.ace?.edit) {
        const editor = window.ace.edit(aceEl);
        return { code: editor.getValue(), lang: editor.session?.getMode?.()?.$id || null };
      }
    } catch {
      // ignore
    }
    try {
      const model = window.monaco?.editor?.getModels?.()[0];
      if (model) return { code: model.getValue(), lang: model.getLanguageId?.() || null };
    } catch {
      // ignore
    }
    return { code: null, lang: null };
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== REQUEST_SOURCE || data.kind !== 'editor') return;
    post({ kind: 'editor', requestId: data.requestId, ...readEditor() });
  });
})();
