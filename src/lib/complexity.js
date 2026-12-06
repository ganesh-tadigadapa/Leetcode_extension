// Time-complexity estimate + "is this a different approach?" check + multi-approach solution files.
// Pure (no chrome.* APIs) so it runs under plain Node in the tests.
//
// LeetCode / GFG don't report a solution's complexity, so it is read from the code:
//  1. an explicit comment wins:  // TC: O(n log n)   # Time Complexity: O(n^2)
//  2. otherwise a static estimate: loop nesting (constant / log / linear loops), sort calls,
//     heap / ordered-set / ordered-map operations, recursion (linear, divide & conquer,
//     tree / graph traversal, memoized DP, plain branching -> exponential).
// It is a heuristic: it labels each approach in the file, it does not decide whether to save.

const NOT_FUNCTIONS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'sizeof', 'else', 'do', 'new', 'delete',
  'throw', 'case', 'function', 'typeof', 'await', 'synchronized', 'elif', 'not', 'and', 'or',
  'in', 'print', 'range', 'len', 'min', 'max', 'super', 'this',
]);

// ---------- cost algebra: { p: power of n, l: power of log n, e: 0 poly | 1 2^n | 2 n!, label } ----------

const ONE = Object.freeze({ p: 0, l: 0, e: 0 });
const mul = (a, b) => ({ p: a.p + b.p, l: a.l + b.l, e: Math.max(a.e, b.e) });
const cmp = (a, b) => a.e - b.e || a.p - b.p || a.l - b.l;
const maxCost = (a, b) => {
  const c = cmp(a, b);
  if (c !== 0) return c > 0 ? a : b;
  return a.label ? a : b; // on a tie prefer the more descriptive label (O(V + E), O(m × n))
};
const LOOP_COST = { c: ONE, log: { p: 0, l: 1, e: 0 }, n: { p: 1, l: 0, e: 0 } };
const LEAF_COST = { log: { p: 0, l: 1, e: 0 }, n: { p: 1, l: 0, e: 0 }, nlogn: { p: 1, l: 1, e: 0 } };

export function formatCost(c) {
  if (c.label) return c.label;
  if (c.e === 2) return 'O(n!)';
  if (c.e === 1) return 'O(2^n)';
  const parts = [];
  if (c.p === 1) parts.push('n');
  else if (c.p > 1) parts.push(`n^${c.p}`);
  if (c.l === 1) parts.push('log n');
  else if (c.l > 1) parts.push(`log^${c.l} n`);
  return `O(${parts.join(' ') || '1'})`;
}

// ---------- source cleanup ----------

// Removes comments and string contents (strings become "") but keeps every newline, so
// Python indentation and line structure survive.
export function stripCode(code, ext) {
  const s = String(code ?? '').replace(/\r\n?/g, '\n');
  const py = ext === 'py';
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    const d = s[i + 1];
    if ((py && c === '#') || (!py && c === '/' && d === '/')) {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (!py && c === '/' && d === '*') {
      const end = s.indexOf('*/', i + 2);
      const stop = end < 0 ? s.length : end + 2;
      out += s.slice(i, stop).replace(/[^\n]/g, '');
      i = stop;
      continue;
    }
    if (py && (s.startsWith('"""', i) || s.startsWith("'''", i))) {
      const q = s.slice(i, i + 3);
      const end = s.indexOf(q, i + 3);
      const stop = end < 0 ? s.length : end + 3;
      out += `""${s.slice(i, stop).replace(/[^\n]/g, '')}`;
      i = stop;
      continue;
    }
    if (c === '"' || c === "'" || (c === '`' && !py)) {
      let j = i + 1;
      while (j < s.length && s[j] !== c && !(s[j] === '\n' && c !== '`')) j += s[j] === '\\' ? 2 : 1;
      out += '""';
      i = j + 1;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

// ---------- shared helpers ----------

const isIdStart = (ch) => /[A-Za-z_]/.test(ch || '');
const isIdChar = (ch) => /[\w$]/.test(ch || '');

function matchClose(s, i, open, close) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === open) depth++;
    else if (s[j] === close && --depth === 0) return j;
  }
  return s.length - 1;
}

