import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeLine } from './syntaxHighlighter';

test('syntax highlighter preserves exact line characters across languages', () => {
  const tsLine = '  const total = calculateTax(price * 2); // add tax';
  const tsTokens = tokenizeLine(tsLine, 'typescript');
  assert.equal(tsTokens.map((t) => t.value).join(''), tsLine);
  assert.ok(tsTokens.some((t) => t.type === 'keyword' && t.value === 'const'));
  assert.ok(tsTokens.some((t) => t.type === 'function' && t.value === 'calculateTax'));
  assert.ok(tsTokens.some((t) => t.type === 'comment' && t.value.includes('add tax')));

  const pyLine = 'def greet(name): # say hello';
  const pyTokens = tokenizeLine(pyLine, 'python');
  assert.equal(pyTokens.map((t) => t.value).join(''), pyLine);
  assert.ok(pyTokens.some((t) => t.type === 'keyword' && t.value === 'def'));
  assert.ok(pyTokens.some((t) => t.type === 'function' && t.value === 'greet'));
  assert.ok(pyTokens.some((t) => t.type === 'comment'));
});

test('syntax highlighter identifies JSON keys and values', () => {
  const jsonLine = '  "status": "ok",';
  const tokens = tokenizeLine(jsonLine, 'json');
  assert.equal(tokens.map((t) => t.value).join(''), jsonLine);
  assert.ok(tokens.some((t) => t.type === 'property' && t.value === '"status"'));
  assert.ok(tokens.some((t) => t.type === 'string' && t.value === '"ok"'));
});
