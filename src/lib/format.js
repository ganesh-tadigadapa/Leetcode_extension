// Pure helpers shared by the service worker, popup and unit tests.
// No chrome.* APIs in here so it can run under plain Node.

export const DEFAULT_SETTINGS = Object.freeze({
  owner: 'ganesh-tadigadapa',
  repo: 'DSA_007',
  basePath: 'LeetCode',
  gfgBasePath: 'GeeksforGeeks',
  autoSync: true,
  // What to do when an Accepted solution for the same problem + language is already in the repo:
  // 'append' (same file: comment out the old approach(es) and add the new one below, only if it
  // is a different solution), 'ask' (show a warning, change nothing), 'update' (replace the
  // file), 'version' (save alongside it as <number>_<title>_v2.<ext>).
  duplicateAction: 'append',
});

export const DUPLICATE_ACTIONS = ['append', 'ask', 'update', 'version'];

// LeetCode language slugs (as returned by the submit/check APIs and GraphQL `lang.name`).
const LANGUAGES = {
  cpp: { ext: 'cpp', label: 'C++' },
  python: { ext: 'py', label: 'Python' },
  python3: { ext: 'py', label: 'Python3' },
  java: { ext: 'java', label: 'Java' },
  javascript: { ext: 'js', label: 'JavaScript' },
  typescript: { ext: 'ts', label: 'TypeScript' },
  c: { ext: 'c', label: 'C' },
};

const LANGUAGE_ALIASES = {
  'c++': 'cpp',
  'python 3': 'python3',
  js: 'javascript',
  ts: 'typescript',
  py: 'python3',
  python2: 'python',
  // Ace editor modes (GeeksforGeeks editor) and GFG display names
  c_cpp: 'cpp',
  'ace/mode/c_cpp': 'cpp',
  'ace/mode/python': 'python3',
  'ace/mode/java': 'java',
  'ace/mode/javascript': 'javascript',
  'ace/mode/typescript': 'typescript',
};

export const SUPPORTED_LANGUAGE_LABELS = ['C++', 'Python', 'Java', 'JavaScript', 'TypeScript', 'C'];