function skipWs(s, i) {
  while (i < s.length && /\s/.test(s[i])) i++;
  return i;
}

// Names of heaps / ordered sets / ordered maps: their operations cost log n.
function logStructures(s) {
  const names = new Set();
  const patterns = [
    /\b(?:std::)?(?:priority_queue|set|map|multiset|multimap)\s*<[\s\S]*?>\s*(\w+)\s*[;({=,)]/g,
    /\b(?:PriorityQueue|TreeMap|TreeSet)\s*<[\s\S]*?>\s*(\w+)\s*[;=]/g,
    /(\w+)\s*=\s*new\s+(?:\w+\.)?(?:Min|Max)?(?:PriorityQueue|TreeMap|TreeSet)\b/g,
    /(\w+)\s*=\s*(?:\w+\.)?SortedList\s*\(/g,
  ];
  for (const re of patterns) for (const m of s.matchAll(re)) names.add(m[1]);
  return names;
}

const LOG_METHODS = new Set([
  'push', 'pop', 'insert', 'erase', 'find', 'count', 'lower_bound', 'upper_bound', 'emplace', 'add', 'offer',
  'poll', 'remove', 'put', 'get', 'containsKey', 'contains', 'floor', 'ceiling', 'floorKey', 'ceilingKey',
  'higher', 'lower', 'pollFirst', 'pollLast', 'bisect_left', 'bisect_right',
]);
const JS_LINEAR_METHODS = new Set(['indexOf', 'includes', 'forEach', 'map', 'filter', 'reduce', 'some', 'every', 'find', 'findIndex', 'splice', 'reverse', 'lastIndexOf']);

// Cost of the call that starts at identifier `w` (position i..after in s), or null.
function leafAt(s, i, after, w, ctx) {
  const prev = s[i - 1];
  const memberCall = prev === '.';
  const p = skipWs(s, after);
  const next = s[p];
  if (next === '(') {
    if (w === 'sort' || w === 'sorted' || w === 'stable_sort') return 'nlogn';
    if (['heappush', 'heappop', 'heappushpop', 'heapreplace', 'bisect_left', 'bisect_right', 'bisect', 'insort', 'binarySearch'].includes(w)) return 'log';
    if (!memberCall && ['lower_bound', 'upper_bound', 'binary_search'].includes(w)) return 'log';
    if (!memberCall && ctx.ext === 'cpp' && ['find', 'count', 'reverse', 'accumulate', 'max_element', 'min_element'].includes(w)) return 'n';
    if (memberCall && (ctx.ext === 'js' || ctx.ext === 'ts') && JS_LINEAR_METHODS.has(w)) return 'n';
    if (memberCall && ctx.ext === 'py' && (w === 'index' || w === 'count')) return 'n';
  }
  if (ctx.logVars.has(w) && !memberCall) {
    if (next === '[' && ctx.ext === 'cpp') return 'log';
    if (next === '.') {
      const m = /^\.\s*(\w+)\s*\(/.exec(s.slice(p, p + 40));
      if (m && LOG_METHODS.has(m[1])) return 'log';
    }
  }
  return null;
}

// Classifies a loop: 'c' (constant bound), 'log' (halving / doubling / binary search) or 'n'.
function loopKind(header, body, { forEach = false } = {}) {
  const h = header.trim();
  if (/\b(?:dirs|directions|dir|moves|deltas?)\b/.test(h) || /\bin\s*[[(]\s*[[(]/.test(h)) return 'c';
  if (/\b(?:adj|graph|g|neighbors|nbrs?|nei|edges)\s*\[/.test(h)) return 'c'; // amortized: O(V + E) overall
  if (forEach) {
    if (/^.*\bin\s+range\s*\(\s*-?\d+\s*(?:,\s*-?\d+\s*){0,2}\)\s*$/.test(h)) return 'c';
    return 'n';
  }
  const parts = h.split(';');
  if (parts.length === 3) {
    const [init, cond, step] = parts;
    if (/=\s*-?\d+\s*$/.test(init.trim()) && /^\s*\w+\s*(?:<|<=|>|>=|!=)\s*-?\d+\s*$/.test(cond)) return 'c';
    if (/(\*=|\/=|>>=|<<=)|=\s*\w+\s*(?:[*/]|>>|<<)\s*\w+/.test(step)) return 'log';
    if (!/[<>!=]/.test(cond) || !step.trim()) return whileKind(cond, body);
    return 'n';
  }
  if (/:/.test(h) && !/\?/.test(h)) return 'n'; // for (x : nums) / for (const x of a) handled below
  if (/\b(?:of|in)\b/.test(h) && !/[<>]=?/.test(h)) return 'n';
  return whileKind(h, body);
}

function whileKind(cond, body) {
  const vars = [...new Set(cond.match(/[A-Za-z_]\w*/g) || [])].filter((v) => !NOT_FUNCTIONS.has(v));
  for (const v of vars) {
    const shrink = new RegExp(
      `\\b${v}\\s*(?:\\/=|\\*=|>>=|<<=|\\/\\/=)|\\b${v}\\s*=\\s*${v}\\s*(?:\\/\\/|\\/|\\*|>>|<<)|\\b${v}\\s*=\\s*${v}\\s*&\\s*\\(\\s*${v}\\s*-\\s*1\\s*\\)`,
    );
    if (shrink.test(body)) return 'log';
  }
  // binary search: while (lo <= hi) { mid = ...; lo = mid + 1 / hi = mid ... }
  if (/\w+\s*<=?\s*\w+/.test(cond) && /\bmid\b|(?:\/\s*2|>>\s*1|\/\/\s*2)/.test(body) && /=\s*mid\b/.test(body)) return 'log';
  return 'n';
}

// An inner `while` that only moves a pointer declared outside the enclosing loop (sliding window)
// or pops a stack / queue (monotonic stack) does O(n) work in total, not per outer iteration.
function amortized(cond, body, outerBody) {
  if (outerBody == null) return false;
  const assigned = (v) => new RegExp(`(?:^|[^\\w.=!<>+\\-*/%&|^])${v}\\s*=(?!=)`, 'm').test(outerBody);
  const moved = [...`${cond};${body}`.matchAll(/(?:\+\+|--)\s*([A-Za-z_]\w*)|([A-Za-z_]\w*)\s*(?:\+\+|--|\+=\s*1\b|-=\s*1\b)/g)].map((m) => m[1] || m[2]);
  if (moved.length && moved.every((v) => !assigned(v))) return true;
  const popped = [...body.matchAll(/\b([A-Za-z_]\w*)\s*\.\s*(?:pop|pop_back|pop_front|poll|pollLast|pollFirst|removeLast|removeFirst|popleft|shift)\s*\(/g)].map((m) => m[1]);
  return popped.some((v) => new RegExp(`\\b${v}\\b`).test(cond) && !assigned(v));
}

const combine = (kind, children, leaves) => {
  let inner = ONE;
  for (const c of children) inner = maxCost(inner, c.cost);
  for (const l of leaves) inner = maxCost(inner, l);
  return mul(LOOP_COST[kind], inner);
};

// ---------- brace languages (C++, Java, C, JS, TS) ----------

function statementEnd(s, i, to) {
  let paren = 0;
  for (let j = i; j < to; j++) {
    const c = s[j];
    if (c === '(' || c === '[') paren++;
    else if (c === ')' || c === ']') paren--;
    else if (c === '{' && paren <= 0) {
      const e = matchClose(s, j, '{', '}');
      const k = skipWs(s, e + 1);
      if (s.startsWith('else', k) && !isIdChar(s[k + 4])) {
        j = k + 3;
        continue;
      }
      return Math.min(e + 1, to);
    } else if (c === ';' && paren <= 0) return j + 1;
  }
  return to;
}

function parseBraces(s, from, to, ctx, outerBody = null) {
  const children = [];
  const leaves = [];
  let i = from;
  while (i < to) {
    if (!isIdStart(s[i]) || isIdChar(s[i - 1])) {
      i++;
      continue;
    }
    let after = i;
    while (after < to && isIdChar(s[after])) after++;
    const w = s.slice(i, after);

    if (w === 'for' || w === 'while') {
      const p = skipWs(s, after);
      if (s[p] === '(') {
        const pe = matchClose(s, p, '(', ')');
        const header = s.slice(p + 1, pe);
        const b = skipWs(s, pe + 1);
        let bodyStart;
        let bodyEnd;
        let next;
        if (s[b] === '{') {
          const e = matchClose(s, b, '{', '}');
          [bodyStart, bodyEnd, next] = [b + 1, e, e + 1];
        } else {
          bodyStart = b;
          bodyEnd = statementEnd(s, b, to);
          next = bodyEnd;
        }
        const body = s.slice(bodyStart, bodyEnd);
        const inner = parseBraces(s, bodyStart, bodyEnd, ctx, body);
        let kind = loopKind(header, body);
        if (w === 'while' && kind === 'n' && amortized(header, body, outerBody)) kind = 'c';
        children.push({ kind, start: bodyStart, end: bodyEnd, cost: combine(kind, inner.children, inner.leaves) });
        i = next;
        continue;
      }
    }
    if (w === 'do') {
      const b = skipWs(s, after);
      if (s[b] === '{') {
        const e = matchClose(s, b, '{', '}');
        let header = '';
        let next = e + 1;
        const k = skipWs(s, e + 1);
        if (s.startsWith('while', k)) {
          const p = skipWs(s, k + 5);
          if (s[p] === '(') {
            const pe = matchClose(s, p, '(', ')');
            header = s.slice(p + 1, pe);
            next = pe + 1;
          }
        }
        const body = s.slice(b + 1, e);
        const inner = parseBraces(s, b + 1, e, ctx, body);
        const kind = whileKind(header, body);
        children.push({ kind, start: b + 1, end: e, cost: combine(kind, inner.children, inner.leaves) });
        i = next;
        continue;
      }
    }
    const leaf = leafAt(s, i, after, w, ctx);
    if (leaf) leaves.push(LEAF_COST[leaf]);
    i = after;
  }
  return { children, leaves };
}

function braceFunctions(s) {
  const fns = [];
  const add = (name, params, braceAt) => {
    if (!name || NOT_FUNCTIONS.has(name)) return;
    const end = matchClose(s, braceAt, '{', '}');
    fns.push({ name, params, start: braceAt + 1, end });
  };
  const defRe = /\b([A-Za-z_]\w*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(?:const\s*)?(?:noexcept\s*)?(?:->\s*[\w:<>,\s]+?\s*)?(?:throws\s+[\w.,\s]+)?\{/g;
  for (const m of s.matchAll(defRe)) add(m[1], m[2], m.index + m[0].length - 1);
  const lambdaRe = /\b(\w+)\s*=\s*(?:\[[^\]]*\]\s*)?(?:async\s*)?\(([^()]*)\)\s*(?:mutable\s*)?(?:->\s*[\w:<>]+\s*)?(?:=>\s*)?\{/g;
  for (const m of s.matchAll(lambdaRe)) add(m[1], m[2], m.index + m[0].length - 1);
  return fns;
}

// ---------- Python ----------

function pyLines(s) {
  return s.split('\n').map((raw) => {
    const text = raw.replace(/\s+$/, '');
    return { indent: text.length - text.trimStart().length, text: text.trim() };
  });
}

function blockEnd(lines, i) {
  let j = i + 1;
  while (j < lines.length && (!lines[j].text || lines[j].indent > lines[i].indent)) j++;
  return j;
}

function lineLeaves(text, ctx, skipFirstFor) {
  const leaves = [];
  let fors = 0;
  for (const m of text.matchAll(/[A-Za-z_]\w*/g)) {
    const w = m[0];
    if (isIdChar(text[m.index - 1])) continue;
    if (w === 'for') {
      if (skipFirstFor && m.index === 0) continue;
      fors++;
      continue;
    }
    const leaf = leafAt(text, m.index, m.index + w.length, w, ctx);
    if (leaf) leaves.push(LEAF_COST[leaf]);
  }
  if (fors) leaves.push({ p: fors, l: 0, e: 0 }); // comprehensions / generator expressions
  return leaves;
}

function parsePy(lines, from, to, ctx, outerBody = null) {
  const children = [];
  const leaves = [];
  let i = from;
  while (i < to) {
    const { text } = lines[i];
    const loop = text && /^(for|while)\b(.*):\s*(.*)$/.exec(text);
    if (loop) {
      const end = blockEnd(lines, i);
      const bodyText = [loop[3], ...lines.slice(i + 1, end).map((l) => l.text)].join('\n');
      const inner = parsePy(lines, i + 1, end, ctx, bodyText);
      inner.leaves.push(...lineLeaves(loop[3] || '', ctx, false), ...lineLeaves(loop[2], ctx, false));
      let kind = loop[1] === 'for' ? loopKind(loop[2], bodyText, { forEach: true }) : whileKind(loop[2], bodyText);
      if (loop[1] === 'while' && kind === 'n' && amortized(loop[2], bodyText, outerBody)) kind = 'c';
      children.push({ kind, start: i + 1, end, cost: combine(kind, inner.children, inner.leaves) });
      i = end;
      continue;
    }
    if (text) leaves.push(...lineLeaves(text, ctx, false));
    i++;
  }
  return { children, leaves };
}

function pyFunctions(lines) {
  const fns = [];
  lines.forEach((line, i) => {
    const m = /^def\s+(\w+)\s*\(([^)]*)\)/.exec(line.text);
    if (!m) return;
    const decorators = [];
    for (let k = i - 1; k >= 0 && lines[k].text.startsWith('@'); k--) decorators.push(lines[k].text);
    fns.push({ name: m[1], params: m[2], start: i + 1, end: blockEnd(lines, i), decorators, line: i });
  });
  return fns;
}

// ---------- recursion ----------

function callArgs(body, name) {
  const out = [];
  const re = new RegExp(`(?<![\\w$])${name}\\s*\\(`, 'g');
  for (const m of body.matchAll(re)) {
    const open = m.index + m[0].length - 1;
    out.push({ at: m.index, args: body.slice(open + 1, matchClose(body, open, '(', ')')) });
  }
  return out;
}

function memoDims(s) {
  let dims = 0;
  for (const m of s.matchAll(/\b(?:dp|memo|cache)\s*((?:\[[^\[\]]*\]\s*)+)/g)) dims = Math.max(dims, (m[1].match(/\[/g) || []).length);
  return dims;
}

function recursionCost({ name, params, body, inLoop, ctx, bodyCost, memoized, memoStates }) {
  const calls = callArgs(body, name);
  if (!calls.length) return null;
  const args = calls.map((c) => c.args).join(' | ');
  const k = calls.length;
  const loopWork = { p: bodyCost.p, l: bodyCost.l, e: 0 };

  if (memoized) {
    const dims = Math.max(1, memoStates ?? memoDims(ctx.code));
    return mul({ p: dims, l: 0, e: 0 }, loopWork);
  }
  if (/(?:->|\.)\s*(?:left|right|next)\b/.test(args)) return { p: 1, l: 0, e: 0 };
  const visited = /\b(?:vis|visited|seen|visit)\b/.test(ctx.code);
  if (visited && /\b(?:adj|graph|g|edges|neighbors|nbrs?|nei)\b/.test(ctx.code)) {
    return { p: 1, l: 0, e: 0, label: 'O(V + E)' };
  }
  const paramCount = params.split(',').map((x) => x.trim()).filter((x) => x && x !== 'self').length;
  if (k >= 4 && /\w+\s*\[[^\]]+\]\s*\[[^\]]+\]/.test(body) && paramCount >= 2) {
    return { p: 2, l: 0, e: 0, label: 'O(m × n)' };
  }
  if (/\bmid\b|\/\s*2\b|>>\s*1\b|\/\/\s*2\b/.test(args)) {
    if (k === 1) return mul({ p: 0, l: 1, e: 0 }, loopWork);
    return bodyCost.p > 0 || /\bmerge\w*\s*\(/.test(body) ? { p: 1, l: 1, e: 0 } : { p: 1, l: 0, e: 0 };
  }
  if (k === 1 && !inLoop) return mul({ p: 1, l: 0, e: 0 }, loopWork);
  if (inLoop && /\b(?:swap|used|taken|visited|vis|seen)\b/.test(body)) return { p: 0, l: 0, e: 2 };
  return { p: 0, l: 0, e: 1 };
}

// ---------- public API ----------

export function explicitComplexity(code) {
  const re = /\b(?:TC|T\.C\.?|time(?:\s+complexity)?)\s*(?:is|=|:|-|–|—)?\s*:?\s*(O\s*\((?:[^()\n]|\([^()\n]*\))*\))/i;
  const m = String(code ?? '').match(re);
  return m ? m[1].replace(/\s+/g, ' ').replace(/^O\s*\(\s*/, 'O(').replace(/\s*\)$/, ')') : null;
}

export function estimateTimeComplexity(code, ext) {
  const explicit = explicitComplexity(code);
  if (explicit) return explicit;
  const s = stripCode(code, ext);
  const ctx = { ext, logVars: logStructures(s), code: s };
  let total = ONE;

  if (ext === 'py') {
    const lines = pyLines(s);
    const top = parsePy(lines, 0, lines.length, ctx);
    for (const c of top.children) total = maxCost(total, c.cost);
    for (const l of top.leaves) total = maxCost(total, l);
    for (const fn of pyFunctions(lines)) {
      const inner = parsePy(lines, fn.start, fn.end, ctx);
      const body = lines.slice(fn.start, fn.end).map((l) => l.text).join('\n');
      let bodyCost = ONE;
      for (const c of inner.children) bodyCost = maxCost(bodyCost, c.cost);
      const loopsText = inner.children.map((c) => lines.slice(c.start - 1, c.end).map((l) => l.text).join('\n')).join('\n');
      const decorated = fn.decorators.some((d) => /cache/.test(d));
      const memoized = decorated || /\b(?:memo|dp|cache)\b/.test(body);
      const paramCount = fn.params.split(',').map((x) => x.trim()).filter((x) => x && x !== 'self').length;
      const rec = recursionCost({
        name: fn.name,
        params: fn.params,
        body,
        inLoop: new RegExp(`\\b${fn.name}\\s*\\(`).test(loopsText),
        ctx,
        bodyCost,
        memoized,
        memoStates: decorated ? paramCount : undefined,
      });
      if (rec) total = maxCost(total, rec);
    }
    return formatCost(graphLabel(total, s));
  }

  const top = parseBraces(s, 0, s.length, ctx);
  const walk = (nodes) => nodes.forEach((n) => (total = maxCost(total, n.cost)));
  walk(top.children);
  for (const l of top.leaves) total = maxCost(total, l);
  for (const fn of braceFunctions(s)) {
    const body = s.slice(fn.start, fn.end);
    const inner = parseBraces(s, fn.start, fn.end, ctx);
    let bodyCost = ONE;
    for (const c of inner.children) bodyCost = maxCost(bodyCost, c.cost);
    const loopsText = inner.children.map((c) => s.slice(c.start, c.end)).join('\n');
    const rec = recursionCost({
      name: fn.name,
      params: fn.params,
      body,
      inLoop: new RegExp(`(?<![\\w$])${fn.name}\\s*\\(`).test(loopsText),
      ctx,
      bodyCost,
      memoized: /\b(?:memo|dp|cache)\b/.test(body),
    });
    if (rec) total = maxCost(total, rec);
  }
  return formatCost(graphLabel(total, s));
}

// Linear work over an adjacency list with a visited set is O(V + E).
function graphLabel(total, s) {
  const linear = total.e === 0 && total.p === 1 && total.l === 0 && !total.label;
  if (linear && /\b(?:vis|visited|seen)\b/.test(s) && /\b(?:adj|graph|neighbors)\b/.test(s)) return { ...total, label: 'O(V + E)' };
  return total;
}

// ---------- same solution vs. different approach ----------

function tokens(code, ext) {
  return (stripCode(code, ext).match(/[A-Za-z_]\w*|\d+(?:\.\d+)?|[^\s\w]/g) || []).slice(0, 4000);
}

// Longest common subsequence length of two token lists.
function lcs(a, b) {
  if (!a.length || !b.length) return 0;
  let prev = new Uint16Array(b.length + 1);
  let cur = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

// Same solution = identical once comments and whitespace are ignored, or only small edits
// (renamed variables, ++i vs i++, a tweak or two). Anything else is a different approach,
// whether or not its time complexity is the same. "Small" = at most 12% of the tokens (min 4)
// added/removed; counting changed tokens, not a ratio, so the shared LeetCode class/function
// boilerplate can't make two short but different solutions look alike.
export const SMALL_EDIT_SHARE = 0.12;

// Keywords, primitive types and library names carry the shape of an algorithm, so they are
// compared as-is. Everything else is a local name and is compared only as "some identifier".
const LITERAL_WORDS = new Set([
  // C / C++ / Java / JS / TS
  'auto', 'bool', 'boolean', 'break', 'case', 'catch', 'char', 'class', 'const', 'continue',
  'default', 'delete', 'do', 'double', 'else', 'enum', 'extends', 'false', 'final', 'float',
  'for', 'function', 'if', 'implements', 'import', 'int', 'let', 'long', 'new', 'null',
  'nullptr', 'of', 'private', 'protected', 'public', 'return', 'short', 'signed', 'static',
  'struct', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'unsigned', 'using',
  'var', 'void', 'while', 'yield', 'namespace', 'std', 'size_t', 'Integer', 'String', 'Long',
  'Character', 'Boolean', 'number', 'string', 'vector', 'array', 'pair', 'map', 'set',
  'unordered_map', 'unordered_set', 'multiset', 'multimap', 'stack', 'queue', 'deque',
  'priority_queue', 'list', 'List', 'ArrayList', 'LinkedList', 'Map', 'HashMap', 'TreeMap',
  'Set', 'HashSet', 'TreeSet', 'Deque', 'ArrayDeque', 'Queue', 'Stack', 'PriorityQueue',
  'INT_MAX', 'INT_MIN', 'LLONG_MAX', 'LLONG_MIN',
  // Python
  'and', 'as', 'def', 'elif', 'except', 'from', 'global', 'in', 'is', 'lambda', 'None',
  'nonlocal', 'not', 'or', 'pass', 'raise', 'self', 'True', 'False', 'with', 'dict', 'tuple',
]);

export function isSameSolution(oldCode, newCode, ext) {
  const a = tokens(oldCode, ext);
  const b = tokens(newCode, ext);
  if (a.join(' ') === b.join(' ')) return true;
  // Rename-insensitive: every local name becomes the same placeholder. Numbering names by
  // first appearance would let one extra variable near the top (int n = nums.size();)
  // renumber everything after it and look like a rewrite. Function / method names
  // (followed by "(" or after ".") are kept, so sorted(a) and min(a) stay different.
  const canon = (ts) => ts.map((t, i) => {
    if (!/^[A-Za-z_]/.test(t) || LITERAL_WORDS.has(t) || ts[i + 1] === '(' || ts[i - 1] === '.') return t;
    return '#';
  });
  const ca = canon(a);
  const cb = canon(b);
  const changed = ca.length + cb.length - 2 * lcs(ca, cb);
  return changed <= Math.max(4, SMALL_EDIT_SHARE * (ca.length + cb.length));
}

// ---------- multi-approach solution files ----------

export const commentPrefix = (ext) => (ext === 'py' ? '#' : '//');

const HEADER_RE = /^\s*(?:\/\/|#)\s*=====\s*Approach\s+(\d+)\s*[·|-]\s*Time:\s*(.+?)(?:\s*[·|-]\s*(\d{4}-\d{2}-\d{2}))?\s*=====\s*$/;

function trimBlankLines(lines) {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a++;
  while (b > a && !lines[b - 1].trim()) b--;
  return lines.slice(a, b);
}

function uncomment(line, prefix) {
  if (line.trim() === prefix) return '';
  if (line.startsWith(`${prefix} `)) return line.slice(prefix.length + 1);
  if (line.startsWith(prefix)) return line.slice(prefix.length);
  return line;
}

// File text -> { preamble, approaches: [{ n, tc, date, code }] }. A plain file (no headers yet)
// is a single approach whose complexity is estimated from its code.
export function parseSolutionFile(text, ext) {
  const prefix = commentPrefix(ext);
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const heads = [];
  lines.forEach((l, i) => {
    const m = HEADER_RE.exec(l);
    if (m) heads.push({ i, n: Number(m[1]), tc: m[2].trim(), date: m[3] || null });
  });
  if (!heads.length) {
    const code = trimBlankLines(lines).join('\n');
    return { preamble: '', approaches: [{ n: 1, tc: estimateTimeComplexity(code, ext), date: null, code }] };
  }
  const approaches = heads.map((h, k) => {
    const end = k + 1 < heads.length ? heads[k + 1].i : lines.length;
    let body = trimBlankLines(lines.slice(h.i + 1, end));
    if (k < heads.length - 1) body = body.map((l) => uncomment(l, prefix));
    return { n: h.n, tc: h.tc, date: h.date, code: body.join('\n') };
  });
  return { preamble: trimBlankLines(lines.slice(0, heads[0].i)).join('\n'), approaches };
}

// Every approach but the last is commented out; the last one is live code.
export function renderSolutionFile({ preamble = '', approaches }, ext) {
  const prefix = commentPrefix(ext);
  const blocks = approaches.map((a, idx) => {
    const header = `${prefix} ===== Approach ${a.n} · Time: ${a.tc}${a.date ? ` · ${a.date}` : ''} =====`;
    const lines = trimBlankLines(String(a.code).replace(/\r\n?/g, '\n').split('\n'));
    const live = idx === approaches.length - 1;
    const body = live ? lines : lines.map((l) => (l.trim() ? `${prefix} ${l}` : prefix));
    return [header, ...body].join('\n');
  });
  return `${preamble ? `${preamble}\n\n` : ''}${blocks.join('\n\n')}\n`;
}

// Decides what to do with a new accepted solution for a file that already has one or more.
// -> { same: true, approach, tc }                        nothing to commit
// -> { same: false, approach, tc, content }              new file text (old approaches commented out)
export function addApproach(existingText, newCode, ext, { date = null } = {}) {
  const file = parseSolutionFile(existingText, ext);
  for (const a of file.approaches) {
    if (isSameSolution(a.code, newCode, ext)) return { same: true, approach: a.n, tc: a.tc };
  }
  const n = Math.max(...file.approaches.map((a) => a.n)) + 1;
  const tc = estimateTimeComplexity(newCode, ext);
  const content = renderSolutionFile({ ...file, approaches: [...file.approaches, { n, tc, date, code: newCode }] }, ext);
  return { same: false, approach: n, tc, content };
}
