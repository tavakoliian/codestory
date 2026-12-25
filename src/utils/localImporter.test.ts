import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyLocalCandidates,
  collectDroppedEntries,
  detectLocalProjectName,
  hasNullByte,
  isBinaryExtensionPath,
  isReadableLocalCandidate,
  normalizeLocalPath,
  shouldIgnoreLocalDir,
  shouldIgnoreLocalFile,
  type DropFileSystemEntry,
} from './localImporter.ts';

function fakeFile(name: string, size: number): File {
  return { name, size } as unknown as File;
}

test('normalizeLocalPath handles Windows slashes, leading ./, and rejects traversal', () => {
  assert.equal(normalizeLocalPath('src\\components\\App.tsx'), 'src/components/App.tsx');
  assert.equal(normalizeLocalPath('./pkg//main.rs/'), 'pkg/main.rs');
  assert.equal(normalizeLocalPath('../secret.env'), '');
  assert.equal(normalizeLocalPath('src/../etc/passwd'), '');
});

test('unified local filtering keeps extensionless & modern code files while skipping ignored/binary files', () => {
  // Valid source/config files that the old narrow allowlist silently dropped
  for (const keep of [
    'my-app/Dockerfile',
    'my-app/Makefile',
    'my-app/Cargo.toml',
    'my-app/.env.example',
    'my-app/LICENSE',
    'my-app/src/App.vue',
    'my-app/src/Card.svelte',
    'my-app/infra/main.tf',
    'my-app/api/service.proto',
    'my-app/scripts/deploy.sh',
    'my-app/src/main.zig',
    'my-app/lib/widget.dart',
    'my-app/src/mod.lua',
    'my-app/rebuild/index.ts', // "rebuild" must NOT match ignored dir
  ]) {
    assert.equal(isReadableLocalCandidate(keep), true, `Should keep: ${keep}`);
  }

  // Ignored dirs, lockfiles, minified bundles, OS junk, and binaries
  assert.equal(shouldIgnoreLocalDir('my-app/node_modules'), true);
  assert.equal(shouldIgnoreLocalDir('my-app/.git/objects'), true);
  assert.equal(shouldIgnoreLocalDir('my-app/rebuild'), false);
  assert.equal(shouldIgnoreLocalFile('my-app/package-lock.json'), true);
  assert.equal(shouldIgnoreLocalFile('my-app/Cargo.lock'), true);
  assert.equal(shouldIgnoreLocalFile('my-app/assets/app.min.js'), true);
  assert.equal(isBinaryExtensionPath('my-app/logo.png'), true);
  assert.equal(isBinaryExtensionPath('my-app/font.woff2'), true);
  assert.equal(isReadableLocalCandidate('my-app/.DS_Store'), false);
  assert.equal(isReadableLocalCandidate('my-app/Thumbs.db'), false);
});

test('hasNullByte detects binary payloads and allows UTF-8 text', () => {
  assert.equal(hasNullByte(new TextEncoder().encode('fn main() { println!("سلام"); }')), false);
  assert.equal(hasNullByte(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0d])), true);
});

test('detectLocalProjectName returns shared root only when all files share it', () => {
  assert.equal(detectLocalProjectName(['my-repo/src/a.ts', 'my-repo/README.md']), 'my-repo');
  assert.equal(detectLocalProjectName(['repo-a/a.ts', 'repo-b/b.ts']), 'local-project');
  assert.equal(detectLocalProjectName(['index.ts', 'utils.ts']), 'local-project');
  assert.equal(detectLocalProjectName([]), 'local-project');
});

test('classifyLocalCandidates switches giant local folders to lazy mode with ZERO dropped files', () => {
  const items: Array<{ relativePath: string; file: File }> = [];
  for (let i = 0; i < 3200; i++) {
    items.push({
      relativePath: `big-repo/src/mod_${Math.floor(i / 100)}/file_${i}.ts`,
      file: fakeFile(`file_${i}.ts`, 1024),
    });
  }
  // Add a binary and an oversized file to verify accounting
  items.push({ relativePath: 'big-repo/assets/logo.png', file: fakeFile('logo.png', 2048) });
  items.push({ relativePath: 'big-repo/data/huge.json', file: fakeFile('huge.json', 900 * 1024) });
  items.push({ relativePath: 'big-repo/node_modules/pkg/index.js', file: fakeFile('index.js', 500) });

  const res = classifyLocalCandidates(items);
  assert.equal(res.mode, 'lazy');
  assert.equal(res.entries.length, 3200); // ALL 3,200 valid files kept (old cap silently dropped 700!)
  assert.equal(res.truncated, false);
  assert.equal(res.skippedBinary, 1);
  assert.equal(res.skippedLarge, 1);
  assert.equal(res.skippedIgnored, 1);
});

test('collectDroppedEntries loops readEntries past Chromium 100-item cap and prunes node_modules', async () => {
  let nodeModulesRead = false;

  // Build 250 files inside src/ returned in 3 batches (100, 100, 50, [])
  const srcChildren: DropFileSystemEntry[] = [];
  for (let i = 0; i < 250; i++) {
    const name = `f_${i}.ts`;
    srcChildren.push({
      isFile: true,
      isDirectory: false,
      name,
      file: (cb) => cb(fakeFile(name, 10)),
    });
  }

  let srcOffset = 0;
  const srcDir: DropFileSystemEntry = {
    isFile: false,
    isDirectory: true,
    name: 'src',
    createReader: () => ({
      readEntries: (cb) => {
        if (srcOffset >= srcChildren.length) {
          cb([]);
          return;
        }
        const batch = srcChildren.slice(srcOffset, srcOffset + 100);
        srcOffset += batch.length;
        cb(batch);
      },
    }),
  };

  const nodeModulesDir: DropFileSystemEntry = {
    isFile: false,
    isDirectory: true,
    name: 'node_modules',
    createReader: () => {
      nodeModulesRead = true;
      return { readEntries: (cb) => cb([]) };
    },
  };

  let rootDone = false;
  const rootDir: DropFileSystemEntry = {
    isFile: false,
    isDirectory: true,
    name: 'project',
    createReader: () => ({
      readEntries: (cb) => {
        if (rootDone) {
          cb([]);
          return;
        }
        rootDone = true;
        cb([srcDir, nodeModulesDir]);
      },
    }),
  };

  const result = await collectDroppedEntries([rootDir]);
  assert.equal(nodeModulesRead, false, 'node_modules must be pruned BEFORE descending');
  assert.equal(result.files.length, 250, 'All 250 files across 3 readEntries() batches must be collected');
  assert.equal(result.directories.includes('project/src'), true);
  assert.equal(result.directories.includes('project/node_modules'), false);
});
