import zlib from 'zlib';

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
  truncated: boolean;
  source: 'tarball' | 'tree-api';
}

export interface GitHubImportResult {
  projectName: string;
  branch: string;
  subPath: string;
  description: string;
  files: ImportedCodeFile[];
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
  maxTreeApiRequests: 80,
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
      return 'toml';
    case 'sh':
    case 'bash':
    case 'zsh':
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
    } else if (typeFlag === '0') {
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
  } = {}
): {
  files: ImportedCodeFile[];
  directories: string[];
  stats: GitHubImportStats;
} {
  const limits = { ...DEFAULT_IMPORT_LIMITS, ...options.limits };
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
  maxRequests: number = DEFAULT_IMPORT_LIMITS.maxTreeApiRequests
): Promise<{ nodes: TreeApiNode[]; truncated: boolean }> {
  let requests = 0;
  let truncated = false;

  const initial = await rootTreeFetcher(ref, true);
  requests += 1;

  const initialNodes = Array.isArray(initial.tree) ? initial.tree : [];
  if (!initial.truncated) {
    return { nodes: initialNodes, truncated: false };
  }

  // Fallback: iterative BFS over individual non-recursive tree SHAs
  const collectedMap = new Map<string, TreeApiNode>();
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
    const resp = await rootTreeFetcher(current.sha, false);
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
  }

  return {
    nodes: Array.from(collectedMap.values()),
    truncated,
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
  } = {}
): Promise<Response> {
  let currentUrl = initialUrl;
  const maxRedirects = 5;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isAllowedGitHubUrl(currentUrl)) {
      throw new GitHubImportError(400, 'آدرس مقصد گیت‌هاب مجاز نیست.');
    }

    const resp = await fetch(currentUrl, {
      headers: init.headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(init.timeoutMs ?? 20000),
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
  maxBytes: number
): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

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
  }

  return Buffer.concat(chunks, total);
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

async function resolveBranchAndSubPath(
  owner: string,
  repo: string,
  treeSegments: string[],
  defaultBranch: string,
  headers: Record<string, string>
): Promise<{ ref: string; subPath: string }> {
  if (treeSegments.length === 0) {
    return { ref: defaultBranch, subPath: '' };
  }
  if (treeSegments.length === 1) {
    return { ref: treeSegments[0], subPath: '' };
  }

  // Try matching against repository branches so slash-containing branches
  // like "feature/auth/src/utils" resolve cleanly to ref="feature/auth", subPath="src/utils".
  try {
    const branchesResp = await safeGitHubFetch(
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
  headers: Record<string, string>
): Promise<Buffer> {
  const encodedRef = encodePathSegments(ref);
  const url = `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tar.gz/${encodedRef}`;
  const resp = await safeGitHubFetch(url, { headers, timeoutMs: 30000 });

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

  return readStreamWithLimit(resp.body, DEFAULT_IMPORT_LIMITS.maxCompressedBytes);
}

export async function importGitHubRepository(rawUrl: string): Promise<GitHubImportResult> {
  const parsed = parseGitHubUrl(rawUrl);
  if (!parsed) {
    throw new GitHubImportError(
      400,
      'لطفاً یک لینک معتبر مخزن عمومی گیت‌هاب مانند https://github.com/owner/repo وارد کنید.'
    );
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CodeStory-Studio',
  };

  let defaultBranch = 'HEAD';
  let description = '';
  let apiRateLimited = false;

  // Fetch metadata opportunistically; if REST quota is exhausted, codeload HEAD still works!
  try {
    const repoMetaResp = await safeGitHubFetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
      { headers, timeoutMs: 12000 }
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
      };
      if (meta.default_branch) defaultBranch = meta.default_branch;
      if (typeof meta.description === 'string') description = meta.description;
    }
  } catch (err) {
    if (err instanceof GitHubImportError) throw err;
  }

  const { ref, subPath } = await resolveBranchAndSubPath(
    parsed.owner,
    parsed.repo,
    parsed.treeSegments,
    defaultBranch,
    headers
  );

  // Primary strategy: single-request tarball from codeload.github.com
  // Captures 100% of every nested directory, empty directory, and file without API truncation.
  // Build candidate (ref, subPath) pairs so slash-containing branches still resolve even if
  // GitHub REST branches API was rate-limited.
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
          headers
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

    const tarBuffer = await gunzipWithLimit(
      compressed,
      DEFAULT_IMPORT_LIMITS.maxUncompressedTarBytes
    );
    const entries = parseTarEntries(tarBuffer);
    const extracted = extractRepositoryFromTarEntries(entries, {
      subPath: resolvedSubPath,
      stripRootWrapper: true,
    });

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
      branch: resolvedRef,
      subPath: resolvedSubPath,
      description,
      files: extracted.files,
      directories: extracted.directories,
      truncated: extracted.stats.truncated,
      stats: extracted.stats,
    };
  } catch (tarErr) {
    // Re-throw clear client/limit errors immediately unless we want to attempt Tree API fallback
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
      subPath
    );

    const directorySet = new Set<string>();
    const candidateFiles: TreeApiNode[] = [];
    let skippedIgnored = 0;
    let skippedLarge = 0;
    let skippedBinary = 0;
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

    for (let i = 0; i < candidateFiles.length; i += batchSize) {
      const batch = candidateFiles.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (node) => {
          try {
            const encodedPath = encodePathSegments(node.path);
            const rawResp = await safeGitHubFetch(
              `https://raw.githubusercontent.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/${encodedRef}/${encodedPath}`,
              { headers: { 'User-Agent': 'CodeStory-Studio' }, timeoutMs: 12000 }
            );
            if (!rawResp.ok) return null;
            const buf = await readStreamWithLimit(
              rawResp.body,
              DEFAULT_IMPORT_LIMITS.maxFileBytes
            );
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
          } catch {
            return null;
          }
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
      branch: ref,
      subPath,
      description,
      files,
      directories,
      truncated,
      stats: {
        totalFiles: files.length,
        totalDirectories: directories.length,
        skippedBinary,
        skippedLarge,
        skippedIgnored,
        truncated,
        source: 'tree-api',
      },
    };
  }
}
