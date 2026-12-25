import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_IMPORT_LIMITS,
  buildLazyIndexFromTreeNodes,
  collectFullTreeViaApi,
  detectLanguageServer,
  extractRepositoryFromTarEntries,
  fetchGitHubFilesBatch,
  isLikelyBinary,
  parseGitHubUrl,
  parseTarEntries,
  resolveBranchAndSubPath,
  resolveSubtreeSha,
  sanitizeRepoPath,
  shouldIgnoreDir,
  shouldIgnoreFile,
  type TreeApiResponse,
} from './githubImporter.ts';

function buildTarHeader(name: string, size: number, typeFlag: string): Buffer {
  const header = Buffer.alloc(512, 0);
  Buffer.from(name, 'utf8').subarray(0, 100).copy(header, 0);
  Buffer.from('0000755\0', 'ascii').copy(header, 100);
  Buffer.from('0000000\0', 'ascii').copy(header, 108);
  Buffer.from('0000000\0', 'ascii').copy(header, 116);
  Buffer.from(size.toString(8).padStart(11, '0') + '\0', 'ascii').copy(header, 124);
  Buffer.from('00000000000\0', 'ascii').copy(header, 136);
  header.fill(0x20, 148, 156); // checksum placeholder spaces
  header[156] = typeFlag.charCodeAt(0);
  Buffer.from('ustar\0', 'ascii').copy(header, 257);
  Buffer.from('00', 'ascii').copy(header, 263);

  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i];
  Buffer.from(sum.toString(8).padStart(6, '0') + '\0 ', 'ascii').copy(header, 148);
  return header;
}

function padBlock(data: Buffer): Buffer {
  const rem = data.length % 512;
  if (rem === 0) return data;
  return Buffer.concat([data, Buffer.alloc(512 - rem, 0)]);
}

function buildPaxRecord(key: string, value: string): Buffer {
  const tail = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(tail, 'utf8') + 2;
  while (Buffer.byteLength(`${len}${tail}`, 'utf8') !== len) {
    len = Buffer.byteLength(`${len}${tail}`, 'utf8');
  }
  return Buffer.from(`${len}${tail}`, 'utf8');
}

function createTarArchive(
  items: Array<{
    path: string;
    type: 'file' | 'dir' | 'symlink';
    content?: string | Buffer;
    usePax?: boolean;
    useGnuLongName?: boolean;
  }>
): Buffer {
  const chunks: Buffer[] = [];

  for (const item of items) {
    const contentBuf =
      item.type === 'file'
        ? Buffer.isBuffer(item.content)
          ? item.content
          : Buffer.from(item.content ?? '', 'utf8')
        : Buffer.alloc(0);

    if (item.usePax) {
      const paxData = buildPaxRecord('path', item.path);
      chunks.push(buildTarHeader('PaxHeaders/entry', paxData.length, 'x'));
      chunks.push(padBlock(paxData));
    } else if (item.useGnuLongName) {
      const longData = Buffer.from(item.path + '\0', 'utf8');
      chunks.push(buildTarHeader('././@LongLink', longData.length, 'L'));
      chunks.push(padBlock(longData));
    }

    const typeFlag = item.type === 'dir' ? '5' : item.type === 'symlink' ? '2' : '0';
    chunks.push(buildTarHeader(item.path.slice(0, 99), contentBuf.length, typeFlag));
    if (contentBuf.length > 0) {
      chunks.push(padBlock(contentBuf));
    }
  }

  // Two zero blocks mark end-of-archive
  chunks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(chunks);
}

test('parseGitHubUrl handles repos, tree subpaths, and blocks invalid hosts/traversal', () => {
  assert.deepEqual(parseGitHubUrl('https://github.com/acme/project'), {
    owner: 'acme',
    repo: 'project',
    treeSegments: [],
  });

  assert.deepEqual(parseGitHubUrl('https://www.github.com/acme/project.git?tab=readme'), {
    owner: 'acme',
    repo: 'project',
    treeSegments: [],
  });

  assert.deepEqual(parseGitHubUrl('https://github.com/acme/monorepo/tree/main/packages/core'), {
    owner: 'acme',
    repo: 'monorepo',
    treeSegments: ['main', 'packages', 'core'],
  });

  assert.equal(parseGitHubUrl('https://evil.example.com/acme/project'), null);
  assert.equal(parseGitHubUrl('http://127.0.0.1:8080/acme/project'), null);
  assert.equal(parseGitHubUrl('https://github.com/acme/project/tree/main/../secret'), null);
  assert.equal(parseGitHubUrl('javascript:alert(1)'), null);
});

