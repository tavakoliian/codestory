import assert from 'node:assert/strict';
import test from 'node:test';
import type { CodeFile } from '../types.ts';
import { detectAllFunctions } from './codeAnalyzer.ts';
import {
  buildGroundedContext,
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
