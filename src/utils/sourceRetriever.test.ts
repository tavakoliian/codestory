import assert from 'node:assert/strict';
import test from 'node:test';
import type { CodeFile } from '../types.ts';
import { detectAllFunctions } from './codeAnalyzer.ts';
import {
  buildGroundedContext,
  extractLocalImportCandidates,
  extractQueryTerms,
  rankCandidateFilePaths,
} from './sourceRetriever.ts';

function makeFile(path: string, content: string, language = 'go'): CodeFile {
  const parts = path.split('/');
  return {
    id: path,
    path,
    name: parts[parts.length - 1],
    language,
    content,
  };
}

test('extractQueryTerms expands Persian container entry-point questions into English code keywords', () => {
  const res = extractQueryTerms('نقطه شروع ساخت container کجاست؟');
  assert.equal(res.wantsEntryPoint, true);
  assert.ok(res.exactTerms.includes('container'));
  assert.ok(res.expandedTerms.includes('create'));
  assert.ok(res.expandedTerms.includes('start'));
  assert.ok(res.expandedTerms.includes('up'));
  assert.ok(res.expandedTerms.includes('main'));
});

test('buildGroundedContext ranks Docker Compose entry and create files ahead of unrelated files and tests', () => {
  const files: CodeFile[] = [
    makeFile(
      'pkg/compose/create.go',
      `package compose\n\nfunc createContainer(ctx Context, name string) error {\n  return createDockerContainer(ctx, name)\n}\n`
    ),
    makeFile(
      'cmd/compose/up.go',
      `package compose\n\nfunc runUp(ctx Context) error {\n  return createContainer(ctx, "web")\n}\n`
    ),
    makeFile(
      'pkg/compose/create_test.go',
      `package compose\n\nfunc TestCreateContainer(t *testing.T) {\n  // container create container create container\n}\n`
    ),
    makeFile(
      'internal/colors/palette.go',
      `package colors\n\nfunc formatAnsi(code int) string {\n  return ""\n}\n`
    ),
    makeFile(
      'docs/changelog.md',
      `# Changelog\nUpdated release notes for formatting.\n`,
      'markdown'
    ),
  ];

  const allFunctions = detectAllFunctions(files);
  const bundle = buildGroundedContext('نقطه شروع ساخت container کجاست؟', files, allFunctions, {
    maxFiles: 4,
  });

  const topTwo = bundle.selectedFiles.slice(0, 2).map((f) => f.filePath);
  assert.ok(topTwo.includes('pkg/compose/create.go'), `Expected create.go in top 2, got ${topTwo.join(', ')}`);
  assert.ok(topTwo.includes('cmd/compose/up.go'), `Expected up.go in top 2, got ${topTwo.join(', ')}`);
  assert.equal(bundle.totalFiles, 5);
  assert.ok(bundle.repoMapText.includes('pkg/compose/create.go'));
  assert.ok(bundle.selectedFiles[0].numberedContent.startsWith('1: '));
});

test('buildGroundedContext excerpts huge files while preserving exact 1-based line numbers and respecting budgets', () => {
  const bigLines: string[] = ['package compose', ''];
  for (let i = 3; i <= 400; i++) {
    if (i === 280) {
      bigLines.push('func startContainerLifecycle(name string) error {');
    } else if (i === 281) {
      bigLines.push('  return launchContainer(name)');
    } else if (i === 282) {
      bigLines.push('}');
    } else {
      bigLines.push(`// unrelated helper line number ${i} padding text for size test`);
    }
  }
  const files = [makeFile('pkg/compose/service.go', bigLines.join('\n'))];
  const allFunctions = detectAllFunctions(files);
  const bundle = buildGroundedContext('where does startContainerLifecycle happen', files, allFunctions, {
    maxFileChars: 2400,
    maxTotalChars: 4000,
  });

  assert.equal(bundle.selectedFiles.length, 1);
  assert.equal(bundle.selectedFiles[0].isExcerpt, true);
  assert.ok(bundle.selectedFiles[0].numberedContent.length <= 2600);
  assert.ok(bundle.selectedFiles[0].numberedContent.includes('280: func startContainerLifecycle'));
});