test('sanitizeRepoPath normalizes valid POSIX paths and blocks traversal', () => {
  assert.equal(sanitizeRepoPath('./src/features//auth/index.ts'), 'src/features/auth/index.ts');
  assert.equal(sanitizeRepoPath('docs/empty/'), 'docs/empty');
  assert.equal(sanitizeRepoPath('../escape.ts'), null);
  assert.equal(sanitizeRepoPath('src/../../escape.ts'), null);
  assert.equal(sanitizeRepoPath('/etc/passwd'), null);
  assert.equal(sanitizeRepoPath('C:\\Windows\\System32'), null);
  assert.equal(sanitizeRepoPath('bad\\path.ts'), null);
});

test('ignore filters match exact path segments instead of substrings', () => {
  assert.equal(shouldIgnoreDir('node_modules'), true);
  assert.equal(shouldIgnoreDir('packages/app/node_modules/react'), true);
  assert.equal(shouldIgnoreDir('.git/hooks'), true);
  assert.equal(shouldIgnoreDir('src/__pycache__'), true);

  // Legitimate directories with similar substrings MUST NOT be dropped
  assert.equal(shouldIgnoreDir('rebuild'), false);
  assert.equal(shouldIgnoreDir('src/my-build/helpers'), false);
  assert.equal(shouldIgnoreDir('src/prebuilt'), false);
  assert.equal(shouldIgnoreDir('dist'), false);
  assert.equal(shouldIgnoreDir('vendor/internal'), false);
  assert.equal(shouldIgnoreDir('.github/workflows'), false);

  assert.equal(shouldIgnoreFile('node_modules/lib/index.js'), true);
  assert.equal(shouldIgnoreFile('src/rebuild/index.ts'), false);
  assert.equal(shouldIgnoreFile('src/my-build/app.ts'), false);
  assert.equal(shouldIgnoreFile('package-lock.json'), true);
  assert.equal(shouldIgnoreFile('dist/bundle.min.js'), true);
});

test('binary detection skips real binaries and keeps text/extensionless code files', () => {
  assert.equal(isLikelyBinary('assets/logo.png', Buffer.from('not really png')), true);
  assert.equal(isLikelyBinary('data/blob.custom', Buffer.from([0x41, 0x00, 0x42])), true);
  assert.equal(isLikelyBinary('assets/icon.svg', Buffer.from('<svg></svg>')), false);
  assert.equal(isLikelyBinary('Dockerfile', Buffer.from('FROM node:22\n')), false);
  assert.equal(detectLanguageServer('Dockerfile'), 'dockerfile');
  assert.equal(detectLanguageServer('Makefile'), 'makefile');
});

