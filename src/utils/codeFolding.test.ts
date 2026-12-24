import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFoldRanges, computeHiddenLines } from './codeFolding.ts';

test('computeFoldRanges detects nested brace blocks and skips braces in strings/comments', () => {
  const code = [
    'function setup(app) {',
    '  const label = "{ not a block }";',
    '  // { also not a block',
    '  if (app) {',
    '    console.log("hi");',
    '  }',
    '  return app;',
    '}',
  ].join('\n');

  const ranges = computeFoldRanges(code, 'javascript');
  assert.equal(ranges.get(1), 8);
  assert.equal(ranges.get(2), undefined);
  assert.equal(ranges.get(3), undefined);
  assert.equal(ranges.get(4), 6);
});

test('computeFoldRanges handles Python indentation blocks', () => {
  const code = [
    'def calculate(items):',
    '    total = 0',
    '    for item in items:',
    '        total += item',
    '    return total',
    '',
    'print(calculate([1, 2]))',
  ].join('\n');

  const ranges = computeFoldRanges(code, 'python');
  assert.equal(ranges.get(1), 5);
  assert.equal(ranges.get(3), 4);
});

test('computeHiddenLines hides interior lines of folded blocks while keeping header line', () => {
  const ranges = new Map<number, number>([
    [1, 6],
    [3, 5],
  ]);
  const hidden = computeHiddenLines(ranges, new Set([1]));
  assert.equal(hidden.has(1), false);
  assert.equal(hidden.has(2), true);
  assert.equal(hidden.has(5), true);
  assert.equal(hidden.has(6), true);
  assert.equal(hidden.has(7), false);
});
