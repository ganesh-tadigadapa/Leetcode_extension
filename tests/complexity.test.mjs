import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateTimeComplexity as tc,
  isSameSolution,
  addApproach,
  parseSolutionFile,
  explicitComplexity,
} from '../src/lib/complexity.js';

test('explicit TC comment wins', () => {
  assert.equal(explicitComplexity('// TC: O(n log n)\nint x;'), 'O(n log n)');
  assert.equal(explicitComplexity('# Time Complexity: O( n * m )'), 'O(n * m)');
  assert.equal(tc('// Time: O(n + k)\nfor (int i=0;i<n;i++) for(int j=0;j<n;j++) x++;', 'cpp'), 'O(n + k)');
});

test('loops: nesting, constant bounds, halving, binary search', () => {
  assert.equal(tc('int f(int n){ return n * 2; }', 'cpp'), 'O(1)');
  assert.equal(tc('for (int i = 0; i < n; i++) s += a[i];', 'cpp'), 'O(n)');
  assert.equal(tc('for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) s++;', 'cpp'), 'O(n^2)');
  assert.equal(tc('for (int i = 0; i < n; i++) { for (int j = 0; j < n; j++) { for (int k = 0; k < n; k++) {} } }', 'java'), 'O(n^3)');
  assert.equal(tc('for (int b = 0; b < 32; b++) c += n >> b & 1;', 'cpp'), 'O(1)');
  assert.equal(tc('for (int i = 1; i < n; i *= 2) c++;', 'cpp'), 'O(log n)');
  assert.equal(tc('while (lo <= hi) { int mid = (lo + hi) / 2; if (a[mid] < t) lo = mid + 1; else hi = mid - 1; }', 'cpp'), 'O(log n)');
  assert.equal(tc('for (int i = 0; i < n; i++) { int lo = 0, hi = n; while (lo < hi) { int mid = (lo + hi) >> 1; if (a[mid] < i) lo = mid + 1; else hi = mid; } }', 'cpp'), 'O(n log n)');
  assert.equal(tc('def f(n):\n    s = 0\n    for i in range(n):\n        for j in range(i):\n            s += j\n    return s\n', 'py'), 'O(n^2)');
  assert.equal(tc('def f(a):\n    return [x * y for x in a for y in a]\n', 'py'), 'O(n^2)');
});

test('sorting and log-time structures', () => {
  assert.equal(tc('sort(a.begin(), a.end()); for (int x : a) s += x;', 'cpp'), 'O(n log n)');
  assert.equal(tc('def f(a):\n    a.sort()\n    return a[0]\n', 'py'), 'O(n log n)');
  assert.equal(tc('set<int> st; for (int x : a) st.insert(x);', 'cpp'), 'O(n log n)');
  assert.equal(tc('unordered_set<int> st; for (int x : a) st.insert(x);', 'cpp'), 'O(n)');
  assert.equal(tc('PriorityQueue<Integer> pq = new PriorityQueue<>(); for (int x : a) pq.offer(x);', 'java'), 'O(n log n)');
  assert.equal(tc('import heapq\ndef f(a):\n    h = []\n    for x in a:\n        heapq.heappush(h, x)\n', 'py'), 'O(n log n)');
});

test('amortized inner loops: sliding window and monotonic stack stay linear', () => {
  assert.equal(tc('int l = 0; for (int r = 0; r < n; r++) { sum += a[r]; while (sum > k) { sum -= a[l]; l++; } }', 'cpp'), 'O(n)');
  assert.equal(tc('def f(a, k):\n    l = 0\n    for r in range(len(a)):\n        while a[r] - a[l] > k:\n            l += 1\n', 'py'), 'O(n)');
  assert.equal(tc('for (int i = 1; i < n; i++) { int j = i; while (j > 0 && a[j - 1] > a[j]) { swap(a[j], a[j - 1]); j--; } }', 'cpp'), 'O(n^2)');
});

test('recursion', () => {
  assert.equal(tc('int fib(int n) { if (n < 2) return n; return fib(n - 1) + fib(n - 2); }', 'cpp'), 'O(2^n)');
  assert.equal(tc('int fact(int n) { return n <= 1 ? 1 : n * fact(n - 1); }', 'cpp'), 'O(n)');
  assert.equal(tc('int depth(TreeNode* r) { if (!r) return 0; return 1 + max(depth(r->left), depth(r->right)); }', 'cpp'), 'O(n)');
  assert.equal(tc('vector<int> dp; int go(int i) { if (i < 2) return i; if (dp[i] != -1) return dp[i]; return dp[i] = go(i - 1) + go(i - 2); }', 'cpp'), 'O(n)');
  assert.equal(tc('int memo[105][105]; int go(int i, int j) { if (memo[i][j]) return memo[i][j]; return memo[i][j] = go(i + 1, j) + go(i, j + 1); }', 'cpp'), 'O(n^2)');
  assert.equal(tc('double p(double x, int n) { if (n == 0) return 1; double h = p(x, n / 2); return n % 2 ? h * h * x : h * h; }', 'cpp'), 'O(log n)');
  assert.equal(tc('void ms(vector<int>& a, int l, int r) { if (l >= r) return; int mid = (l + r) / 2; ms(a, l, mid); ms(a, mid + 1, r); merge(a, l, mid, r); }', 'cpp'), 'O(n log n)');
  assert.equal(tc('from functools import lru_cache\nclass Solution:\n    def f(self, n):\n        @lru_cache(None)\n        def go(i, j):\n            if i == 0: return 1\n            return go(i - 1, j) + go(i, j - 1)\n        return go(n, n)\n', 'py'), 'O(n^2)');
});