test('tar parser captures deep nested directories, empty dirs, PAX long paths, GNU LongLink, and >35 files', () => {
  const deepPaxPath =
    'owner-repo-abc123/packages/very-long-workspace-name/src/modules/authentication/strategies/oauth2/providers/google-provider-handler.ts';
  const gnuLongPath =
    'owner-repo-abc123/services/billing-engine/internal/processors/subscription/renewals/schedulers/daily-renewal-worker-task.go';

  const items: Array<{
    path: string;
    type: 'file' | 'dir' | 'symlink';
    content?: string | Buffer;
    usePax?: boolean;
    useGnuLongName?: boolean;
  }> = [
    { path: 'owner-repo-abc123', type: 'dir' },
    { path: 'owner-repo-abc123/src/a/b/c/d/e/f/nested.ts', type: 'file', content: 'export const deep = 1;' },
    { path: 'owner-repo-abc123/docs/archive/empty-dir/', type: 'dir' },
    { path: deepPaxPath, type: 'file', content: 'export function oauth() {}', usePax: true },
    { path: gnuLongPath, type: 'file', content: 'package main\nfunc run() {}', useGnuLongName: true },
    { path: 'owner-repo-abc123/Dockerfile', type: 'file', content: 'FROM node:22' },
    { path: 'owner-repo-abc123/node_modules/pkg/index.js', type: 'file', content: 'ignored' },
    { path: 'owner-repo-abc123/assets/pic.png', type: 'file', content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]) },
    { path: 'owner-repo-abc123/link-to-secret', type: 'symlink' },
    { path: 'owner-repo-abc123/../escape.ts', type: 'file', content: 'evil' },
  ];

  // Add 60 files across nested directories to prove no 35-file cap exists
  for (let i = 0; i < 60; i++) {
    const group = Math.floor(i / 5);
    items.push({
      path: `owner-repo-abc123/modules/group-${group}/sub/file-${i}.ts`,
      type: 'file',
      content: `export const n${i} = ${i};`,
    });
  }

  const tar = createTarArchive(items);
  const parsedEntries = parseTarEntries(tar);
  const extracted = extractRepositoryFromTarEntries(parsedEntries, { stripRootWrapper: true });

  const filePaths = new Set(extracted.files.map((f) => f.path));
  const dirPaths = new Set(extracted.directories);

  assert.equal(extracted.stats.totalFiles, 64); // 60 + nested.ts + deepPax + gnuLong + Dockerfile
  assert.equal(filePaths.has('src/a/b/c/d/e/f/nested.ts'), true);
  assert.equal(
    filePaths.has(
      'packages/very-long-workspace-name/src/modules/authentication/strategies/oauth2/providers/google-provider-handler.ts'
    ),
    true
  );
  assert.equal(
    filePaths.has(
      'services/billing-engine/internal/processors/subscription/renewals/schedulers/daily-renewal-worker-task.go'
    ),
    true
  );
  assert.equal(filePaths.has('Dockerfile'), true);
  assert.equal(filePaths.has('node_modules/pkg/index.js'), false);
  assert.equal(filePaths.has('assets/pic.png'), false);
  assert.equal(filePaths.has('link-to-secret'), false);
  assert.equal(filePaths.has('../escape.ts'), false);

  // Empty nested directory and deep ancestors must all be present
  assert.equal(dirPaths.has('docs/archive/empty-dir'), true);
  assert.equal(dirPaths.has('src/a/b/c/d/e/f'), true);
  assert.equal(dirPaths.has('modules/group-11/sub'), true);
  assert.equal(dirPaths.has('node_modules'), false);
  assert.equal(extracted.stats.skippedBinary, 1);
  assert.equal(extracted.stats.skippedIgnored, 1);
});

test('extractRepositoryFromTarEntries supports subPath scoping', () => {
  const tar = createTarArchive([
    { path: 'o-r-sha/packages/core/src/deep/helper.ts', type: 'file', content: 'export const ok = true;' },
    { path: 'o-r-sha/packages/core/empty/', type: 'dir' },
    { path: 'o-r-sha/packages/web/index.ts', type: 'file', content: 'outside' },
  ]);

  const extracted = extractRepositoryFromTarEntries(parseTarEntries(tar), {
    subPath: 'packages/core',
    stripRootWrapper: true,
  });

  assert.deepEqual(
    extracted.files.map((f) => f.path),
    ['src/deep/helper.ts']
  );
  assert.deepEqual(extracted.directories, ['empty', 'src', 'src/deep']);
});

test('collectFullTreeViaApi falls back to iterative BFS when recursive tree is truncated', async () => {
  const treeMap: Record<string, TreeApiResponse> = {
    main: {
      truncated: false,
      tree: [
        { path: 'src', type: 'tree', sha: 'sha-src' },
        { path: 'node_modules', type: 'tree', sha: 'sha-nm' },
        { path: 'README.md', type: 'blob', size: 100 },
      ],
    },
    'sha-src': {
      truncated: false,
      tree: [
        { path: 'features', type: 'tree', sha: 'sha-features' },
        { path: 'index.ts', type: 'blob', size: 50 },
      ],
    },
    'sha-features': {
      truncated: false,
      tree: [{ path: 'auth', type: 'tree', sha: 'sha-auth' }],
    },
    'sha-auth': {
      truncated: false,
      tree: [{ path: 'login.ts', type: 'blob', size: 200 }],
    },
    'sha-nm': {
      truncated: false,
      tree: [{ path: 'huge.js', type: 'blob', size: 999 }],
    },
  };

  const calls: string[] = [];
  const { nodes, truncated } = await collectFullTreeViaApi(
    async (shaOrRef, recursive) => {
      calls.push(`${shaOrRef}:${recursive ? 'rec' : 'flat'}`);
      if (recursive) {
        // Simulate GitHub returning truncated: true
        return { truncated: true, tree: [{ path: 'README.md', type: 'blob', size: 100 }] };
      }
      return treeMap[shaOrRef] || { tree: [] };
    },
    'main',
    ''
  );

  assert.equal(truncated, false);
  const paths = new Set(nodes.map((n) => n.path));
  assert.equal(paths.has('src'), true);
  assert.equal(paths.has('src/features'), true);
  assert.equal(paths.has('src/features/auth'), true);
  assert.equal(paths.has('src/features/auth/login.ts'), true);
  assert.equal(paths.has('node_modules/huge.js'), false);
  assert.equal(calls.includes('sha-nm:flat'), false);
});