export function getLanguage(lang) {
  if (!lang) return null;
  let key = String(lang).trim().toLowerCase();
  key = LANGUAGE_ALIASES[key] || key;
  if (!LANGUAGES[key]) {
    // GFG shows names like "C++ (g++ 5.4)", "Java (1.8)", "Python3", "C (gcc 5.4)".
    if (/^c\+\+|^cpp/.test(key)) key = 'cpp';
    else if (/^python ?3|^python\b/.test(key)) key = 'python3';
    else if (/^javascript|^node/.test(key)) key = 'javascript';
    else if (/^typescript/.test(key)) key = 'typescript';
    else if (/^java\b/.test(key)) key = 'java';
    else if (/^c\b(?!#)/.test(key)) key = 'c';
  }
  const info = LANGUAGES[key];
  return info ? { slug: key, ...info } : null;
}

// Ordered: the first group that matches any of the problem's tags wins.
// Structural / technique tags that define how a problem is solved come first;
// broad tags like Array/String are only used when nothing more specific applies.
const PRIORITY_CATEGORIES = [
  ['Linked_List', ['linked-list', 'doubly-linked-list']],
  ['Trie', ['trie']],
  ['Segment_Tree', ['segment-tree', 'binary-indexed-tree']],
  ['Trees', ['tree', 'binary-tree', 'binary-search-tree']],
  ['Graphs', [
    'graph', 'topological-sort', 'shortest-path', 'minimum-spanning-tree', 'union-find',
    'eulerian-circuit', 'strongly-connected-component', 'biconnected-component',
    'depth-first-search', 'breadth-first-search',
  ]],
  ['Dynamic_Programming', ['dynamic-programming', 'memoization']],
  ['Backtracking', ['backtracking']],
  ['Sliding_Window', ['sliding-window']],
  ['Binary_Search', ['binary-search']],
  ['Heap', ['heap-priority-queue']],
  ['Stack', ['stack', 'monotonic-stack']],
  ['Queue', ['queue', 'monotonic-queue']],
  ['Bit_Manipulation', ['bit-manipulation', 'bitmask']],
  ['Database', ['database']],
  ['Shell', ['shell']],
  ['Concurrency', ['concurrency']],
];

const GENERAL_CATEGORIES = {
  array: 'Arrays',
  string: 'Strings',
  'string-matching': 'Strings',
  'rolling-hash': 'Strings',
  'hash-table': 'Hash_Table',
  'hash-function': 'Hash_Table',
  counting: 'Hash_Table',
  'two-pointers': 'Two_Pointers',
  math: 'Math',
  'number-theory': 'Math',
  combinatorics: 'Math',
  geometry: 'Math',
  'probability-and-statistics': 'Math',
  sorting: 'Sorting',
  'counting-sort': 'Sorting',
  'bucket-sort': 'Sorting',
  'radix-sort': 'Sorting',
  'merge-sort': 'Sorting',
  quickselect: 'Sorting',
  greedy: 'Greedy',
  matrix: 'Matrix',
  'prefix-sum': 'Prefix_Sum',
  simulation: 'Simulation',
  recursion: 'Recursion',
  'divide-and-conquer': 'Divide_and_Conquer',
  design: 'Design',
  iterator: 'Design',
  'data-stream': 'Design',
  'ordered-set': 'Design',
};

// GeeksforGeeks topic tag names (lower-cased, spaces -> '-') mapped onto the LeetCode tag slugs above.
const GFG_TAG_ALIASES = {
  arrays: 'array',
  strings: 'string',
  tree: 'tree',
  'binary-search-tree': 'binary-search-tree',
  bst: 'binary-search-tree',
  graph: 'graph',
  'linked-list': 'linked-list',
  'dynamic-programming': 'dynamic-programming',
  dp: 'dynamic-programming',
  hash: 'hash-table',
  hashing: 'hash-table',
  'hash-map': 'hash-table',
  map: 'hash-table',
  set: 'hash-table',
  mathematical: 'math',
  maths: 'math',
  'number-theory': 'number-theory',
  'prime-number': 'number-theory',
  'bit-magic': 'bit-manipulation',
  'two-pointer-algorithm': 'two-pointers',
  'two-pointers': 'two-pointers',
  'sliding-window': 'sliding-window',
  'binary-search': 'binary-search',
  searching: 'array',
  sorting: 'sorting',
  heap: 'heap-priority-queue',
  'priority-queue': 'heap-priority-queue',
  stack: 'stack',
  queue: 'queue',
  deque: 'queue',
  recursion: 'recursion',
  backtracking: 'backtracking',
  greedy: 'greedy',
  matrix: 'matrix',
  trie: 'trie',
  'segment-tree': 'segment-tree',
  'prefix-sum': 'prefix-sum',
  'divide-and-conquer': 'divide-and-conquer',
  dfs: 'depth-first-search',
  bfs: 'breadth-first-search',
  'union-find': 'union-find',
  'disjoint-set': 'union-find',
  'topological-sort': 'topological-sort',
  'shortest-path': 'shortest-path',
  'pattern-searching': 'string-matching',
  'design-pattern': 'design',
  'data-structures': '',
  algorithms: '',
};

// GFG tag names ("Arrays", "Dynamic Programming", "Bit Magic") -> [{ name, slug }] with LeetCode slugs.
export function gfgTopicTags(names) {
  return (Array.isArray(names) ? names : [])
    .filter((n) => typeof n === 'string' && n.trim())
    .map((name) => {
      const raw = name.trim().toLowerCase().replace(/\s+/g, '-');
      const slug = raw in GFG_TAG_ALIASES ? GFG_TAG_ALIASES[raw] : raw;
      return { name: name.trim(), slug };
    })
    .filter((t) => t.slug);
}

export const CATEGORY_SUGGESTIONS = [
  ...new Set([...PRIORITY_CATEGORIES.map(([name]) => name), ...Object.values(GENERAL_CATEGORIES), 'Misc']),
].sort();

function tagSlug(tag) {
  if (!tag) return '';
  if (typeof tag === 'string') return tag.trim().toLowerCase().replace(/\s+/g, '-');
  return String(tag.slug || tag.name || '').trim().toLowerCase().replace(/\s+/g, '-');
}

function tagName(tag) {
  return typeof tag === 'string' ? tag : tag?.name || tag?.slug || '';
}

export function sanitizeFolder(name) {
  return String(name || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '');
}

// topicTags: [{ name, slug }] as returned by LeetCode GraphQL (order preserved).
export function categorize(topicTags) {
  const tags = Array.isArray(topicTags) ? topicTags.filter(Boolean) : [];
  if (tags.length === 0) return 'Misc';
  const slugs = new Set(tags.map(tagSlug));
  for (const [category, keys] of PRIORITY_CATEGORIES) {
    if (keys.some((k) => slugs.has(k))) return category;
  }
  for (const tag of tags) {
    const category = GENERAL_CATEGORIES[tagSlug(tag)];
    if (category) return category;
  }
  return sanitizeFolder(tagName(tags[0])) || 'Misc';
}

export function sanitizeTitle(title) {
  return String(title || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function sanitizeNumber(frontendId) {
  return String(frontendId ?? '').trim().replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

// "283", "Move Zeroes", "cpp" -> "283_Move_Zeroes.cpp"
export function buildFilename(frontendId, title, ext) {
  const number = sanitizeNumber(frontendId);
  const name = sanitizeTitle(title);
  if (!number || !name || !ext) throw new Error('Missing problem number, title or language');
  return `${number}_${name}.${ext}`;
}

export function joinPath(...parts) {
  return parts
    .map((p) => String(p || '').replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
}

export function commitMessage(frontendId, title, verb = 'Add', suffix = '') {
  return `${verb} LeetCode: ${String(frontendId).trim()} ${String(title).trim()}${suffix}`;
}

export function gfgCommitMessage(title, verb = 'Add', suffix = '') {
  return `${verb} GFG: ${String(title).trim()}${suffix}`;
}

export function isGfg(problem) {
  return problem?.platform === 'gfg';
}

// "268_Missing_Number.cpp", 2 -> "268_Missing_Number_v2.cpp"
export function versionedFilename(filename, version) {
  const dot = filename.lastIndexOf('.');
  return `${filename.slice(0, dot)}_v${version}${filename.slice(dot)}`;
}

// Next free version number given the paths of the existing solutions (the original counts as v1).
export function nextVersion(existingPaths) {
  let max = 1;
  for (const p of existingPaths) {
    const m = String(p).match(/_v(\d+)\.[^./]+$/i);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

export function ensureTrailingNewline(code) {
  const s = String(code ?? '');
  return s.endsWith('\n') ? s : `${s}\n`;
}

// UTF-8 safe base64 (btoa alone breaks on non-Latin1 characters in comments etc.).
export function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// Everything the uploader needs, derived from a LeetCode problem + accepted submission.
export function planUpload({ problem, submission, settings, categoryOverride }) {
  const gfg = isGfg(problem);
  if (!problem || !problem.title || (!gfg && !problem.questionFrontendId)) {
    throw new Error('Problem details are not loaded yet');
  }
  const lang = getLanguage(submission?.lang);
  if (!lang) {
    throw new Error(
      `Unsupported language "${submission?.lang || 'unknown'}". Supported: ${SUPPORTED_LANGUAGE_LABELS.join(', ')}`,
    );
  }
  if (gfg) return planGfgUpload({ problem, lang, settings, categoryOverride });
  const override = sanitizeFolder(categoryOverride);
  const category = override || categorize(problem.topicTags);
  const filename = buildFilename(problem.questionFrontendId, problem.title, lang.ext);
  const basePath = joinPath(settings?.basePath ?? DEFAULT_SETTINGS.basePath);
  return {
    lang,
    ext: lang.ext,
    category,
    filename,
    basePath,
    number: sanitizeNumber(problem.questionFrontendId),
    path: joinPath(basePath, category, filename),
    message: commitMessage(problem.questionFrontendId, problem.title),
    updateMessage: commitMessage(problem.questionFrontendId, problem.title, 'Update'),
    versionMessage: (v) => commitMessage(problem.questionFrontendId, problem.title, 'Add', ` (v${v})`),
    approachMessage: (n, tc) => commitMessage(problem.questionFrontendId, problem.title, 'Add', ` (approach ${n}, ${tc})`),
  };
}

// GeeksforGeeks problems have no public number: files are GeeksforGeeks/<Category>/<Title>.<ext>
// and duplicates are matched on the title (plus _vN versions) instead of the number.
function planGfgUpload({ problem, lang, settings, categoryOverride }) {
  const override = sanitizeFolder(categoryOverride);
  const category = override || categorize(problem.topicTags);
  const stem = sanitizeTitle(problem.title);
  if (!stem) throw new Error('Missing problem title');
  const filename = `${stem}.${lang.ext}`;
  const basePath = joinPath(settings?.gfgBasePath ?? DEFAULT_SETTINGS.gfgBasePath);
  const stemLower = stem.toLowerCase();
  const suffix = `.${lang.ext}`;
  return {
    lang,
    ext: lang.ext,
    category,
    filename,
    basePath,
    number: stem,
    path: joinPath(basePath, category, filename),
    // base: lower-cased file name without folders
    isSameProblem: (base) =>
      base === `${stemLower}${suffix}` || (base.startsWith(`${stemLower}_v`) && /^_v\d+$/.test(base.slice(stemLower.length, -suffix.length)) && base.endsWith(suffix)),
    message: gfgCommitMessage(problem.title),
    updateMessage: gfgCommitMessage(problem.title, 'Update'),
    versionMessage: (v) => gfgCommitMessage(problem.title, 'Add', ` (v${v})`),
    approachMessage: (n, tc) => gfgCommitMessage(problem.title, 'Add', ` (approach ${n}, ${tc})`),
  };
}
