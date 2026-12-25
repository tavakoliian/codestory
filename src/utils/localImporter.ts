import { detectLanguage } from './languages';

export const LOCAL_IMPORT_LIMITS = {
  maxEagerFiles: 2500,
  maxEagerTotalBytes: 20 * 1024 * 1024, // 20 MB eager RAM load limit
  maxLazyFiles: 100000,
  maxLazyDirectories: 40000,
  maxFileBytes: 500 * 1024, // 500 KB per text file
  readConcurrency: 24,
};

// Exact path-segment matches only (never substring matches like "rebuild/" or "my-venv/")
export const LOCAL_IGNORED_DIR_SEGMENTS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
]);

export const LOCAL_IGNORED_FILENAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'cargo.lock',
  'poetry.lock',
  'composer.lock',
  'gemfile.lock',
]);

export const LOCAL_BINARY_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'bmp',
  'tiff',
  'tif',
  'avif',
  'heic',
  'pdf',
  'zip',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  '7z',
  'rar',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'mp3',
  'mp4',
  'mov',
  'avi',
  'mkv',
  'wav',
  'ogg',
  'flac',
  'webm',
  'exe',
  'dll',
  'so',
  'dylib',
  'bin',
  'dat',
  'class',
  'jar',
  'war',
  'ear',
  'pyc',
  'pyo',
  'pyd',
  'o',
  'obj',
  'a',
  'lib',
  'wasm',
  'sqlite',
  'sqlite3',
  'db',
  'psd',
  'ai',
  'sketch',
  'fig',
  'dmg',
  'iso',
  'apk',
  'ipa',
  'lockb',
]);

const KNOWN_TEXT_BASENAMES = new Set([
  'dockerfile',
  'makefile',
  'justfile',
  'gemfile',
  'rakefile',
  'procfile',
  'readme',
  'license',
  'licence',
  'changelog',
  'contributing',
  'authors',
  'codeowners',
  'cmakelists.txt',
  'meson.build',
  'vagrantfile',
  'brewfile',
  'podfile',
  'caddyfile',
  '.gitignore',
  '.gitattributes',
  '.dockerignore',
  '.editorconfig',
  '.prettierrc',
  '.eslintrc',
  '.babelrc',
  '.npmrc',
  '.nvmrc',
  '.python-version',
  '.tool-versions',
]);

export function normalizeLocalPath(rawPath: string): string {
  const unified = rawPath.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+|\/+$/g, '');
  if (!unified) return '';
  const parts = unified.split('/');
  const clean: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') return '';
    clean.push(part);
  }
  return clean.join('/');
}

export function shouldIgnoreLocalDir(dirPath: string): boolean {
  const segments = normalizeLocalPath(dirPath).split('/').filter(Boolean);
  return segments.some((seg) => LOCAL_IGNORED_DIR_SEGMENTS.has(seg.toLowerCase()));
}

export function shouldIgnoreLocalFile(filePath: string): boolean {
  const normalized = normalizeLocalPath(filePath);
  if (!normalized) return true;
  const segments = normalized.split('/');
  for (let i = 0; i < segments.length - 1; i++) {
    if (LOCAL_IGNORED_DIR_SEGMENTS.has(segments[i].toLowerCase())) {
      return true;
    }
  }
  const baseName = segments[segments.length - 1].toLowerCase();
  if (LOCAL_IGNORED_FILENAMES.has(baseName)) return true;
  if (
    baseName.endsWith('.min.js') ||
    baseName.endsWith('.min.css') ||
    baseName.endsWith('.map') ||
    baseName.endsWith('.d.ts.map')
  ) {
    return true;
  }
  return false;
}

export function isBinaryExtensionPath(filePath: string): boolean {
  const baseName = (normalizeLocalPath(filePath).split('/').pop() || '').toLowerCase();
  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx <= 0) return false;
  const ext = baseName.slice(dotIdx + 1);
  return LOCAL_BINARY_EXTENSIONS.has(ext);
}

/**
 * Matches GitHub import philosophy: accepts all non-binary source/config/doc files
 * (including extensionless files like Dockerfile, Makefile, LICENSE, .env.example,
 * and modern languages like .vue, .svelte, .toml, .sh, .proto, .tf, .zig, .dart, .lua).
 */