test('resolveSubtreeSha walks only subpath segments and returns null if missing', async () => {
  const treeMap: Record<string, TreeApiResponse> = {
    main: {
      truncated: false,
      tree: [{ path: 'compiler', type: 'tree', sha: 'sha-compiler' }],
    },
    'sha-compiler': {
      truncated: false,
      tree: [
        { path: 'rustc_lexer', type: 'tree', sha: 'sha-lexer' },
        { path: 'README.md', type: 'blob', size: 120 },
      ],
    },
  };

  const calls: string[] = [];
  const fetcher = async (shaOrRef: string, recursive: boolean): Promise<TreeApiResponse> => {
    calls.push(`${shaOrRef}:${recursive ? 'rec' : 'flat'}`);
    return treeMap[shaOrRef] || { tree: [] };
  };

  const found = await resolveSubtreeSha(fetcher, 'main', 'compiler/rustc_lexer');
  assert.equal(found, 'sha-lexer');
  assert.deepEqual(calls, ['main:flat', 'sha-compiler:flat']);

  const missing = await resolveSubtreeSha(fetcher, 'main', 'compiler/does_not_exist');
  assert.equal(missing, null);
});

test('buildLazyIndexFromTreeNodes filters binaries/locks/large files, preserves parent dirs, and enforces caps', () => {
  const nodes = [
    { path: 'compiler/rustc_lexer/src/lib.rs', type: 'blob' as const, size: 1400 },
    { path: 'compiler/rustc_lexer/src/cursor.rs', type: 'blob' as const, size: 900 },
    { path: 'compiler/rustc_lexer/Cargo.toml', type: 'blob' as const, size: 300 },
    { path: 'compiler/rustc_lexer/assets/diagram.png', type: 'blob' as const, size: 5000 },
    { path: 'compiler/rustc_lexer/huge.rs', type: 'blob' as const, size: 2 * 1024 * 1024 },
    { path: 'compiler/rustc_lexer/node_modules/x/index.js', type: 'blob' as const, size: 100 },
    { path: 'library/core/src/lib.rs', type: 'blob' as const, size: 1200 },
    { path: 'compiler/rustc_lexer/empty', type: 'tree' as const, sha: 'sha-empty' },
  ];

  const scoped = buildLazyIndexFromTreeNodes(nodes, 'compiler/rustc_lexer', false, {
    maxLazyFiles: 2,
    maxFileBytes: 500 * 1024,
  });

  assert.equal(scoped.stats.mode, 'lazy');
  assert.equal(scoped.stats.truncated, true);
  assert.equal(scoped.lazyFiles.length, 2);
  assert.equal(scoped.stats.skippedBinary, 1);
  assert.equal(scoped.stats.skippedLarge, 1);
  assert.equal(scoped.stats.skippedIgnored, 1);
  assert.ok(scoped.directories.includes('src'));
  assert.ok(scoped.directories.includes('empty'));
  assert.equal(scoped.lazyFiles.some(([p]) => p.includes('library/core')), false);
});

test('fetchGitHubFilesBatch rejects invalid owner, repo, ref, subPath, and empty paths', async () => {
  await assert.rejects(() =>
    fetchGitHubFilesBatch({ owner: '../bad', repo: 'rust', ref: 'main', paths: ['src/lib.rs'] })
  );
  await assert.rejects(() =>
    fetchGitHubFilesBatch({ owner: 'rust-lang', repo: 'rust', ref: 'main/../evil', paths: ['src/lib.rs'] })
  );
  await assert.rejects(() =>
    fetchGitHubFilesBatch({ owner: 'rust-lang', repo: 'rust', ref: 'main', subPath: '../../etc', paths: ['passwd'] })
  );
  await assert.rejects(() =>
    fetchGitHubFilesBatch({ owner: 'rust-lang', repo: 'rust', ref: 'main', paths: ['../escape.rs'] })
  );
});

