import zlib from 'zlib';
import {
  computeExactPercent,
  parseSafeContentLength,
  type GitHubImportProgress,
  type GitHubImportStage,
} from '../src/utils/importProgress.ts';

export type { GitHubImportProgress, GitHubImportStage };

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  treeSegments: string[];
}

export interface ImportedCodeFile {
  id: string;
  path: string;
  name: string;
  language: string;
  content: string;
}

export interface GitHubImportStats {
  totalFiles: number;
  totalDirectories: number;
  skippedBinary: number;
  skippedLarge: number;
  skippedIgnored: number;
  skippedFailed?: number;
  truncated: boolean;
  source: 'tarball' | 'tree-api' | 'lazy-tree';
  mode?: 'full' | 'lazy';
  skippedTooLargeTree?: number;
}

export type LazyFileTuple = [path: string, language: string, size: number];

export interface GitHubImportResult {
  projectName: string;
  owner: string;
  repo: string;
  branch: string;
  subPath: string;
  description: string;
  mode: 'full' | 'lazy';
  files: ImportedCodeFile[];
  lazyFiles?: LazyFileTuple[];
  directories: string[];
  truncated: boolean;
  stats: GitHubImportStats;
}

export class GitHubImportError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const ALLOWED_GITHUB_HOSTS = new Set([
  'github.com',
  'www.github.com',
  'api.github.com',
  'codeload.github.com',
  'raw.githubusercontent.com',
  'objects.githubusercontent.com',
]);

// Exact path-segment matches only (never substring matches like "rebuild/" or "my-build/")
export const IGNORED_DIR_SEGMENTS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
]);

