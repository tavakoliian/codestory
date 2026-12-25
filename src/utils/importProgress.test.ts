import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExactPercent,
  computeResultTransferProgress,
  concatBytes,
  formatTransferSize,
  indexOfNewline,
  parseSafeContentLength,
} from './importProgress.ts';

test('computeExactPercent returns clamped 0..100 integers or null when denominator is unknown', () => {
  assert.equal(computeExactPercent(0, 100), 0);
  assert.equal(computeExactPercent(50, 100), 50);
  assert.equal(computeExactPercent(150, 100), 100);
  assert.equal(computeExactPercent(-10, 100), 0);
  assert.equal(computeExactPercent(5, 0), null);
  assert.equal(computeExactPercent(5, -3), null);
  assert.equal(computeExactPercent(Number.NaN, 100), null);
});

test('parseSafeContentLength rejects compressed responses to avoid >100% mismatch', () => {
  assert.equal(parseSafeContentLength('1048576', null), 1048576);
  assert.equal(parseSafeContentLength('2048', 'identity'), 2048);
  assert.equal(parseSafeContentLength('1048576', 'gzip'), null);
  assert.equal(parseSafeContentLength('1048576', 'br'), null);
  assert.equal(parseSafeContentLength('0', null), null);
  assert.equal(parseSafeContentLength('not-a-number', null), null);
  assert.equal(parseSafeContentLength(null, null), null);
});

test('formatTransferSize formats B, KB, and MB cleanly', () => {
  assert.equal(formatTransferSize(0), '0 KB');
  assert.equal(formatTransferSize(512), '512 B');
  assert.equal(formatTransferSize(10 * 1024), '10.0 KB');
  assert.equal(formatTransferSize(250 * 1024), '250 KB');
  assert.equal(formatTransferSize(5.4 * 1024 * 1024), '5.4 MB');
  assert.equal(formatTransferSize(120 * 1024 * 1024), '120 MB');
});

test('byte helpers locate newlines and track result transfer progress accurately', () => {
  const part1 = new TextEncoder().encode('hello');
  const part2 = new TextEncoder().encode('\nworld\n');
  const joined = concatBytes(part1, part2);
  assert.equal(indexOfNewline(joined), 5);
  assert.equal(indexOfNewline(joined, 6), 11);
  assert.equal(indexOfNewline(part1), -1);

  assert.deepEqual(computeResultTransferProgress(24, 1000), {
    receivedBytes: 0,
    totalBytes: 1000,
    percent: 0,
  });
  assert.deepEqual(computeResultTransferProgress(524, 1000), {
    receivedBytes: 500,
    totalBytes: 1000,
    percent: 50,
  });
  assert.deepEqual(computeResultTransferProgress(2000, 1000), {
    receivedBytes: 1000,
    totalBytes: 1000,
    percent: 100,
  });
});