export function isReadableLocalCandidate(filePath: string): boolean {
  const normalized = normalizeLocalPath(filePath);
  if (!normalized) return false;
  if (shouldIgnoreLocalFile(normalized)) return false;
  if (isBinaryExtensionPath(normalized)) return false;

  const baseName = (normalized.split('/').pop() || '').toLowerCase();
  if (KNOWN_TEXT_BASENAMES.has(baseName)) return true;
  if (baseName.startsWith('dockerfile.') || baseName.startsWith('.env')) return true;

  // Reject truly unknown hidden OS junk like .ds_store / thumbs.db
  if (baseName === '.ds_store' || baseName === 'thumbs.db' || baseName === 'desktop.ini') {
    return false;
  }

  return true;
}

/**
 * Fast binary check for browser-side File reads: inspects up to the first 8 KB for null bytes.
 */
export function hasNullByte(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 8192);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

export async function readLocalFileAsTextSafe(
  file: File
): Promise<{ ok: true; content: string } | { ok: false; reason: 'binary' }> {
  // Inspect first 8 KB for null bytes before decoding full text so misnamed binaries never corrupt the editor
  const headSlice = file.slice(0, 8192);
  const headBuf = new Uint8Array(await headSlice.arrayBuffer());
  if (hasNullByte(headBuf)) {
    return { ok: false, reason: 'binary' };
  }
  const content = await file.text();
  return { ok: true, content };
}

export interface LocalFileEntry {
  path: string;
  name: string;
  language: string;
  size: number;
  file: File;
}

export interface LocalClassificationResult {
  mode: 'full' | 'lazy';
  entries: LocalFileEntry[];
  directories: string[];
  skippedIgnored: number;
  skippedBinary: number;
  skippedLarge: number;
  truncated: boolean;
  totalEstimatedBytes: number;
}

export function classifyLocalCandidates(
  rawItems: Array<{ relativePath: string; file: File }>,
  extraDirectories: string[] = [],
  limits: Partial<typeof LOCAL_IMPORT_LIMITS> = {}
): LocalClassificationResult {
  const cfg = { ...LOCAL_IMPORT_LIMITS, ...limits };
  const dirSet = new Set<string>();
  const seenPaths = new Set<string>();
  const entries: LocalFileEntry[] = [];

  let skippedIgnored = 0;
  let skippedBinary = 0;
  let skippedLarge = 0;
  let truncated = false;
  let totalEstimatedBytes = 0;

  const addParentDirs = (filePath: string) => {
    const parts = filePath.split('/');
    let built = '';
    for (let i = 0; i < parts.length - 1; i++) {
      built = built ? `${built}/${parts[i]}` : parts[i];
      if (dirSet.has(built)) continue;
      if (dirSet.size < cfg.maxLazyDirectories) {
        dirSet.add(built);
      } else {
        truncated = true;
        break;
      }
    }
  };

  for (const rawDir of extraDirectories) {
    const cleanDir = normalizeLocalPath(rawDir);
    if (!cleanDir) continue;
    if (shouldIgnoreLocalDir(cleanDir)) {
      skippedIgnored += 1;
      continue;
    }
    if (dirSet.size < cfg.maxLazyDirectories) {
      dirSet.add(cleanDir);
      addParentDirs(`${cleanDir}/__placeholder__`);
    } else {
      truncated = true;
    }
  }

  for (const item of rawItems) {
    const cleanPath = normalizeLocalPath(item.relativePath);
    if (!cleanPath) continue;

    if (shouldIgnoreLocalFile(cleanPath)) {
      skippedIgnored += 1;
      continue;
    }

    if (isBinaryExtensionPath(cleanPath)) {
      skippedBinary += 1;
      addParentDirs(cleanPath);
      continue;
    }

    if (!isReadableLocalCandidate(cleanPath)) {
      skippedIgnored += 1;
      continue;
    }

    if (item.file.size > cfg.maxFileBytes) {
      skippedLarge += 1;
      addParentDirs(cleanPath);
      continue;
    }

    if (seenPaths.has(cleanPath)) continue;
    if (entries.length >= cfg.maxLazyFiles) {
      truncated = true;
      addParentDirs(cleanPath);
      continue;
    }

    seenPaths.add(cleanPath);
    addParentDirs(cleanPath);
    totalEstimatedBytes += item.file.size;

    const slash = cleanPath.lastIndexOf('/');
    entries.push({
      path: cleanPath,
      name: slash === -1 ? cleanPath : cleanPath.slice(slash + 1),
      language: detectLanguage(cleanPath),
      size: item.file.size,
      file: item.file,
    });
  }

  entries.sort((a, b) => a.path.localeCompare(b.path));
  const directories = Array.from(dirSet).sort((a, b) => a.localeCompare(b));

  const mode: 'full' | 'lazy' =
    entries.length > cfg.maxEagerFiles || totalEstimatedBytes > cfg.maxEagerTotalBytes
      ? 'lazy'
      : 'full';

  return {
    mode,
    entries,
    directories,
    skippedIgnored,
    skippedBinary,
    skippedLarge,
    truncated,
    totalEstimatedBytes,
  };
}