export const IGNORED_FILENAMES = new Set([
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

const BINARY_EXTENSIONS = new Set([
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

export const DEFAULT_IMPORT_LIMITS = {
  maxCompressedBytes: 50 * 1024 * 1024, // 50 MB tarball download cap
  maxUncompressedTarBytes: 180 * 1024 * 1024, // 180 MB tar stream cap
  maxFileBytes: 500 * 1024, // 500 KB per text file
  maxTotalContentBytes: 20 * 1024 * 1024, // 20 MB total extracted source text
  maxFiles: 2500,
  maxDirectories: 5000,
  maxLazyFiles: 100000,
  maxLazyDirectories: 40000,
  largeRepoSizeKbThreshold: 60 * 1024, // Skip tarball download directly when GitHub reports >60 MB
  maxTreeApiRequests: 80,
  maxTreeApiRequestsUnauth: 12,
  maxBatchFetchFiles: 20,
  maxBatchFetchBytes: 6 * 1024 * 1024, // 6 MB total per batch request
};

export function encodePathSegments(value: string): string {
  return value
    .split('/')
    .filter((s) => s.length > 0)
    .map(encodeURIComponent)
    .join('/');
}

export function parseGitHubUrl(rawUrl: string): ParsedGitHubRepo | null {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    return null;
  }

  // Reject raw traversal segments ("..", ".", or percent-encoded variants) before URL normalization
  const afterScheme = trimmed.slice(trimmed.indexOf('://') + 3);
  const pathStart = afterScheme.indexOf('/');
  if (pathStart !== -1) {
    const rawPathPart = afterScheme.slice(pathStart).split(/[?#]/)[0];
    for (const rawSeg of rawPathPart.split('/')) {
      if (!rawSeg) continue;
      let decoded = rawSeg;
      try {
        decoded = decodeURIComponent(rawSeg);
      } catch {
        return null;
      }
      if (decoded === '.' || decoded === '..' || decoded.includes('\\')) {
        return null;
      }
    }
  }

  const segments = parsed.pathname
    .split('/')
    .map((s) => {
      try {
        return decodeURIComponent(s).trim();
      } catch {
        return '';
      }
    })
    .filter(Boolean);

  if (segments.length < 2) {
    return null;
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  const validName = /^[A-Za-z0-9._-]+$/;
  if (
    !validName.test(owner) ||
    !validName.test(repo) ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..'
  ) {
    return null;
  }

  let treeSegments: string[] = [];
  if (segments[2] === 'tree' && segments.length > 3) {
    const candidate = segments.slice(3);
    for (const seg of candidate) {
      if (!seg || seg === '.' || seg === '..' || /[\\?\0#]/.test(seg) || hasControlChars(seg)) {
        return null;
      }
    }
    treeSegments = candidate;
  }

  return { owner, repo, treeSegments };
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function sanitizeRepoPath(rawPath: string): string | null {
  if (!rawPath || hasControlChars(rawPath) || rawPath.includes('\\')) {
    return null;
  }
  // Reject absolute paths or Windows drive-letter paths
  if (rawPath.startsWith('/') || /^[A-Za-z]:/.test(rawPath)) {
    return null;
  }

  const cleaned = rawPath.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
  if (!cleaned) return null;

  const segments = cleaned.split('/');
  const normalized: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return null;
    normalized.push(seg);
  }

  return normalized.length > 0 ? normalized.join('/') : null;
}

export function shouldIgnoreDir(dirPath: string): boolean {
  const segments = dirPath.split('/');
  return segments.some((seg) => IGNORED_DIR_SEGMENTS.has(seg.toLowerCase()));
}

export function shouldIgnoreFile(filePath: string): boolean {
  const segments = filePath.split('/');
  if (segments.length === 0) return true;

  // Check only parent directory segments for ignored directories
  for (let i = 0; i < segments.length - 1; i++) {
    if (IGNORED_DIR_SEGMENTS.has(segments[i].toLowerCase())) {
      return true;
    }
  }

  const baseName = segments[segments.length - 1].toLowerCase();
  if (IGNORED_FILENAMES.has(baseName)) return true;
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

export function isLikelyBinary(filePath: string, content?: Buffer): boolean {
  const baseName = filePath.split('/').pop()?.toLowerCase() || '';
  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx > 0) {
    const ext = baseName.slice(dotIdx + 1);
    if (BINARY_EXTENSIONS.has(ext)) return true;
  }

  if (content) {
    const sampleLen = Math.min(content.length, 8192);
    for (let i = 0; i < sampleLen; i++) {
      if (content[i] === 0) return true;
    }
  }

  return false;
}

export function detectLanguageServer(filePath: string): string {
  const baseName = (filePath.split('/').pop() || '').toLowerCase();
  if (baseName === 'dockerfile' || baseName.startsWith('dockerfile.')) return 'dockerfile';
  if (baseName === 'makefile' || baseName === 'justfile') return 'makefile';
  if (baseName === 'gemfile' || baseName === 'rakefile') return 'ruby';
  if (baseName === 'procfile' || baseName.startsWith('.env')) return 'plaintext';

  const ext = baseName.includes('.') ? baseName.split('.').pop() || '' : '';
  switch (ext) {
    case 'ts':
    case 'mts':
    case 'cts':
      return 'typescript';
    case 'tsx':
      return 'tsx';
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'jsx':
      return 'jsx';
    case 'py':
      return 'python';
    case 'go':
      return 'go';
    case 'rs':
      return 'rust';
    case 'java':
      return 'java';
    case 'kt':
    case 'kts':
      return 'kotlin';
    case 'scala':
      return 'scala';
    case 'cs':
      return 'csharp';
    case 'c':
    case 'h':
      return 'c';
    case 'cpp':
    case 'cc':
    case 'cxx':
    case 'hpp':
      return 'cpp';
    case 'php':
      return 'php';
    case 'rb':
      return 'ruby';
    case 'swift':
      return 'swift';
    case 'dart':
      return 'dart';
    case 'lua':
      return 'lua';
    case 'zig':
      return 'rust';
    case 'sql':
    case 'prisma':
      return 'sql';
    case 'graphql':
    case 'gql':
      return 'graphql';
    case 'html':
    case 'htm':
    case 'vue':
    case 'svelte':
    case 'astro':
    case 'xml':
    case 'svg':
      return 'html';
    case 'css':
    case 'scss':
    case 'sass':
    case 'less':
      return 'css';
    case 'json':
    case 'jsonc':
      return 'json';
    case 'yaml':
    case 'yml':
      return 'yaml';
    case 'toml':
    case 'ini':
    case 'cfg':
    case 'conf':
    case 'tf':
    case 'hcl':
    case 'proto':
      return 'toml';
    case 'sh':
    case 'bash':
    case 'zsh':
    case 'fish':
    case 'ps1':
    case 'bat':
      return 'shell';
    case 'md':
    case 'mdx':
      return 'markdown';
    default:
      return 'plaintext';
  }
}

export interface TarEntry {
  path: string;
  type: 'file' | 'dir';
  content: Buffer;
}

function readTarString(buf: Buffer, start: number, end: number): string {
  let actualEnd = end;
  for (let i = start; i < end; i++) {
    if (buf[i] === 0) {
      actualEnd = i;
      break;
    }
  }
  return buf.subarray(start, actualEnd).toString('utf8');
}

function readTarNumber(buf: Buffer, start: number, end: number): number {
  const first = buf[start];
  // GNU base-256 encoding when high bit is set
  if ((first & 0x80) !== 0) {
    let val = 0;
    for (let i = start + 1; i < end; i++) {
      val = val * 256 + buf[i];
    }
    return val;
  }
  const str = readTarString(buf, start, end).trim();
  if (!str) return 0;
  const parsed = parseInt(str, 8);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function parsePaxRecords(data: Buffer): Record<string, string> {
  const records: Record<string, string> = {};
  let pos = 0;
  while (pos < data.length) {
    const spaceIdx = data.indexOf(0x20, pos);
    if (spaceIdx === -1) break;
    const lenStr = data.subarray(pos, spaceIdx).toString('ascii');
    const recLen = parseInt(lenStr, 10);
    if (!Number.isFinite(recLen) || recLen <= 0 || pos + recLen > data.length) {
      break;
    }
    const body = data.subarray(spaceIdx + 1, pos + recLen - 1).toString('utf8');
    const eqIdx = body.indexOf('=');
    if (eqIdx > 0) {
      records[body.slice(0, eqIdx)] = body.slice(eqIdx + 1);
    }
    pos += recLen;
  }
  return records;
}

export function parseTarEntries(tarBuffer: Buffer): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  let pendingPax: Record<string, string> | null = null;
  let pendingLongName: string | null = null;

  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    offset += 512;

    // Two consecutive zero blocks mark EOF; stop on first all-zero header
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = readTarString(header, 0, 100);
    const rawPrefix = readTarString(header, 345, 500);
    const headerSize = readTarNumber(header, 124, 136);
    const typeFlag = header[156] === 0 ? '0' : String.fromCharCode(header[156]);

    const paxSize =
      pendingPax?.size !== undefined ? Number(pendingPax.size) : undefined;
    const size =
      paxSize !== undefined && Number.isFinite(paxSize) && paxSize >= 0
        ? paxSize
        : headerSize;

    const dataStart = offset;
    const dataEnd = Math.min(tarBuffer.length, dataStart + size);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    if (typeFlag === 'x') {
      pendingPax = parsePaxRecords(tarBuffer.subarray(dataStart, dataEnd));
      continue;
    }

    if (typeFlag === 'g') {
      // Global PAX header (e.g., GitHub commit comment)
      pendingPax = null;
      continue;
    }

    if (typeFlag === 'L') {
      pendingLongName = tarBuffer
        .subarray(dataStart, dataEnd)
        .toString('utf8')
        .replace(/\0+$/, '');
      continue;
    }

    if (typeFlag === 'K') {
      // GNU LongLink target — skip
      continue;
    }

    const fullPath =
      pendingPax?.path ??
      pendingLongName ??
      (rawPrefix ? `${rawPrefix}/${rawName}` : rawName);

    pendingPax = null;
    pendingLongName = null;

    if (fullPath === 'pax_global_header') continue;

    if (typeFlag === '5') {
      entries.push({ path: fullPath, type: 'dir', content: Buffer.alloc(0) });
    } else if (typeFlag === '0' || typeFlag === '7') {
      entries.push({
        path: fullPath,
        type: 'file',
        content: tarBuffer.subarray(dataStart, dataEnd),
      });
    }
    // Symlinks, hardlinks, FIFOs, and device nodes are intentionally skipped
  }

  return entries;
}

export function extractRepositoryFromTarEntries(
  entries: TarEntry[],
  options: {
    subPath?: string;
    stripRootWrapper?: boolean;
    limits?: Partial<typeof DEFAULT_IMPORT_LIMITS>;
    onProgress?: (progress: { completed: number; total: number }) => void;
  } = {}
): {
  files: ImportedCodeFile[];
  directories: string[];
  stats: GitHubImportStats;
} {
  const limits = { ...DEFAULT_IMPORT_LIMITS, ...options.limits };
  const totalEntries = entries.length;
  const progressStep = Math.max(50, Math.floor(totalEntries / 12));
  let processedEntries = 0;
  const stripRoot = options.stripRootWrapper !== false;
  const subPath = options.subPath ? sanitizeRepoPath(options.subPath) || '' : '';

  const directorySet = new Set<string>();
  const files: ImportedCodeFile[] = [];
  const seenFilePaths = new Set<string>();

  let skippedBinary = 0;
  let skippedLarge = 0;
  let skippedIgnored = 0;
  let truncated = false;
  let totalContentBytes = 0;

  const addParentDirs = (repoPath: string) => {
    const parts = repoPath.split('/');
    let cur = '';
    for (let i = 0; i < parts.length - 1; i++) {
      cur = cur ? `${cur}/${parts[i]}` : parts[i];
      if (!shouldIgnoreDir(cur)) {
        if (directorySet.size < limits.maxDirectories) {
          directorySet.add(cur);
        } else {
          truncated = true;
        }
      }
    }
  };

  for (const entry of entries) {
    processedEntries += 1;
    if (
      options.onProgress &&
      (processedEntries === totalEntries || processedEntries % progressStep === 0)
    ) {
      options.onProgress({ completed: processedEntries, total: totalEntries });
    }
    let rawPath = entry.path.replace(/\/+$/, '');
    if (stripRoot) {
      const slashIdx = rawPath.indexOf('/');
      if (slashIdx === -1) {
        // Wrapper root directory itself (e.g., "owner-repo-sha")
        continue;
      }
      rawPath = rawPath.slice(slashIdx + 1);
    }

    const sanitized = sanitizeRepoPath(rawPath);
    if (!sanitized) continue;

    // Optional subdirectory scoping for github.com/owner/repo/tree/<branch>/<subPath>
    let repoPath = sanitized;
    if (subPath) {
      if (sanitized === subPath) {
        continue;
      }
      if (!sanitized.startsWith(`${subPath}/`)) {
        continue;
      }
      repoPath = sanitized.slice(subPath.length + 1);
    }

    if (entry.type === 'dir') {
      if (shouldIgnoreDir(repoPath)) {
        skippedIgnored += 1;
        continue;
      }
      if (directorySet.size < limits.maxDirectories) {
        directorySet.add(repoPath);
        addParentDirs(repoPath);
      } else {
        truncated = true;
      }
      continue;
    }

    // File entry
    if (shouldIgnoreFile(repoPath)) {
      skippedIgnored += 1;
      continue;
    }

    if (entry.content.length > limits.maxFileBytes) {
      skippedLarge += 1;
      addParentDirs(repoPath);
      continue;
    }

    if (isLikelyBinary(repoPath, entry.content)) {
      skippedBinary += 1;
      addParentDirs(repoPath);
      continue;
    }

    if (
      files.length >= limits.maxFiles ||
      totalContentBytes + entry.content.length > limits.maxTotalContentBytes
    ) {
      truncated = true;
      addParentDirs(repoPath);
      continue;
    }

    if (seenFilePaths.has(repoPath)) continue;
    seenFilePaths.add(repoPath);

    addParentDirs(repoPath);
    totalContentBytes += entry.content.length;

    files.push({
      id: repoPath,
      path: repoPath,
      name: repoPath.split('/').pop() || repoPath,
      language: detectLanguageServer(repoPath),
      content: entry.content.toString('utf8'),
    });
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  const directories = Array.from(directorySet).sort((a, b) => a.localeCompare(b));

  return {
    files,
    directories,
    stats: {
      totalFiles: files.length,
      totalDirectories: directories.length,
      skippedBinary,
      skippedLarge,
      skippedIgnored,
      truncated,
      source: 'tarball',
    },
  };
}

export interface TreeApiNode {
  path: string;
  type: string;
  sha?: string;
  size?: number;
}

export interface TreeApiResponse {
  tree?: TreeApiNode[];
  truncated?: boolean;
}

/**
 * Collects EVERY directory and file entry recursively using GitHub's Git Trees API.
 * If `?recursive=1` returns `truncated: true`, falls back to an explicit iterative BFS
 * walk over every nested subtree SHA so deep subdirectories are never silently dropped.
 */
export async function collectFullTreeViaApi(
  rootTreeFetcher: (shaOrRef: string, recursive: boolean) => Promise<TreeApiResponse>,
  ref: string,
  subPath: string,
  maxRequests: number = DEFAULT_IMPORT_LIMITS.maxTreeApiRequests,
  onBfsProgress?: (collectedNodes: number) => void
): Promise<{ nodes: TreeApiNode[]; truncated: boolean }> {
  let requests = 0;
  let truncated = false;

  const initial = await rootTreeFetcher(ref, true);
  requests += 1;

  const initialNodes = Array.isArray(initial.tree) ? initial.tree : [];
  if (!initial.truncated) {
    return { nodes: initialNodes, truncated: false };
  }

  // CRITICAL: Seed collectedMap with ALL nodes already returned by ?recursive=1 (up to 100k!).
  // Never discard them when starting supplementary BFS — BFS must strictly ADD missing entries.
  const collectedMap = new Map<string, TreeApiNode>();
  for (const node of initialNodes) {
    const normalized = sanitizeRepoPath(node.path);
    if (!normalized) continue;
    if (node.type === 'tree') {
      if (shouldIgnoreDir(normalized)) continue;
      if (
        subPath &&
        !normalized.startsWith(`${subPath}/`) &&
        normalized !== subPath &&
        !subPath.startsWith(`${normalized}/`)
      ) {
        continue;
      }
      collectedMap.set(`tree:${normalized}`, { ...node, path: normalized });
    } else if (node.type === 'blob') {
      if (subPath && !normalized.startsWith(`${subPath}/`)) continue;
      collectedMap.set(`blob:${normalized}`, { ...node, path: normalized });
    }
  }

  // If GitHub already returned a massive partial tree (>= 10k nodes) and we have a small
  // unauthenticated request budget, return those entries immediately instead of burning quota
  // re-reading top-level folders that are already in collectedMap.
  if (initialNodes.length >= 10000 && maxRequests <= DEFAULT_IMPORT_LIMITS.maxTreeApiRequestsUnauth) {
    return { nodes: Array.from(collectedMap.values()), truncated: true };
  }

  // Supplementary BFS over individual non-recursive tree SHAs to pick up truncated branches
  const visitedShas = new Set<string>();
  const queue: Array<{ sha: string; prefix: string }> = [{ sha: ref, prefix: '' }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visitedShas.has(current.sha)) continue;
    if (requests >= maxRequests) {
      truncated = true;
      break;
    }

    visitedShas.add(current.sha);
    let resp: TreeApiResponse;
    try {
      resp = await rootTreeFetcher(current.sha, false);
    } catch {
      // Preserve every node already gathered (including all initialNodes!) on rate limit/error
      truncated = true;
      break;
    }
    requests += 1;
    if (resp.truncated) {
      truncated = true;
    }

    const children = Array.isArray(resp.tree) ? resp.tree : [];
    for (const child of children) {
      const fullPath = current.prefix ? `${current.prefix}/${child.path}` : child.path;
      const normalized = sanitizeRepoPath(fullPath);
      if (!normalized) continue;

      if (child.type === 'tree') {
        if (shouldIgnoreDir(normalized)) continue;
        // When scoped to a subPath, skip unrelated sibling branches early
        if (
          subPath &&
          !normalized.startsWith(`${subPath}/`) &&
          normalized !== subPath &&
          !subPath.startsWith(`${normalized}/`)
        ) {
          continue;
        }
        collectedMap.set(`tree:${normalized}`, { ...child, path: normalized });
        if (child.sha) {
          queue.push({ sha: child.sha, prefix: normalized });
        }
      } else if (child.type === 'blob') {
        if (subPath && !normalized.startsWith(`${subPath}/`)) continue;
        collectedMap.set(`blob:${normalized}`, { ...child, path: normalized });
      }
    }
    onBfsProgress?.(collectedMap.size);
  }

  return {
    nodes: Array.from(collectedMap.values()),
    truncated,
  };
}

/**
 * Walks ONLY the path segments of `subPath` (e.g. "compiler/rustc_lexer") via non-recursive
 * Git Trees API calls so we can fetch a single crate/folder inside a 1GB+ monorepo in 2-4 calls.
 */
export async function resolveSubtreeSha(
  treeFetcher: (shaOrRef: string, recursive: boolean) => Promise<TreeApiResponse>,
  ref: string,
  subPath: string,
  onSegmentProgress?: (completed: number, total: number) => void
): Promise<string | null> {
  const segments = subPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return ref;

  let currentSha = ref;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    onSegmentProgress?.(i, segments.length);
    const resp = await treeFetcher(currentSha, false);
    const children = Array.isArray(resp.tree) ? resp.tree : [];
    const match = children.find((c) => c.type === 'tree' && c.path === seg && c.sha);
    if (!match || !match.sha) {
      return null;
    }
    currentSha = match.sha;
    onSegmentProgress?.(i + 1, segments.length);
  }
  return currentSha;
}

/**
 * Builds a compact metadata-only lazy index (zero file contents downloaded yet) for giant repos.
 */
export function buildLazyIndexFromTreeNodes(
  nodes: TreeApiNode[],
  subPath: string,
  treeTruncated: boolean,
  limits: {
    maxLazyFiles?: number;
    maxLazyDirectories?: number;
    maxFileBytes?: number;
    onProgress?: (progress: { completed: number; total: number }) => void;
  } = {}
): {
  lazyFiles: LazyFileTuple[];
  directories: string[];
  stats: GitHubImportStats;
} {
  const maxLazyFiles = limits.maxLazyFiles ?? DEFAULT_IMPORT_LIMITS.maxLazyFiles;
  const maxLazyDirectories = limits.maxLazyDirectories ?? DEFAULT_IMPORT_LIMITS.maxLazyDirectories;
  const maxFileBytes = limits.maxFileBytes ?? DEFAULT_IMPORT_LIMITS.maxFileBytes;
  const totalNodes = nodes.length;
  const nodeProgressStep = Math.max(500, Math.floor(totalNodes / 10));
  let processedNodes = 0;

  const directorySet = new Set<string>();
  const seenFiles = new Set<string>();
  const lazyFiles: LazyFileTuple[] = [];
  let skippedIgnored = 0;
  let skippedLarge = 0;
  let skippedBinary = 0;
  let truncated = treeTruncated;

  const addParentDirs = (filePath: string) => {
    const parts = filePath.split('/');
    let built = '';
    for (let i = 0; i < parts.length - 1; i++) {
      built = built ? `${built}/${parts[i]}` : parts[i];
      if (directorySet.has(built)) continue;
      if (directorySet.size < maxLazyDirectories) {
        directorySet.add(built);
      } else {
        truncated = true;
        break;
      }
    }
  };

  for (const node of nodes) {
    processedNodes += 1;
    if (
      limits.onProgress &&
      (processedNodes === totalNodes || processedNodes % nodeProgressStep === 0)
    ) {
      limits.onProgress({ completed: processedNodes, total: totalNodes });
    }
    const sanitized = sanitizeRepoPath(node.path);
    if (!sanitized) continue;

    let repoPath = sanitized;
    if (subPath) {
      if (sanitized === subPath) continue;
      if (!sanitized.startsWith(`${subPath}/`)) continue;
      repoPath = sanitized.slice(subPath.length + 1);
    }

    if (node.type === 'tree') {
      if (shouldIgnoreDir(repoPath)) {
        skippedIgnored += 1;
        continue;
      }
      if (directorySet.size < maxLazyDirectories) {
        directorySet.add(repoPath);
      } else {
        truncated = true;
      }
      continue;
    }

    if (node.type !== 'blob') continue;
    if (shouldIgnoreFile(repoPath)) {
      skippedIgnored += 1;
      continue;
    }
    const fileSize = typeof node.size === 'number' && node.size >= 0 ? Math.floor(node.size) : 0;
    if (fileSize > maxFileBytes) {
      skippedLarge += 1;
      addParentDirs(repoPath);
      continue;
    }
    if (isLikelyBinary(repoPath)) {
      skippedBinary += 1;
      addParentDirs(repoPath);
      continue;
    }
    if (seenFiles.has(repoPath)) continue;
    if (lazyFiles.length >= maxLazyFiles) {
      truncated = true;
      addParentDirs(repoPath);
      continue;
    }

    seenFiles.add(repoPath);
    addParentDirs(repoPath);
    lazyFiles.push([repoPath, detectLanguageServer(repoPath), fileSize]);
  }

  lazyFiles.sort((a, b) => a[0].localeCompare(b[0]));
  const directories = Array.from(directorySet).sort((a, b) => a.localeCompare(b));

  return {
    lazyFiles,
    directories,
    stats: {
      totalFiles: lazyFiles.length,
      totalDirectories: directories.length,
      skippedBinary,
      skippedLarge,
      skippedIgnored,
      truncated,
      source: 'lazy-tree',
      mode: 'lazy',
    },
  };
}

function isAllowedGitHubUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function safeGitHubFetch(
  initialUrl: string,
  init: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {}
): Promise<Response> {
  let currentUrl = initialUrl;
  const maxRedirects = 5;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isAllowedGitHubUrl(currentUrl)) {
      throw new GitHubImportError(400, 'آدرس مقصد گیت‌هاب مجاز نیست.');
    }

    const timeoutSignal = AbortSignal.timeout(init.timeoutMs ?? 20000);
    const signal = init.signal
      ? AbortSignal.any([init.signal, timeoutSignal])
      : timeoutSignal;

    const resp = await fetch(currentUrl, {
      headers: init.headers,
      redirect: 'manual',
      signal,
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        return resp;
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    return resp;
  }

  throw new GitHubImportError(502, 'تعداد تغییرمسیرهای گیت‌هاب بیش از حد مجاز بود.');
}

async function readStreamWithLimit(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  onProgress?: (receivedBytes: number) => void
): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  let lastEmitAt = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new GitHubImportError(
        413,
        'حجم مخزن برای دریافت کامل بیش از سقف مجاز (۵۰ مگابایت) است.'
      );
    }
    chunks.push(Buffer.from(value));
    if (onProgress) {
      const now = Date.now();
      if (now - lastEmitAt >= 120) {
        lastEmitAt = now;
        onProgress(total);
      }
    }
  }

  onProgress?.(total);
  return Buffer.concat(chunks, total);
}

async function readJsonStreamWithProgress<T>(
  resp: Response,
  maxBytes: number,
  onByteProgress?: (receivedBytes: number, totalBytes: number | null) => void
): Promise<T> {
  const safeTotal = parseSafeContentLength(
    resp.headers.get('content-length'),
    resp.headers.get('content-encoding')
  );
  onByteProgress?.(0, safeTotal);

  if (!resp.body) {
    return (await resp.json()) as T;
  }

  const reader = resp.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  let lastEmitAt = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new GitHubImportError(
        413,
        'ساختار درختی مخزن بیش از سقف مجاز است.'
      );
    }
    chunks.push(Buffer.from(value));
    if (onByteProgress) {
      const now = Date.now();
      if (now - lastEmitAt >= 100) {
        lastEmitAt = now;
        onByteProgress(total, safeTotal);
      }
    }
  }

  onByteProgress?.(total, safeTotal);
  const text = Buffer.concat(chunks, total).toString('utf8');
  return JSON.parse(text) as T;
}