test('rankCandidateFilePaths ranks compiler lexer files above thousands of UI tests in lazy mode', () => {
  const lazyFiles: CodeFile[] = [
    { id: 'compiler/rustc_lexer/src/lib.rs', path: 'compiler/rustc_lexer/src/lib.rs', name: 'lib.rs', language: 'rust', content: '', isLoaded: false, size: 12000 },
    { id: 'compiler/rustc_lexer/src/cursor.rs', path: 'compiler/rustc_lexer/src/cursor.rs', name: 'cursor.rs', language: 'rust', content: '', isLoaded: false, size: 4200 },
    { id: 'compiler/rustc_parse/src/parser/mod.rs', path: 'compiler/rustc_parse/src/parser/mod.rs', name: 'mod.rs', language: 'rust', content: '', isLoaded: false, size: 22000 },
    { id: 'README.md', path: 'README.md', name: 'README.md', language: 'markdown', content: '', isLoaded: false, size: 3000 },
  ];
  for (let i = 0; i < 1200; i++) {
    const p = `tests/ui/case-${i}/test-${i}.rs`;
    lazyFiles.push({ id: p, path: p, name: `test-${i}.rs`, language: 'rust', content: '', isLoaded: false, size: 500 });
  }

  const ranked = rankCandidateFilePaths('where is the rustc lexer cursor implemented?', lazyFiles, [], {
    maxCandidates: 5,
  });

  assert.ok(ranked.length >= 2 && ranked.length <= 5);
  assert.equal(ranked[0], 'compiler/rustc_lexer/src/cursor.rs');
  assert.ok(ranked.includes('compiler/rustc_lexer/src/lib.rs'));
  assert.ok(ranked.every((p) => !p.startsWith('tests/ui/')));
});

test('buildGroundedContext skips unloaded lazy placeholders and caps fileLineCounts at 800 entries', () => {
  const files: CodeFile[] = [
    { id: 'compiler/rustc_lexer/src/lib.rs', path: 'compiler/rustc_lexer/src/lib.rs', name: 'lib.rs', language: 'rust', content: '', isLoaded: false, size: 12000 },
  ];
  for (let i = 0; i < 950; i++) {
    files.push(makeFile(`src/mod_${i}.rs`, `pub fn run_${i}() {}\n`, 'rust'));
  }
  const bundle = buildGroundedContext('lexer tokenize', files, [], { maxFiles: 3 });

  assert.equal(bundle.selectedFiles.length, 3);
  assert.ok(bundle.selectedFiles.every((f) => f.filePath !== 'compiler/rustc_lexer/src/lib.rs'));
  assert.ok(Object.keys(bundle.fileLineCounts).length <= 800);
});

test('extractQueryTerms splits CamelCase identifiers BEFORE lowercasing', () => {
  const res = extractQueryTerms('where is RawStrError or eatDecimalDigits handled?');
  assert.ok(res.exactTerms.includes('rawstrerror'));
  assert.ok(res.exactTerms.includes('raw'));
  assert.ok(res.exactTerms.includes('str'));
  assert.ok(res.exactTerms.includes('error'));
  assert.ok(res.exactTerms.includes('eat'));
  assert.ok(res.exactTerms.includes('decimal'));
  assert.ok(res.exactTerms.includes('digits'));
});

test('rankCandidateFilePaths eliminates mid-word substring false positives like port in export/import/report', () => {
  const files: CodeFile[] = [
    makeFile('src/export.ts', 'export const a = 1;', 'typescript'),
    makeFile('src/import.ts', 'export const b = 2;', 'typescript'),
    makeFile('src/report.ts', 'export const c = 3;', 'typescript'),
    makeFile('src/support.ts', 'export const d = 4;', 'typescript'),
    makeFile('library/portable-simd/src/lib.rs', 'pub fn simd() {}', 'rust'),
    makeFile('src/server/port_config.ts', 'export const port = 3000;', 'typescript'),
  ];
  const ranked = rankCandidateFilePaths('where is the port configured?', files, [], { maxCandidates: 5 });
  assert.equal(ranked[0], 'src/server/port_config.ts');
  assert.equal(ranked.includes('src/export.ts'), false);
  assert.equal(ranked.includes('src/import.ts'), false);
  assert.equal(ranked.includes('src/report.ts'), false);
  assert.equal(ranked.includes('src/support.ts'), false);
  assert.equal(ranked.includes('library/portable-simd/src/lib.rs'), false);
});

test('buildGroundedContext rewards multi-term coverage and IDF rarity over repeating one common word', () => {
  const files: CodeFile[] = [
    makeFile(
      'pkg/utils/parse.go',
      `package utils\nfunc parseA() {}\nfunc parseB() {}\nfunc parseC() {}\nfunc parseD() {}\nfunc parseE() {}\nfunc parseF() {}\n`
    ),
    makeFile(
      'pkg/compose/volume_mount_parser.go',
      `package compose\nfunc parseVolumeMount(spec string) error {\n  return mountVolume(spec)\n}\n`
    ),
    makeFile('pkg/compose/noise1.go', 'package compose\nfunc parse1() {}\n'),
    makeFile('pkg/compose/noise2.go', 'package compose\nfunc parse2() {}\n'),
    makeFile('pkg/compose/noise3.go', 'package compose\nfunc parse3() {}\n'),
    makeFile('pkg/compose/noise4.go', 'package compose\nfunc parse4() {}\n'),
    makeFile('pkg/compose/noise5.go', 'package compose\nfunc parse5() {}\n'),
    makeFile('pkg/compose/noise6.go', 'package compose\nfunc parse6() {}\n'),
    makeFile('pkg/compose/noise7.go', 'package compose\nfunc parse7() {}\n'),
    makeFile('pkg/compose/noise8.go', 'package compose\nfunc parse8() {}\n'),
    makeFile('pkg/compose/noise9.go', 'package compose\nfunc parse9() {}\n'),
    makeFile('pkg/compose/noise10.go', 'package compose\nfunc parse10() {}\n'),
  ];
  const allFns = detectAllFunctions(files);
  const bundle = buildGroundedContext('how does compose parse volume mounts?', files, allFns, { maxFiles: 3 });
  assert.equal(bundle.selectedFiles[0].filePath, 'pkg/compose/volume_mount_parser.go');
});