test('same solution vs different approach', () => {
  const a = 'int f(vector<int>& v){ int s = 0; for (int i = 0; i < v.size(); i++) s += v[i]; return s; }';
  assert.ok(isSameSolution(a, a.replace(/\bs\b/g, 'sum'), 'cpp'), 'renamed variable');
  assert.ok(isSameSolution(a, a.replace('i++', '++i'), 'cpp'), 'i++ -> ++i');
  assert.ok(isSameSolution(a, `// my solution\n${a.replace(/ /g, '  ')}`, 'cpp'), 'comments / spacing');
  const b = 'int f(vector<int>& v){ return accumulate(v.begin(), v.end(), 0); }';
  assert.ok(!isSameSolution(a, b, 'cpp'), 'same O(n), different approach');
});

test('same solution: one extra variable plus renames is still the same approach', () => {
  const linear = `class Solution {
public:
    int search(vector<int>& nums, int target) {
        for (int i = 0; i < nums.size(); i++) {
            if (nums[i] == target) return i;
        }
        return -1;
    }
};`;
  const withN = linear
    .replace('        for', '        int n = nums.size();\n        for')
    .replace('i < nums.size()', 'i < n');
  assert.ok(isSameSolution(linear, withN, 'cpp'), 'added int n = nums.size()');
  const renamed = withN.replace(/\bnums\b/g, 'arr').replace(/\bi\b/g, 'idx').replace(/\btarget\b/g, 'k');
  assert.ok(isSameSolution(linear, renamed, 'cpp'), 'extra variable and every name changed');

  const binary = `class Solution {
public:
    int search(vector<int>& nums, int target) {
        int lo = 0, hi = nums.size() - 1;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] == target) return mid;
            if (nums[mid] < target) lo = mid + 1;
            else hi = mid - 1;
        }
        return -1;
    }
};`;
  assert.ok(!isSameSolution(linear, binary, 'cpp'), 'linear vs binary search');
  assert.ok(!isSameSolution(withN, binary, 'cpp'), 'linear (with n) vs binary search');
});

test('same solution: Python brute force vs hash map stay different, renames do not', () => {
  const brute = `class Solution:
    def twoSum(self, nums, target):
        for i in range(len(nums)):
            for j in range(i + 1, len(nums)):
                if nums[i] + nums[j] == target:
                    return [i, j]
`;
  const hashed = `class Solution:
    def twoSum(self, nums, target):
        seen = {}
        for i, x in enumerate(nums):
            if target - x in seen:
                return [seen[target - x], i]
            seen[x] = i
`;
  const n = brute.replace('        for i', '        n = len(nums)\n        for i').replace(/len\(nums\)\)/g, 'n)');
  assert.ok(isSameSolution(brute, n, 'py'), 'added n = len(nums)');
  assert.ok(!isSameSolution(brute, hashed, 'py'), 'nested loops vs hash map');
});

test('addApproach: legacy plain file -> two headed approaches; Python uses #', () => {
  const old = 'class Solution:\n    def f(self, a):\n        return sorted(a)[0]\n';
  const neu = 'class Solution:\n    def f(self, a):\n        return min(a)\n';
  const r = addApproach(old, neu, 'py', { date: '2026-12-05' });
  assert.equal(r.same, false);
  assert.equal(r.approach, 2);
  assert.equal(
    r.content,
    '# ===== Approach 1 · Time: O(n log n) =====\n# class Solution:\n#     def f(self, a):\n#         return sorted(a)[0]\n\n' +
      '# ===== Approach 2 · Time: O(1) · 2026-12-05 =====\nclass Solution:\n    def f(self, a):\n        return min(a)\n',
  );
  const parsed = parseSolutionFile(r.content, 'py');
  assert.deepEqual(parsed.approaches.map((x) => x.n), [1, 2]);
  assert.equal(parsed.approaches[0].code, old.trimEnd(), 'commented code round-trips exactly');
  assert.equal(addApproach(r.content, old, 'py').same, true, 'old approach resubmitted -> same');
});

test('addApproach keeps code comments and blank lines intact through comment/uncomment', () => {
  const old = 'int f() {\n    // note\n\n    return 1;\n}';
  const r = addApproach(old, 'int f() { int s = 0; for (int i = 0; i < 9; i++) s++; return s; }', 'cpp');
  assert.match(r.content, /\/\/ int f\(\) \{\n\/\/     \/\/ note\n\/\/\n\/\/     return 1;\n\/\/ \}/);
  assert.equal(parseSolutionFile(r.content, 'cpp').approaches[0].code, old);
});