function gunzipWithLimit(compressed: Buffer, maxUncompressedBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const gunzip = zlib.createGunzip();
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      gunzip.destroy();
      reject(err);
    };

    gunzip.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxUncompressedBytes) {
        fail(
          new GitHubImportError(
            413,
            'حجم بازشده فایل‌های مخزن بیش از سقف مجاز است.'
          )
        );
        return;
      }
      chunks.push(chunk);
    });

    gunzip.on('error', (err) => fail(err));
    gunzip.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total));
    });

    gunzip.end(compressed);
  });
}

async function fetchRawBufferWithRetry(
  url: string,
  timeoutMs: number
): Promise<{ ok: true; buffer: Buffer } | { ok: false; status: number; error: string }> {
  const maxAttempts = 2;
  let lastStatus = 0;
  let lastError = 'خطا در دریافت محتوای فایل از گیت‌هاب.';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await safeGitHubFetch(url, {
        headers: { 'User-Agent': 'CodeStory-Studio' },
        timeoutMs,
      });
      if (resp.status === 404) {
        return { ok: false, status: 404, error: 'فایل در مخزن پیدا نشد.' };
      }
      if (!resp.ok) {
        lastStatus = resp.status;
        lastError = `خطا در دریافت فایل (HTTP ${resp.status}).`;
        if (resp.status >= 500 && attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        return { ok: false, status: resp.status, error: lastError };
      }
      const buffer = await readStreamWithLimit(resp.body, DEFAULT_IMPORT_LIMITS.maxFileBytes);
      return { ok: true, buffer };
    } catch (err) {
      if (err instanceof GitHubImportError) {
        // Non-transient validation/size error — do not retry
        return { ok: false, status: err.status, error: err.message };
      }
      lastError = 'خطا در دریافت محتوای فایل از گیت‌هاب.';
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
    }
  }

  return { ok: false, status: lastStatus, error: lastError };
}

