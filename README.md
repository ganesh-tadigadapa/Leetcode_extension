# DSA_007 LeetCode + GFG Sync

Chrome (Manifest V3) extension that commits your **Accepted** LeetCode and GeeksforGeeks solutions to
[`ganesh-tadigadapa/DSA_007`](https://github.com/ganesh-tadigadapa/DSA_007). LeetCode solutions go under `LeetCode/<Category>/`:

```
LeetCode/Arrays/283_Move_Zeroes.cpp      commit: "Add LeetCode: 283 Move Zeroes"
```

There's no backend and there are no runtime dependencies. The extension calls the GitHub REST API directly with a fine-grained token that can only access the DSA_007 repository.

## Install

```bash
npm run build        # generates icons, validates manifest, runs tests, writes dist/
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick this project folder (or `dist/`).
3. The Settings page opens. Create a token:
   - Go to https://github.com/settings/personal-access-tokens/new.
   - Under **Repository access**, choose *Only select repositories* and pick `ganesh-tadigadapa/DSA_007`.
   - Under **Repository permissions**, set **Contents** to *Read and write*. Leave everything else as *No access*.
4. Paste the token and click **Save & test connection**. The owner and repository fields default to
   `ganesh-tadigadapa` / `DSA_007`. Change them if you want the solutions in your own repo.

LeetCode and GFG problem tabs that were already open get the scripts injected when the extension is installed
or reloaded, so you don't have to refresh them. If the popup still shows nothing, a page refresh fixes it.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Keeps the token and settings in `chrome.storage.local`. They are not synced to your Google account. |
| `scripting` | Injects the content scripts into LeetCode/GFG tabs that were open before install. |
| `api.github.com` | Reads the repo tree and commits files through the Contents API. The token is only sent here. |
| `leetcode.com` | Watches submissions and reads the problem and the accepted code through LeetCode's GraphQL API. |
| `www.` / `practice.geeksforgeeks.org` | Same thing for GFG problem pages. |
| `practiceapi.geeksforgeeks.org` | Gets the title, difficulty and topic tags of a GFG problem. |

## GeeksforGeeks

Solved GFG problems go to `GeeksforGeeks/<Category>/<Title>.<ext>`:

```
GeeksforGeeks/Arrays/Second_Largest.cpp      commit: "Add GFG: Second Largest"
```

- `src/content/gfg.js` runs on `geeksforgeeks.org/problems/*`. It starts watching when you click **Submit** (not Compile & Run) and fires when "Problem Solved Successfully" shows up.
- `src/content/gfg-interceptor.js` (MAIN world) reads the code and language from GFG's own submit request. If that request format isn't recognized, it falls back to reading the editor (Ace/Monaco) and the language dropdown.
- Title, difficulty and topic tags come from `practiceapi.geeksforgeeks.org/api/vr/problems/<slug>/`. GFG tag names (Arrays, Bit Magic, Mathematical…) map onto the same folders as LeetCode.
- Duplicates are matched by title + extension (including `_vN` versions), and the same duplicate options apply. The folder can be changed in Settings (**GFG folder**).

## How it works

| Piece | Role |
|---|---|
| `src/content/interceptor.js` | Runs in the page (MAIN world). Watches LeetCode's own `/problems/<slug>/submit/` and `/submissions/detail/<id>/check/` calls and only observes them. |
| `src/content/content.js` | Tracks the current problem through the LeetCode GraphQL `question` query (number, title, tags). On Accepted, it loads the code and language from GraphQL `submissionDetails`. LeetCode's server is the source of truth, so a page script can't fake an upload. It also has a fallback: if LeetCode's network API changes, it reads the "Accepted" result panel in the page. |
| `src/background.js` | Holds per-tab state, runs auto-sync, checks for duplicates and commits through the GitHub Contents API. |
| `src/lib/format.js` | Maps tags to folders, builds filenames, maps languages to extensions (C++ `.cpp`, Python `.py`, Java `.java`, JavaScript `.js`, TypeScript `.ts`). |
| `src/popup/` | Shows GitHub status, the auto-sync toggle, the current problem, the submission status, the target path (folder is editable before a manual upload) and the Upload button. |

### Re-solving a problem: every approach in one file
Before each upload the extension lists the repo tree and looks for a solution with the same problem number
(GFG: title) and extension, even in a different folder. If one exists, by default (Settings → *Same file*):

- **Different approach** → the old code is commented out and the new one is added below it in the **same file**.
  This happens even when the time complexity is the same, as long as the code is really different.
- **Same solution** (identical, or only small edits: renamed variables, `i++` → `++i`, formatting, comments; at most
  ~12% of the tokens changed) → nothing is committed, and the popup says which approach it matches. It is compared against
  **every** approach in the file, not just the latest one.

```cpp
// ===== Approach 1 · Time: O(n^2) =====
// class Solution {
// public:
//     ...
// };

// ===== Approach 2 · Time: O(n) · 2026-12-05 =====
class Solution {
public:
    ...
};
```
Commit: `Add LeetCode: 283 Move Zeroes (approach 2, O(n))`. Python files use `#`. The first upload of a problem stays plain code.

**Time complexity label.** Write it yourself with a comment such as `// TC: O(n log n)` (or `# Time Complexity: O(n^2)`).
Without one, it is estimated from the code (`src/lib/complexity.js`): loop nesting, constant / halving / binary-search loops,
sliding-window and monotonic-stack loops (amortized), `sort`, heaps and ordered sets/maps, and recursion
(linear, divide & conquer, tree/graph/grid DFS, memoized DP, branching → `O(2^n)`, permutations → `O(n!)`).
It is a best-effort estimate. It labels approaches and does not decide whether one gets saved.

The other Settings choices still exist: *ask* (warn, change nothing), *update* (replace the file; old code stays in Git
history) and *version* (separate `_v2`, `_v3` files). A file is only ever written with the `sha` GitHub reported, so a
file that changed on GitHub in the meantime is never clobbered.

### Category rules
The first matching specific technique wins. The order is Linked_List, Trie, Segment_Tree, Trees, Graphs, Dynamic_Programming,
Backtracking, Sliding_Window, Binary_Search, Heap, Stack, Queue, Bit_Manipulation and so on. If none match, the first broad tag is used: Arrays, Strings,
Hash_Table, Two_Pointers, Math, Sorting, Greedy, Matrix and so on. For example, Move Zeroes has the tags Array and Two Pointers, so it goes to `Arrays`. Before a
manual upload you can change the folder in the popup. Edit the rules in `src/lib/format.js`.

## Development

```bash
npm test             # unit + simulated worker/content-script tests (node:test)
npm run validate     # manifest + file references + JS syntax
```
After editing, click the reload icon on the extension card in `chrome://extensions` and refresh LeetCode tabs.
