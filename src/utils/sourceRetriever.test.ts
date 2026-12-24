import assert from 'node:assert/strict';
import test from 'node:test';
import type { CodeFile } from '../types.ts';
import { detectAllFunctions } from './codeAnalyzer.ts';
import { buildGroundedContext, extractQueryTerms } from './sourceRetriever.ts';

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