test('resolveBranchAndSubPath skips /branches API when URL matches defaultBranch or skipBranchesLookup is set', async () => {
  let called = 0;
  const mockFetcher = async () => {
    called += 1;
    return new Response(JSON.stringify([{ name: 'release/1.80' }, { name: 'main' }]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  // Matches defaultBranch -> 0 REST API calls!
  const fast = await resolveBranchAndSubPath(
    'rust-lang',
    'rust',
    ['master', 'compiler', 'rustc_lexer'],
    'master',
    {},
    { fetcher: mockFetcher }
  );
  assert.deepEqual(fast, { ref: 'master', subPath: 'compiler/rustc_lexer' });
  assert.equal(called, 0);

  // Rate-limited skip -> 0 REST API calls!
  const skipped = await resolveBranchAndSubPath(
    'rust-lang',
    'rust',
    ['feature', 'compiler'],
    'master',
    {},
    { skipBranchesLookup: true, fetcher: mockFetcher }
  );
  assert.deepEqual(skipped, { ref: 'feature', subPath: 'compiler' });
  assert.equal(called, 0);

  // Non-default slash branch -> resolves via /branches in 1 call
  const slash = await resolveBranchAndSubPath(
    'acme',
    'repo',
    ['release', '1.80', 'src', 'core'],
    'main',
    {},
    { fetcher: mockFetcher }
  );
  assert.deepEqual(slash, { ref: 'release/1.80', subPath: 'src/core' });
  assert.equal(called, 1);
});

test('lazy index cap supports 100k files so rust-lang/rust-scale repos do not truncate at 60k', () => {
  assert.ok(DEFAULT_IMPORT_LIMITS.maxLazyFiles >= 100000);
  const nodes = Array.from({ length: 65000 }, (_, i) => ({
    path: `src/dir_${Math.floor(i / 500)}/file_${i}.rs`,
    type: 'blob',
    size: 512,
  }));
  const res = buildLazyIndexFromTreeNodes(nodes, '', false);
  assert.equal(res.lazyFiles.length, 65000);
  assert.equal(res.stats.truncated, false);
});

test('parseTarEntries extracts V7 contiguous files (typeFlag 7)', () => {
  const payload = Buffer.from('pub fn hello() {}\n', 'utf8');
  const header = buildTarHeader('repo-main/src/lib.rs', payload.length, '7');
  const archive = Buffer.concat([header, padBlock(payload), Buffer.alloc(1024, 0)]);
  const entries = parseTarEntries(archive);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].type, 'file');
  assert.equal(entries[0].content.toString('utf8'), 'pub fn hello() {}\n');
});

test('detectLanguageServer recognizes modern config and systems extensions', () => {
  assert.equal(detectLanguageServer('src/main.zig'), 'rust');
  assert.equal(detectLanguageServer('infra/main.tf'), 'toml');
  assert.equal(detectLanguageServer('api/user.proto'), 'toml');
  assert.equal(detectLanguageServer('scripts/run.ps1'), 'shell');
  assert.equal(detectLanguageServer('scripts/run.fish'), 'shell');
  assert.equal(detectLanguageServer('Dockerfile.prod'), 'dockerfile');
  assert.equal(detectLanguageServer('.env.example'), 'plaintext');
});

test('collectFullTreeViaApi preserves all initial ?recursive=1 nodes when truncated and BFS stops early', async () => {
  const initialNodes = Array.from({ length: 12000 }, (_, i) => ({
    path: `src/pkg_${Math.floor(i / 500)}/file_${i}.rs`,
    type: 'blob',
    size: 256,
  }));

  let calls = 0;
  const fetcher = async (_sha: string, recursive: boolean): Promise<TreeApiResponse> => {
    calls += 1;
    if (recursive) {
      return { tree: initialNodes, truncated: true };
    }
    throw new Error('rate limit during BFS');
  };

  const res = await collectFullTreeViaApi(fetcher, 'main', '', 12);
  assert.equal(res.truncated, true);
  assert.equal(res.nodes.length, 12000);
  assert.equal(calls, 1, 'Should not waste unauthenticated quota re-walking a 12k-node tree');
});