test('buildGroundedContext picks deep function body at line 580 over 20 top comment mentions', () => {
  const lines: string[] = [];
  for (let i = 1; i <= 620; i++) {
    if (i <= 25) {
      lines.push(`// container note line ${i} mentioning container and create repeatedly`);
    } else if (i === 580) {
      lines.push('func createContainer(ctx Context, cfg Config) error {');
    } else if (i === 581) {
      lines.push('  return launchDockerContainer(ctx, cfg)');
    } else if (i === 582) {
      lines.push('}');
    } else {
      lines.push(`// filler line ${i} unrelated boilerplate padding text`);
    }
  }
  const files = [makeFile('pkg/compose/lifecycle.go', lines.join('\n'))];
  const allFns = detectAllFunctions(files);
  const bundle = buildGroundedContext('where is createContainer defined?', files, allFns, {
    maxFileChars: 2400,
    maxTotalChars: 4000,
  });
  assert.ok(bundle.selectedFiles[0].numberedContent.includes('580: func createContainer'));
});

test('buildCompactRepoMap prioritizes query-relevant paths even among 1500 unrelated files', () => {
  const files: CodeFile[] = [
    makeFile('compiler/rustc_lexer/src/cursor.rs', 'pub struct Cursor {}', 'rust'),
  ];
  for (let i = 0; i < 1500; i++) {
    const code = String(i).padStart(4, '0');
    files.push(makeFile(`a_prefix/mod_${code}.rs`, 'pub fn f() {}', 'rust'));
  }
  const bundle = buildGroundedContext('پارسر و لکسر cursor کجاست؟', files, [], {
    maxFiles: 3,
    maxRepoMapEntries: 50,
  });
  assert.ok(bundle.repoMapText.includes('compiler/rustc_lexer/src/cursor.rs'));
});

test('extractLocalImportCandidates resolves Rust mod, TS import, and Python relative import against lazy index', () => {
  const seedRust: CodeFile = {
    id: 'compiler/rustc_lexer/src/lib.rs',
    path: 'compiler/rustc_lexer/src/lib.rs',
    name: 'lib.rs',
    language: 'rust',
    content: 'pub mod cursor;\nmod unescaped;\n#[cfg(test)]\nmod tests;\n',
    isLoaded: true,
  };
  const seedTs: CodeFile = {
    id: 'src/app.ts',
    path: 'src/app.ts',
    name: 'app.ts',
    language: 'typescript',
    content: "import { helper } from './helper';\nimport x from 'react';\n",
    isLoaded: true,
  };
  const seedPy: CodeFile = {
    id: 'pkg/server.py',
    path: 'pkg/server.py',
    name: 'server.py',
    language: 'python',
    content: 'from .auth import verify_token\n',
    isLoaded: true,
  };
  const workspace: CodeFile[] = [
    seedRust,
    seedTs,
    seedPy,
    { id: 'compiler/rustc_lexer/src/cursor.rs', path: 'compiler/rustc_lexer/src/cursor.rs', name: 'cursor.rs', language: 'rust', content: '', isLoaded: false },
    { id: 'compiler/rustc_lexer/src/tests.rs', path: 'compiler/rustc_lexer/src/tests.rs', name: 'tests.rs', language: 'rust', content: '', isLoaded: false },
    { id: 'src/helper.ts', path: 'src/helper.ts', name: 'helper.ts', language: 'typescript', content: '', isLoaded: false },
    { id: 'pkg/auth.py', path: 'pkg/auth.py', name: 'auth.py', language: 'python', content: '', isLoaded: false },
  ];

  const extras = extractLocalImportCandidates([seedRust, seedTs, seedPy], workspace, 6);
  assert.deepEqual(extras.sort(), [
    'compiler/rustc_lexer/src/cursor.rs',
    'pkg/auth.py',
    'src/helper.ts',
  ]);
});