export async function resolveBranchAndSubPath(
  owner: string,
  repo: string,
  treeSegments: string[],
  defaultBranch: string,
  headers: Record<string, string>,
  options: {
    skipBranchesLookup?: boolean;
    fetcher?: (url: string, init?: { headers?: Record<string, string>; timeoutMs?: number }) => Promise<Response>;
  } = {}
): Promise<{ ref: string; subPath: string }> {
  if (treeSegments.length === 0) {
    return { ref: defaultBranch, subPath: '' };
  }
  if (treeSegments.length === 1) {
    return { ref: treeSegments[0], subPath: '' };
  }

  // Fast-path: when the URL already starts with the repository's default branch (95%+ of URLs
  // like github.com/rust-lang/rust/tree/master/compiler), avoid burning an extra REST API call!
  if (defaultBranch && defaultBranch !== 'HEAD' && treeSegments[0] === defaultBranch) {
    return {
      ref: defaultBranch,
      subPath: treeSegments.slice(1).join('/'),
    };
  }

  if (options.skipBranchesLookup) {
    return {
      ref: treeSegments[0],
      subPath: treeSegments.slice(1).join('/'),
    };
  }

  // Try matching against repository branches so slash-containing branches
  // like "feature/auth/src/utils" resolve cleanly to ref="feature/auth", subPath="src/utils".
  try {
    const fetchFn = options.fetcher ?? safeGitHubFetch;
    const branchesResp = await fetchFn(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`,
      { headers, timeoutMs: 10000 }
    );
    if (branchesResp.ok) {
      const branches = (await branchesResp.json()) as Array<{ name?: string }>;
      const names = branches
        .map((b) => (typeof b.name === 'string' ? b.name : ''))
        .filter(Boolean)
        .sort((a, b) => b.length - a.length);

      const joined = treeSegments.join('/');
      for (const name of names) {
        if (joined === name) {
          return { ref: name, subPath: '' };
        }
        if (joined.startsWith(`${name}/`)) {
          return { ref: name, subPath: joined.slice(name.length + 1) };
        }
      }
    }
  } catch {
    // Fall back to direct heuristic below
  }

  return {
    ref: treeSegments[0],
    subPath: treeSegments.slice(1).join('/'),
  };
}

async function fetchTarballBuffer(
  owner: string,
  repo: string,
  ref: string,
  headers: Record<string, string>,
  options: {
    signal?: AbortSignal;
    onByteProgress?: (receivedBytes: number, totalBytes: number | null) => void;
  } = {}
): Promise<Buffer> {
  const encodedRef = encodePathSegments(ref);
  const url = `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tar.gz/${encodedRef}`;
  const resp = await safeGitHubFetch(url, {
    headers,
    timeoutMs: 30000,
    signal: options.signal,
  });

  if (resp.status === 404) {
    throw new GitHubImportError(404, 'مخزن یا شاخه گیت‌هاب پیدا نشد یا عمومی نیست.');
  }
  if (resp.status === 403 || resp.status === 429) {
    throw new GitHubImportError(
      429,
      'محدودیت نرخ درخواست گیت‌هاب موقتاً پر شده است. کمی بعد دوباره تلاش کنید.'
    );
  }
  if (!resp.ok) {
    throw new GitHubImportError(502, `دانلود آرشیو شاخه ${ref} از گیت‌هاب ناموفق بود.`);
  }

  const safeTotal = parseSafeContentLength(
    resp.headers.get('content-length'),
    resp.headers.get('content-encoding')
  );
  options.onByteProgress?.(0, safeTotal);

  return readStreamWithLimit(
    resp.body,
    DEFAULT_IMPORT_LIMITS.maxCompressedBytes,
    options.onByteProgress
      ? (received) => options.onByteProgress?.(received, safeTotal)
      : undefined
  );
}

function buildGitHubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CodeStory-Studio',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function isValidGitHubIdentifier(value: string): boolean {
  if (!value || value.length > 100) return false;
  if (value === '.' || value === '..' || value.includes('..')) return false;
  return /^[A-Za-z0-9._-]+$/.test(value);
}

function isValidGitRef(value: string): boolean {
  if (!value || value.length > 200) return false;
  if (value.includes('..') || value.includes('\\') || value.includes('?') || value.includes('#')) {
    return false;
  }
  if (/[\x00-\x1f\x7f]/.test(value)) return false;
  return true;
}

export interface LazyFileFetchResult {
  files: Array<{ path: string; language: string; content: string; size: number }>;
  errors: Array<{ path: string; error: string }>;
}

/**
 * Fetches 1..N file contents on demand from raw.githubusercontent.com (consumes ZERO GitHub REST API quota).
 */
export async function fetchGitHubFilesBatch(params: {
  owner: string;
  repo: string;
  ref: string;
  subPath?: string;
  paths: string[];
}): Promise<LazyFileFetchResult> {
  const owner = String(params.owner || '').trim();
  const repo = String(params.repo || '').trim();
  const ref = String(params.ref || '').trim();
  const rawSubPath = typeof params.subPath === 'string' ? params.subPath.trim() : '';
  let subPath = '';
  if (rawSubPath) {
    const cleanSub = sanitizeRepoPath(rawSubPath);
    if (!cleanSub) {
      throw new GitHubImportError(400, 'مسیر زیرپوشه مخزن معتبر نیست.');
    }
    subPath = cleanSub;
  }

  if (!isValidGitHubIdentifier(owner) || !isValidGitHubIdentifier(repo) || !isValidGitRef(ref)) {
    throw new GitHubImportError(400, 'مشخصات مخزن گیت‌هاب معتبر نیست.');
  }

  const rawPaths = Array.isArray(params.paths) ? params.paths : [];
  const uniquePaths: string[] = [];
  const seen = new Set<string>();
  for (const p of rawPaths) {
    if (uniquePaths.length >= DEFAULT_IMPORT_LIMITS.maxBatchFetchFiles) break;
    if (typeof p !== 'string') continue;
    const clean = sanitizeRepoPath(p);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    uniquePaths.push(clean);
  }

  if (uniquePaths.length === 0) {
    throw new GitHubImportError(400, 'مسیر معتبری برای دریافت فایل ارسال نشده است.');
  }

  const encodedRef = encodePathSegments(ref);
  const files: Array<{ path: string; language: string; content: string; size: number }> = [];
  const errors: Array<{ path: string; error: string }> = [];
  let totalBytes = 0;

  const settled = await Promise.all(
    uniquePaths.map(async (filePath) => {
      const remotePath = subPath ? `${subPath}/${filePath}` : filePath;
      const encodedPath = encodePathSegments(remotePath);
      const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodedRef}/${encodedPath}`;
      const fetched = await fetchRawBufferWithRetry(url, 15000);
      if (!fetched.ok) {
        return { path: filePath, error: fetched.error };
      }
      const buf = fetched.buffer;
      if (isLikelyBinary(filePath, buf)) {
        return { path: filePath, error: 'این فایل باینری است و قابل نمایش متنی نیست.' };
      }
      return {
        path: filePath,
        language: detectLanguageServer(filePath),
        content: buf.toString('utf8'),
        size: buf.length,
      };
    })
  );

  for (const item of settled) {
    if ('error' in item && typeof item.error === 'string') {
      errors.push({ path: item.path, error: item.error });
      continue;
    }
    if (totalBytes + item.size > DEFAULT_IMPORT_LIMITS.maxBatchFetchBytes) {
      errors.push({ path: item.path, error: 'حجم مجموع این درخواست بیش از سقف مجاز بود.' });
      continue;
    }
    totalBytes += item.size;
    files.push(item);
  }

  return { files, errors };
}