/**
 * Returns the shared root folder name if EVERY imported path lives under that same top-level folder,
 * otherwise returns "local-project" so multi-folder/multi-file selections aren't misnamed.
 */
export function detectLocalProjectName(paths: string[]): string {
  if (paths.length === 0) return 'local-project';
  let sharedRoot: string | null = null;
  for (const p of paths) {
    const clean = normalizeLocalPath(p);
    const slash = clean.indexOf('/');
    if (slash === -1) return 'local-project';
    const root = clean.slice(0, slash);
    if (sharedRoot === null) {
      sharedRoot = root;
    } else if (sharedRoot !== root) {
      return 'local-project';
    }
  }
  return sharedRoot || 'local-project';
}

// Minimal structural typing for Chromium/Firefox/Safari drag-and-drop FileSystemEntry APIs
export interface DropFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: DropFileSystemEntry[]) => void,
      error?: (err: unknown) => void
    ) => void;
  };
}

function readAllDirectoryEntries(reader: {
  readEntries: (
    success: (entries: DropFileSystemEntry[]) => void,
    error?: (err: unknown) => void
  ) => void;
}): Promise<DropFileSystemEntry[]> {
  return new Promise((resolve) => {
    const collected: DropFileSystemEntry[] = [];
    const readBatch = () => {
      try {
        reader.readEntries(
          (batch) => {
            if (!batch || batch.length === 0) {
              resolve(collected);
              return;
            }
            for (const entry of batch) {
              collected.push(entry);
            }
            // Chromium caps readEntries() at 100 entries per call — MUST loop until empty!
            readBatch();
          },
          () => resolve(collected)
        );
      } catch {
        resolve(collected);
      }
    };
    readBatch();
  });
}

function entryToFile(entry: DropFileSystemEntry): Promise<File | null> {
  return new Promise((resolve) => {
    if (!entry.file) {
      resolve(null);
      return;
    }
    try {
      entry.file(
        (file) => resolve(file),
        () => resolve(null)
      );
    } catch {
      resolve(null);
    }
  });
}

/**
 * Recursively traverses dropped FileSystemEntry items (folders + files):
 * - Loops readEntries() until exhausted (fixes Chromium's 100-entry silent truncation bug!)
 * - Prunes ignored directories (node_modules, .git, __pycache__, .venv, venv) BEFORE descending
 *   so dropping a huge local repo never stalls the browser tab.
 */
export async function collectDroppedEntries(
  rootEntries: DropFileSystemEntry[]
): Promise<{
  files: Array<{ relativePath: string; file: File }>;
  directories: string[];
}> {
  const files: Array<{ relativePath: string; file: File }> = [];
  const directories: string[] = [];

  const stack: Array<{ entry: DropFileSystemEntry; prefix: string }> = [];
  for (let i = rootEntries.length - 1; i >= 0; i--) {
    stack.push({ entry: rootEntries[i], prefix: '' });
  }

  while (stack.length > 0) {
    const { entry, prefix } = stack.pop()!;
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;

    if (entry.isDirectory) {
      if (LOCAL_IGNORED_DIR_SEGMENTS.has(entry.name.toLowerCase())) {
        continue;
      }
      directories.push(relPath);
      if (!entry.createReader) continue;
      const children = await readAllDirectoryEntries(entry.createReader());
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push({ entry: children[i], prefix: relPath });
      }
    } else if (entry.isFile) {
      const file = await entryToFile(entry);
      if (file) {
        files.push({ relativePath: relPath, file });
      }
    }
  }

  return { files, directories };
}
