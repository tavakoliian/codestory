import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCallTree, detectAllFunctions, detectFunctionsInFile } from './codeAnalyzer';
import type { CodeFile } from '../types';

test('detects TypeScript functions, arrow functions, and class methods', () => {
  const file: CodeFile = {
    id: 'a.ts',
    path: 'a.ts',
    name: 'a.ts',
    language: 'typescript',
    content: [
      'export function processOrder(items: string[]) {',
      '  const ok = checkItems(items);',
      '  return ok;',
      '}',
      '',
      'export const formatLabel = (name: string) => {',
      '  return name.trim();',
      '};',
      '',
      'class Service {',
      '  private helper(x: number): number {',
      '    return x * 2;',
      '  }',
      '}',
    ].join('\n'),
  };

  const found = detectFunctionsInFile(file);
  assert.deepEqual(
    found.map((f) => ({ name: f.name, startLine: f.startLine })),
    [
      { name: 'processOrder', startLine: 1 },
      { name: 'formatLabel', startLine: 6 },
      { name: 'helper', startLine: 11 },
    ]
  );
  assert.ok(found[0].calledIdentifiers.includes('checkItems'));
});

test('detects Python def functions and indentation boundaries', () => {
  const file: CodeFile = {
    id: 'main.py',
    path: 'main.py',
    name: 'main.py',
    language: 'python',
    content: [
      'def analyze(text):',
      '    cleaned = normalize(text)',
      '    return cleaned',
      '',
      'def normalize(text):',
      '    return text.lower()',
    ].join('\n'),
  };

  const found = detectFunctionsInFile(file);
  assert.equal(found.length, 2);
  assert.equal(found[0].startLine, 1);
  assert.equal(found[0].endLine, 3);
  assert.equal(found[1].startLine, 5);
  assert.equal(found[1].endLine, 6);
});

test('collectCallTree gathers cross-file callees recursively and avoids cycles', () => {
  const files: CodeFile[] = [
    {
      id: 'entry.ts',
      path: 'entry.ts',
      name: 'entry.ts',
      language: 'typescript',
      content: 'export function start() {\n  return stepA();\n}\n',
    },
    {
      id: 'a.ts',
      path: 'a.ts',
      name: 'a.ts',
      language: 'typescript',
      content: 'export function stepA() {\n  return stepB();\n}\n',
    },
    {
      id: 'b.ts',
      path: 'b.ts',
      name: 'b.ts',
      language: 'typescript',
      content: 'export function stepB() {\n  return start();\n}\n',
    },
  ];

  const all = detectAllFunctions(files);
  const entry = all.find((f) => f.name === 'start')!;
  const tree = collectCallTree(entry, all);

  assert.deepEqual(
    tree.map((fn) => ({ name: fn.name, depth: fn.depth })),
    [
      { name: 'start', depth: 0 },
      { name: 'stepA', depth: 1 },
      { name: 'stepB', depth: 2 },
    ]
  );
});

test('detects Go and Rust functions', () => {
  const goFile: CodeFile = {
    id: 'main.go',
    path: 'main.go',
    name: 'main.go',
    language: 'go',
    content: 'func Handle(req string) string {\n  return clean(req)\n}\n',
  };
  const rsFile: CodeFile = {
    id: 'lib.rs',
    path: 'lib.rs',
    name: 'lib.rs',
    language: 'rust',
    content: 'pub fn compute(n: i32) -> i32 {\n  n + 1\n}\n',
  };

  assert.equal(detectFunctionsInFile(goFile)[0]?.name, 'Handle');
  assert.equal(detectFunctionsInFile(rsFile)[0]?.name, 'compute');
});