export async function importGitHubRepository(
  rawUrl: string,
  options: {
    onProgress?: (progress: GitHubImportProgress) => void;
    signal?: AbortSignal;
  } = {}
): Promise<GitHubImportResult> {
  const parsed = parseGitHubUrl(rawUrl);
  if (!parsed) {
    throw new GitHubImportError(
      400,
      'لطفاً یک لینک معتبر مخزن عمومی گیت‌هاب مانند https://github.com/owner/repo وارد کنید.'
    );
  }

  const startedAt = Date.now();
  const emitProgress = (
    stage: GitHubImportStage,
    extra: Partial<Omit<GitHubImportProgress, 'stage' | 'elapsedMs'>> = {}
  ) => {
    if (!options.onProgress) return;
    const percent =
      extra.percent !== undefined ? extra.percent : null;
    options.onProgress({
      stage,
      percent,
      percentExact: extra.percentExact ?? (percent !== null),
      receivedBytes: extra.receivedBytes,
      totalBytes: extra.totalBytes,
      completedItems: extra.completedItems,
      totalItems: extra.totalItems,
      elapsedMs: Date.now() - startedAt,
    });
  };

  emitProgress('resolving_repo', { percent: null, percentExact: false });

  const headers = buildGitHubHeaders();

  let defaultBranch = 'HEAD';
  let description = '';
  let repoSizeKb = 0;
  let apiRateLimited = false;

  // Fetch metadata opportunistically; if REST quota is exhausted, codeload HEAD still works!
  try {
    const repoMetaResp = await safeGitHubFetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
      { headers, timeoutMs: 12000, signal: options.signal }
    );
    if (repoMetaResp.status === 404) {
      throw new GitHubImportError(404, 'مخزن گیت‌هاب پیدا نشد یا عمومی نیست.');
    }
    if (repoMetaResp.status === 403 || repoMetaResp.status === 429) {
      apiRateLimited = true;
    } else if (repoMetaResp.ok) {
      const meta = (await repoMetaResp.json()) as {
        default_branch?: string;
        description?: string;
        size?: number;
      };
      if (meta.default_branch) defaultBranch = meta.default_branch;
      if (typeof meta.description === 'string') description = meta.description;
      if (typeof meta.size === 'number' && meta.size > 0) repoSizeKb = meta.size;
    }
  } catch (err) {
    if (err instanceof GitHubImportError) throw err;
  }

  const { ref, subPath } = await resolveBranchAndSubPath(
    parsed.owner,
    parsed.repo,
    parsed.treeSegments,
    defaultBranch,
    headers,
    { skipBranchesLookup: apiRateLimited }
  );

  // Build candidate (ref, subPath) pairs so slash-containing branches resolve even if REST was rate-limited.
  const candidates: Array<{ ref: string; subPath: string }> = [{ ref, subPath }];
  if (parsed.treeSegments.length > 1) {
    const maxSplits = Math.min(parsed.treeSegments.length, 4);
    for (let k = 2; k <= maxSplits; k++) {
      const altRef = parsed.treeSegments.slice(0, k).join('/');
      const altSub = parsed.treeSegments.slice(k).join('/');
      if (!candidates.some((c) => c.ref === altRef && c.subPath === altSub)) {
        candidates.push({ ref: altRef, subPath: altSub });
      }
    }
  }

  const hasGitHubToken = Boolean(process.env.GITHUB_TOKEN?.trim());
  const bfsRequestBudget = hasGitHubToken
    ? DEFAULT_IMPORT_LIMITS.maxTreeApiRequests
    : DEFAULT_IMPORT_LIMITS.maxTreeApiRequestsUnauth;

  const rootTreeFetcher = async (
    shaOrRef: string,
    recursive: boolean
  ): Promise<TreeApiResponse> => {
    const encoded = encodePathSegments(shaOrRef);
    const url = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/git/trees/${encoded}${recursive ? '?recursive=1' : ''}`;
    const resp = await safeGitHubFetch(url, {
      headers,
      timeoutMs: 25000,
      signal: options.signal,
    });
    if (resp.status === 404) {
      throw new GitHubImportError(404, 'شاخه یا مسیر انتخاب‌شده در گیت‌هاب پیدا نشد.');
    }
    if (resp.status === 403 || resp.status === 429) {
      throw new GitHubImportError(
        429,
        'محدودیت نرخ درخواست گیت‌هاب موقتاً پر شده است. کمی بعد دوباره تلاش کنید یا GITHUB_TOKEN را در فایل .env سرور تنظیم کنید.'
      );
    }
    if (!resp.ok) {
      throw new GitHubImportError(
        502,
        `دریافت ساختار درختی شاخه ${shaOrRef} از گیت‌هاب ناموفق بود.`
      );
    }
    if (recursive) {
      return readJsonStreamWithProgress<TreeApiResponse>(
        resp,
        80 * 1024 * 1024,
        (receivedBytes, totalBytes) => {
          const pct = totalBytes ? computeExactPercent(receivedBytes, totalBytes) : null;
          emitProgress('downloading_tree', {
            percent: pct,
            percentExact: pct !== null,
            receivedBytes,
            totalBytes: totalBytes ?? undefined,
          });
        }
      );
    }
    return (await resp.json()) as TreeApiResponse;
  };

  // Helper: lazy-index giant repositories (e.g., rust-lang/rust, kubernetes, linux subtrees)
  // without downloading hundreds of MB of source archives!
  const importViaLazyOrTargetedTree = async (
    targetRef: string,
    targetSubPath: string
  ): Promise<GitHubImportResult> => {
    let nodes: TreeApiNode[] = [];
    let treeTruncated = false;

    if (targetSubPath) {
      // Walk ONLY the subpath segments (2-4 API calls even on a 1GB monorepo!)
      const subTreeSha = await resolveSubtreeSha(
        rootTreeFetcher,
        targetRef,
        targetSubPath,
        (completed, total) => {
          emitProgress('resolving_subpath', {
            percent: computeExactPercent(completed, total),
            percentExact: true,
            completedItems: completed,
            totalItems: total,
          });
        }
      );
      if (!subTreeSha) {
        throw new GitHubImportError(404, 'مسیر یا زیرپوشه انتخاب‌شده در این مخزن پیدا نشد.');
      }
      const subResult = await collectFullTreeViaApi(
        rootTreeFetcher,
        subTreeSha,
        '',
        bfsRequestBudget,
        (collectedNodes) => {
          emitProgress('scanning_subtrees', {
            percent: null,
            percentExact: false,
            completedItems: collectedNodes,
          });
        }
      );
      treeTruncated = subResult.truncated;
      nodes = subResult.nodes.map((n) => ({
        ...n,
        path: `${targetSubPath}/${n.path}`,
      }));
    } else {
      // Fetch full repository tree index in ONE metadata request (GitHub returns up to 100k entries!),
      // and fall back to bounded BFS if truncated.
      const fullResult = await collectFullTreeViaApi(
        rootTreeFetcher,
        targetRef,
        '',
        bfsRequestBudget,
        (collectedNodes) => {
          emitProgress('scanning_subtrees', {
            percent: null,
            percentExact: false,
            completedItems: collectedNodes,
          });
        }
      );
      nodes = fullResult.nodes;
      treeTruncated = fullResult.truncated;
    }

    emitProgress('indexing_files', {
      percent: 0,
      percentExact: true,
      completedItems: 0,
      totalItems: nodes.length,
    });
    const lazyIndex = buildLazyIndexFromTreeNodes(nodes, targetSubPath, treeTruncated, {
      onProgress: ({ completed, total }) => {
        emitProgress('indexing_files', {
          percent: computeExactPercent(completed, total),
          percentExact: true,
          completedItems: completed,
          totalItems: total,
        });
      },
    });
    if (lazyIndex.lazyFiles.length === 0 && lazyIndex.directories.length === 0) {
      throw new GitHubImportError(
        400,
        'فایل کد قابل خواندنی در این مخزن یا مسیر انتخاب‌شده پیدا نشد.'
      );
    }

    // If a targeted subfolder is small (<= 180 files), eagerly load its files right away for instant Play!
    const totalEstBytes = lazyIndex.lazyFiles.reduce((acc, [, , size]) => acc + size, 0);
    if (
      targetSubPath &&
      lazyIndex.lazyFiles.length > 0 &&
      lazyIndex.lazyFiles.length <= 180 &&
      totalEstBytes <= 8 * 1024 * 1024
    ) {
      const files: ImportedCodeFile[] = [];
      let totalContentBytes = 0;
      const encodedRef = encodePathSegments(targetRef);
      const batchSize = 14;
      let skippedBinary = lazyIndex.stats.skippedBinary;
      let skippedFailed = 0;
      let truncated = lazyIndex.stats.truncated;

      const totalToDownload = lazyIndex.lazyFiles.length;
      emitProgress('downloading_files', {
        percent: 0,
        percentExact: true,
        completedItems: 0,
        totalItems: totalToDownload,
      });
      for (let i = 0; i < totalToDownload; i += batchSize) {
        const batch = lazyIndex.lazyFiles.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map(async ([relPath, lang]) => {
            const fullPath = `${targetSubPath}/${relPath}`;
            const encodedPath = encodePathSegments(fullPath);
            const url = `https://raw.githubusercontent.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/${encodedRef}/${encodedPath}`;
            const fetched = await fetchRawBufferWithRetry(url, 12000);
            if (!fetched.ok) {
              skippedFailed += 1;
              return null;
            }
            const buf = fetched.buffer;
            if (isLikelyBinary(relPath, buf)) {
              skippedBinary += 1;
              return null;
            }
            return {
              id: relPath,
              path: relPath,
              name: relPath.split('/').pop() || relPath,
              language: lang,
              content: buf.toString('utf8'),
              byteLength: buf.length,
            };
          })
        );

        for (const item of results) {
          if (!item) continue;
          if (totalContentBytes + item.byteLength > DEFAULT_IMPORT_LIMITS.maxTotalContentBytes) {
            truncated = true;
            break;
          }
          totalContentBytes += item.byteLength;
          files.push({
            id: item.id,
            path: item.path,
            name: item.name,
            language: item.language,
            content: item.content,
          });
        }

        const doneCount = Math.min(totalToDownload, i + batch.length);
        emitProgress('downloading_files', {
          percent: computeExactPercent(doneCount, totalToDownload),
          percentExact: true,
          completedItems: doneCount,
          totalItems: totalToDownload,
        });
      }

      files.sort((a, b) => a.path.localeCompare(b.path));
      return {
        projectName: `${parsed.owner}/${parsed.repo}/${targetSubPath}`,
        owner: parsed.owner,
        repo: parsed.repo,
        branch: targetRef,
        subPath: targetSubPath,
        description,
        mode: 'full',
        files,
        directories: lazyIndex.directories,
        truncated,
        stats: {
          ...lazyIndex.stats,
          totalFiles: files.length,
          skippedBinary,
          ...(skippedFailed > 0 ? { skippedFailed } : {}),
          truncated,
          source: 'tree-api',
          mode: 'full',
        },
      };
    }

    return {
      projectName: targetSubPath
        ? `${parsed.owner}/${parsed.repo}/${targetSubPath}`
        : `${parsed.owner}/${parsed.repo}`,
      owner: parsed.owner,
      repo: parsed.repo,
      branch: targetRef,
      subPath: targetSubPath,
      description,
      mode: 'lazy',
      files: [],
      lazyFiles: lazyIndex.lazyFiles,
      directories: lazyIndex.directories,
      truncated: lazyIndex.stats.truncated,
      stats: lazyIndex.stats,
    };
  };

  // Try all candidate (ref, subPath) splits on giant repos too so slash-containing
  // branches (e.g., release/1.80/compiler) resolve even when /branches wasn't complete.
  const importViaLazyWithCandidates = async (): Promise<GitHubImportResult> => {
    let lastErr: unknown = null;
    for (const candidate of candidates) {
      try {
        return await importViaLazyOrTargetedTree(candidate.ref, candidate.subPath);
      } catch (err) {
        lastErr = err;
        if (err instanceof GitHubImportError && err.status === 404 && candidates.length > 1) {
          continue;
        }
        throw err;
      }
    }
    throw lastErr ?? new GitHubImportError(404, 'مسیر یا شاخه انتخاب‌شده در این مخزن پیدا نشد.');
  };

  // Giant repo fast-path: skip downloading 100MB-1GB+ tarballs completely!
  if (!apiRateLimited && repoSizeKb > DEFAULT_IMPORT_LIMITS.largeRepoSizeKbThreshold) {
    return importViaLazyWithCandidates();
  }

  let resolvedRef = ref;
  let resolvedSubPath = subPath;

  try {
    let compressed: Buffer | null = null;
    let lastTarErr: unknown = null;

    for (const candidate of candidates) {
      try {
        compressed = await fetchTarballBuffer(
          parsed.owner,
          parsed.repo,
          candidate.ref,
          headers,
          {
            signal: options.signal,
            onByteProgress: (receivedBytes, totalBytes) => {
              const pct = totalBytes ? computeExactPercent(receivedBytes, totalBytes) : null;
              emitProgress('downloading_tarball', {
                percent: pct,
                percentExact: pct !== null,
                receivedBytes,
                totalBytes: totalBytes ?? undefined,
              });
            },
          }
        );
        resolvedRef = candidate.ref;
        resolvedSubPath = candidate.subPath;
        break;
      } catch (err) {
        lastTarErr = err;
        if (err instanceof GitHubImportError && err.status === 404 && candidates.length > 1) {
          continue;
        }
        throw err;
      }
    }

    if (!compressed) {
      throw lastTarErr ?? new GitHubImportError(404, 'مخزن یا شاخه گیت‌هاب پیدا نشد یا عمومی نیست.');
    }

    emitProgress('extracting_tarball', { percent: null, percentExact: false });
    const tarBuffer = await gunzipWithLimit(
      compressed,
      DEFAULT_IMPORT_LIMITS.maxUncompressedTarBytes
    );
    const entries = parseTarEntries(tarBuffer);
    emitProgress('extracting_tarball', {
      percent: 0,
      percentExact: true,
      completedItems: 0,
      totalItems: entries.length,
    });
    const extracted = extractRepositoryFromTarEntries(entries, {
      subPath: resolvedSubPath,
      stripRootWrapper: true,
      onProgress: ({ completed, total }) => {
        emitProgress('extracting_tarball', {
          percent: computeExactPercent(completed, total),
          percentExact: true,
          completedItems: completed,
          totalItems: total,
        });
      },
    });

    // If a repo fits inside the tarball cap but contains >2,500 files (e.g., dense monorepo),
    // seamlessly switch to lazy-index mode so ZERO files get silently dropped!
    if (extracted.stats.truncated && !apiRateLimited) {
      try {
        return await importViaLazyOrTargetedTree(resolvedRef, resolvedSubPath);
      } catch {
        // Keep extracted tarball result if Tree API fails transiently
      }
    }

    if (extracted.files.length === 0 && extracted.directories.length === 0) {
      throw new GitHubImportError(
        400,
        'فایل کد قابل خواندنی در این مخزن یا مسیر انتخاب‌شده پیدا نشد.'
      );
    }

    return {
      projectName: resolvedSubPath
        ? `${parsed.owner}/${parsed.repo}/${resolvedSubPath}`
        : `${parsed.owner}/${parsed.repo}`,
      owner: parsed.owner,
      repo: parsed.repo,
      branch: resolvedRef,
      subPath: resolvedSubPath,
      description,
      mode: 'full',
      files: extracted.files,
      directories: extracted.directories,
      truncated: extracted.stats.truncated,
      stats: { ...extracted.stats, mode: 'full' },
    };
  } catch (tarErr) {
    // Re-throw clear client errors (404/400) immediately; on 413 (repo too large for tarball)
    // automatically upgrade to lazy-index mode instead of failing!
    if (
      tarErr instanceof GitHubImportError &&
      tarErr.status === 413 &&
      !apiRateLimited
    ) {
      return importViaLazyOrTargetedTree(resolvedRef, resolvedSubPath);
    }
    if (
      tarErr instanceof GitHubImportError &&
      (tarErr.status === 404 || tarErr.status === 413 || tarErr.status === 400)
    ) {
      throw tarErr;
    }
    if (apiRateLimited) {
      throw new GitHubImportError(
        429,
        'محدودیت نرخ درخواست گیت‌هاب موقتاً پر شده است. کمی بعد دوباره تلاش کنید.'
      );
    }

    // Fallback strategy: Recursive GitHub Trees API with BFS subtree traversal when truncated
    const rootTreeFetcher = async (
      shaOrRef: string,
      recursive: boolean
    ): Promise<TreeApiResponse> => {
      const encoded = encodePathSegments(shaOrRef);
      const url = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/git/trees/${encoded}${recursive ? '?recursive=1' : ''}`;
      const resp = await safeGitHubFetch(url, { headers, timeoutMs: 15000 });
      if (resp.status === 403 || resp.status === 429) {
        throw new GitHubImportError(
          429,
          'محدودیت نرخ درخواست گیت‌هاب موقتاً پر شده است. کمی بعد دوباره تلاش کنید.'
        );
      }
      if (!resp.ok) {
        throw new GitHubImportError(
          502,
          `دریافت ساختار درختی شاخه ${ref} از گیت‌هاب ناموفق بود.`
        );
      }
      return (await resp.json()) as TreeApiResponse;
    };

    const { nodes, truncated: treeTruncated } = await collectFullTreeViaApi(
      rootTreeFetcher,
      ref,
      subPath,
      bfsRequestBudget,
      (collectedNodes) => {
        emitProgress('scanning_subtrees', {
          percent: null,
          percentExact: false,
          completedItems: collectedNodes,
        });
      }
    );

    const directorySet = new Set<string>();
    const candidateFiles: TreeApiNode[] = [];
    let skippedIgnored = 0;
    let skippedLarge = 0;
    let skippedBinary = 0;
    let skippedFailed = 0;
    let truncated = treeTruncated;

    for (const node of nodes) {
      const sanitized = sanitizeRepoPath(node.path);
      if (!sanitized) continue;

      let repoPath = sanitized;
      if (subPath) {
        if (sanitized === subPath) continue;
        if (!sanitized.startsWith(`${subPath}/`)) continue;
        repoPath = sanitized.slice(subPath.length + 1);
      }

      if (node.type === 'tree') {
        if (shouldIgnoreDir(repoPath)) {
          skippedIgnored += 1;
          continue;
        }
        if (directorySet.size < DEFAULT_IMPORT_LIMITS.maxDirectories) {
          directorySet.add(repoPath);
        } else {
          truncated = true;
        }
      } else if (node.type === 'blob') {
        if (shouldIgnoreFile(repoPath)) {
          skippedIgnored += 1;
          continue;
        }
        if (typeof node.size === 'number' && node.size > DEFAULT_IMPORT_LIMITS.maxFileBytes) {
          skippedLarge += 1;
          continue;
        }
        if (isLikelyBinary(repoPath)) {
          skippedBinary += 1;
          continue;
        }
        if (candidateFiles.length >= DEFAULT_IMPORT_LIMITS.maxFiles) {
          truncated = true;
          continue;
        }
        candidateFiles.push({ ...node, path: sanitized });
      }
    }

    const files: ImportedCodeFile[] = [];
    let totalContentBytes = 0;
    const encodedRef = encodePathSegments(ref);
    const batchSize = 12;

    const totalFallbackFiles = candidateFiles.length;
    if (totalFallbackFiles > 0) {
      emitProgress('downloading_files', {
        percent: 0,
        percentExact: true,
        completedItems: 0,
        totalItems: totalFallbackFiles,
      });
    }

    for (let i = 0; i < totalFallbackFiles; i += batchSize) {
      const batch = candidateFiles.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (node) => {
          const encodedPath = encodePathSegments(node.path);
          const url = `https://raw.githubusercontent.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/${encodedRef}/${encodedPath}`;
          const fetched = await fetchRawBufferWithRetry(url, 12000);
          if (!fetched.ok) {
            skippedFailed += 1;
            return null;
          }
          const buf = fetched.buffer;
          if (isLikelyBinary(node.path, buf)) {
            skippedBinary += 1;
            return null;
          }
          const repoPath = subPath ? node.path.slice(subPath.length + 1) : node.path;
          return {
            id: repoPath,
            path: repoPath,
            name: repoPath.split('/').pop() || repoPath,
            language: detectLanguageServer(repoPath),
            content: buf.toString('utf8'),
            byteLength: buf.length,
          };
        })
      );

      for (const item of results) {
        if (!item) continue;
        if (totalContentBytes + item.byteLength > DEFAULT_IMPORT_LIMITS.maxTotalContentBytes) {
          truncated = true;
          break;
        }
        totalContentBytes += item.byteLength;
        files.push({
          id: item.id,
          path: item.path,
          name: item.name,
          language: item.language,
          content: item.content,
        });
      }

      const doneFallback = Math.min(totalFallbackFiles, i + batch.length);
      emitProgress('downloading_files', {
        percent: computeExactPercent(doneFallback, totalFallbackFiles),
        percentExact: true,
        completedItems: doneFallback,
        totalItems: totalFallbackFiles,
      });
    }

    if (files.length === 0 && directorySet.size === 0) {
      throw new GitHubImportError(502, 'دانلود محتوای فایل‌های مخزن ناموفق بود.');
    }

    files.sort((a, b) => a.path.localeCompare(b.path));
    const directories = Array.from(directorySet).sort((a, b) => a.localeCompare(b));

    return {
      projectName: subPath
        ? `${parsed.owner}/${parsed.repo}/${subPath}`
        : `${parsed.owner}/${parsed.repo}`,
      owner: parsed.owner,
      repo: parsed.repo,
      branch: ref,
      subPath,
      description,
      mode: 'full',
      files,
      directories,
      truncated,
      stats: {
        totalFiles: files.length,
        totalDirectories: directories.length,
        skippedBinary,
        skippedLarge,
        skippedIgnored,
        ...(skippedFailed > 0 ? { skippedFailed } : {}),
        truncated,
        source: 'tree-api',
        mode: 'full',
      },
    };
  }
}
