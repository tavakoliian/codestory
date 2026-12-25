import type { CodeFile, DetectedFunction } from '../types';

export interface RetrieverOptions {
  maxFiles?: number;
  maxTotalChars?: number;
  maxFileChars?: number;
  maxRepoMapEntries?: number;
  activeFilePath?: string | null;
}

export interface RetrievedFileSnippet {
  filePath: string;
  language: string;
  lineCount: number;
  score: number;
  matchedFunctions: string[];
  numberedContent: string;
  isExcerpt: boolean;
}

export interface GroundedContextBundle {
  repoMapText: string;
  selectedFiles: RetrievedFileSnippet[];
  totalFiles: number;
  fileLineCounts: Record<string, number>;
  expandedTerms: string[];
}

const ENGLISH_STOPWORDS = new Set([
  'the', 'is', 'in', 'at', 'of', 'on', 'to', 'for', 'and', 'or', 'a', 'an',
  'where', 'what', 'which', 'how', 'when', 'why', 'who', 'does', 'do', 'did',
  'can', 'could', 'would', 'should', 'this', 'that', 'these', 'those', 'it',
  'its', 'from', 'with', 'into', 'about', 'me', 'my', 'your', 'our', 'show',
  'find', 'tell', 'explain', 'file', 'code', 'project', 'repo', 'repository',
  'source', 'function', 'method', 'class', 'line', 'lines', 'are', 'be', 'by',
  'as', 'we', 'you', 'they', 'have', 'has', 'had', 'not', 'no', 'yes', 'all',
]);

const PERSIAN_STOPWORDS = new Set([
  'در', 'از', 'به', 'با', 'که', 'این', 'آن', 'را', 'و', 'یا', 'است', 'هست',
  'شود', 'می', 'میشه', 'میشود', 'کجا', 'کجاست', 'چی', 'چیه', 'چیست', 'کدام',
  'کدوم', 'چطور', 'چگونه', 'چرا', 'برای', 'روی', 'توی', 'تو', 'داخل', 'من',
  'ما', 'شما', 'اون', 'اینجا', 'آنجا', 'بگو', 'نشان', 'نشون', 'بده', 'پیدا',
  'کن', 'توضیح', 'فایل', 'کد', 'سورس', 'پروژه', 'تابع', 'متد', 'خط', 'ها',
  'های', 'یک', 'یه', 'چه', 'همه', 'فقط', 'دارد', 'داره', 'بود', 'شد', 'باید',
  'آیا', 'واقع', 'موقعی', 'وقتی', 'زمان', 'اگر', 'تا', 'هم', 'مثل', 'یعنی',
]);

const PERSIAN_CONCEPT_EXPANSIONS: Array<{ triggers: string[]; keywords: string[] }> = [
  {
    triggers: ['شروع', 'نقطه', 'ورودی', 'استارت', 'آغاز', 'اولین', 'اجرا', 'راه اندازی', 'راه‌اندازی'],
    keywords: ['main', 'entry', 'entrypoint', 'start', 'init', 'run', 'execute', 'exec', 'cmd', 'cli', 'boot', 'bootstrap', 'serve', 'up'],
  },
  {
    triggers: ['ساخت', 'ساختن', 'ایجاد', 'بساز', 'بیلد', 'تولید', 'بنا'],
    keywords: ['create', 'build', 'make', 'new', 'init', 'ensure', 'generate', 'up', 'start', 'deploy', 'construct'],
  },
  {
    triggers: ['کانتینر', 'کانتینرها', 'داکر', 'کمپوز', 'سرویس', 'سرویسها', 'ایمیج'],
    keywords: ['container', 'containers', 'docker', 'compose', 'service', 'services', 'image', 'runtime', 'daemon', 'moby', 'create', 'up'],
  },
  {
    triggers: ['شبکه', 'پورت', 'اتصال', 'درخواست', 'ای پی آی', 'api', 'مسیر', 'روت'],
    keywords: ['network', 'net', 'port', 'connect', 'http', 'request', 'client', 'server', 'route', 'router', 'handler', 'endpoint', 'api', 'socket'],
  },
  {
    triggers: ['والیوم', 'دیتابیس', 'ذخیره', 'کش', 'حافظه', 'فایل'],
    keywords: ['volume', 'mount', 'storage', 'store', 'db', 'database', 'sql', 'query', 'save', 'write', 'read', 'cache', 'persist', 'file'],
  },
  {
    triggers: ['تنظیمات', 'کانفیگ', 'پیکربندی', 'متغیر', 'محیط'],
    keywords: ['config', 'configuration', 'cfg', 'env', 'environment', 'settings', 'options', 'opts', 'flag', 'flags', 'yaml', 'parse', 'load'],
  },
  {
    triggers: ['احراز', 'هویت', 'ورود', 'لاگین', 'توکن', 'دسترسی', 'مجوز', 'امنیت'],
    keywords: ['auth', 'authenticate', 'authorization', 'login', 'signin', 'token', 'jwt', 'session', 'permission', 'role', 'middleware', 'verify'],
  },
  {
    triggers: ['خطا', 'ارور', 'استثنا', 'مشکل', 'لاگ', 'دیباگ'],
    keywords: ['error', 'err', 'errors', 'exception', 'catch', 'handle', 'fail', 'retry', 'log', 'logger', 'warn', 'debug'],
  },
  {
    triggers: ['حذف', 'پاک', 'توقف', 'بستن', 'خاموش', 'پایان'],
    keywords: ['delete', 'remove', 'rm', 'down', 'stop', 'kill', 'close', 'shutdown', 'cleanup', 'teardown', 'destroy'],
  },
  {
    triggers: ['آپدیت', 'بروزرسانی', 'تغییر', 'ویرایش', 'مدیریت', 'کنترل'],
    keywords: ['update', 'upgrade', 'patch', 'edit', 'modify', 'restart', 'recreate', 'reconcile', 'sync', 'manage', 'controller'],
  },
  {
    triggers: ['تست', 'آزمون', 'بررسی', 'اعتبارسنجی'],
    keywords: ['test', 'spec', 'verify', 'validate', 'check', 'assert', 'mock'],
  },
  {
    triggers: ['معماری', 'ساختار', 'پوشه', 'دایرکتوری', 'ماژول', 'جریان', 'فلو'],
    keywords: ['main', 'index', 'app', 'server', 'cmd', 'pkg', 'internal', 'src', 'core', 'service', 'readme'],
  },
];

const ENTRY_POINT_INTENT_KEYWORDS = new Set([
  'main', 'entry', 'entrypoint', 'start', 'init', 'boot', 'bootstrap', 'cmd', 'cli', 'up', 'run',
]);

const ENTRY_FILE_PATTERNS = [
  /(^|\/)cmd\/[^/]+\/(main|up|create|start|run)\.(go|ts|js|py|rs)$/i,
  /(^|\/)cmd\/(main|up|create|start|run)\.(go|ts|js|py|rs)$/i,
  /(^|\/)(main|index|app|server|cli|entry|entrypoint|bootstrap)\.(ts|tsx|js|jsx|mjs|go|py|rs|java|kt|cs|rb|php)$/i,
  /(^|\/)pkg\/[^/]+\/(up|create|start|run|build|service|compose)\.(go|ts|js|py|rs)$/i,
  /(^|\/)(readme|architecture)(\.md)?$/i,
];

const TEST_FILE_PATTERN = /(^|\/)(__tests__|tests?|spec|e2e|fixtures?|mocks?)(\/|$)|(\.|_)(test|spec)\.[a-z0-9]+$/i;

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/\u200c/g, ' ') // Persian ZWNJ → space
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .trim();
}

function splitIdentifierWords(raw: string): string[] {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-./\\:()[\]{}]+/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export function extractQueryTerms(question: string): {
  exactTerms: string[];
  expandedTerms: string[];
  wantsEntryPoint: boolean;
  wantsTests: boolean;
} {
  const normalized = normalizeText(question);
  const rawTokens = normalized.split(/[^\p{L}\p{N}_./-]+/u).filter(Boolean);

  const exactSet = new Set<string>();
  const expandedSet = new Set<string>();
  let wantsEntryPoint = false;
  let wantsTests = false;

  for (const rawToken of rawTokens) {
    if (PERSIAN_STOPWORDS.has(rawToken) || ENGLISH_STOPWORDS.has(rawToken)) continue;
    if (rawToken.length >= 2) {
      // Keep ASCII/code identifiers strictly as exact terms
      if (/^[a-z0-9_./-]+$/.test(rawToken)) {
        exactSet.add(rawToken);
        for (const sub of splitIdentifierWords(rawToken)) {
          if (!ENGLISH_STOPWORDS.has(sub)) exactSet.add(sub);
        }
        if (ENTRY_POINT_INTENT_KEYWORDS.has(rawToken)) wantsEntryPoint = true;
        if (rawToken === 'test' || rawToken === 'tests' || rawToken === 'spec') wantsTests = true;
      } else {
        expandedSet.add(rawToken);
      }
    }
  }

  for (const rule of PERSIAN_CONCEPT_EXPANSIONS) {
    const matched = rule.triggers.some((trigger) => normalized.includes(normalizeText(trigger)));
    if (matched) {
      for (const kw of rule.keywords) {
        expandedSet.add(kw);
        if (ENTRY_POINT_INTENT_KEYWORDS.has(kw)) wantsEntryPoint = true;
        if (kw === 'test' || kw === 'spec') wantsTests = true;
      }
    }
  }

  // Exact query terms also participate in expanded search
  for (const term of exactSet) {
    expandedSet.add(term);
  }

  // Explicit check if user asked about tests in Persian
  if (normalized.includes('تست') || normalized.includes('آزمون')) {
    wantsTests = true;
  }

  return {
    exactTerms: Array.from(exactSet),
    expandedTerms: Array.from(expandedSet).filter((t) => /^[a-z0-9_./-]+$/i.test(t)),
    wantsEntryPoint,
    wantsTests,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countCappedMatches(haystack: string, term: string, cap = 6): number {
  if (!term || term.length < 2) return 0;
  // Use loose word boundary for short terms like "up" or "io" so "update" doesn't dominate "up"
  if (term.length <= 3) {
    const regex = new RegExp(`(?:^|[^a-z0-9_])${escapeRegExp(term)}(?:$|[^a-z0-9_])`, 'g');
    let count = 0;
    while (count < cap && regex.exec(haystack) !== null) count++;
    return count;
  }
  let count = 0;
  let pos = 0;
  while (count < cap) {
    const idx = haystack.indexOf(term, pos);
    if (idx === -1) break;
    count++;
    pos = idx + term.length;
  }
  return count;
}

function pathSegmentMatch(lowerPath: string, term: string): boolean {
  if (term.length <= 3) {
    const segments = splitIdentifierWords(lowerPath);
    return segments.includes(term);
  }
  return lowerPath.includes(term);
}

function buildNumberedContent(
  content: string,
  matchedLines: number[],
  maxFileChars: number
): { numberedContent: string; isExcerpt: boolean } {
  const lines = content.split('\n');
  const fullFormatted = lines.map((line, i) => `${i + 1}: ${line}`).join('\n');
  if (fullFormatted.length <= maxFileChars) {
    return { numberedContent: fullFormatted, isExcerpt: false };
  }

  const sorted = Array.from(new Set(matchedLines))
    .filter((ln) => ln >= 1 && ln <= lines.length)
    .sort((a, b) => a - b);

  // Build compact windows: small top header (imports/package) + generous windows around matched lines.
  // Allocate matched-line windows FIRST so a long license/import header can never starve the match!
  const headerRange: [number, number] = [1, Math.min(lines.length, sorted.length > 0 ? 18 : 45)];
  const matchRanges: Array<[number, number]> = sorted.map((ln) => [
    Math.max(1, ln - 10),
    Math.min(lines.length, ln + 24),
  ]);

  const headerBudget = sorted.length > 0 ? Math.min(700, Math.floor(maxFileChars * 0.28)) : maxFileChars;
  let usedChars = 0;
  const selectedRanges: Array<[number, number]> = [];

  const estimateRangeChars = ([s, e]: [number, number]): number => {
    let total = 0;
    for (let ln = s; ln <= e; ln++) total += `${ln}: ${lines[ln - 1]}`.length + 1;
    return total;
  };

  // Reserve space for matched windows first (up to available budget minus a small header allowance)
  const reservedHeader = Math.min(headerBudget, estimateRangeChars(headerRange));
  const matchBudget = Math.max(400, maxFileChars - reservedHeader - 80);

  for (const [start, end] of matchRanges) {
    const cost = estimateRangeChars([start, end]);
    if (usedChars + cost <= matchBudget) {
      selectedRanges.push([start, end]);
      usedChars += cost;
    } else {
      // Trim window to fit remaining matchBudget while keeping the center/start of the match
      const remaining = matchBudget - usedChars;
      if (remaining > 180) {
        let localChars = 0;
        let lastFit = start - 1;
        for (let ln = start; ln <= end; ln++) {
          const rowLen = `${ln}: ${lines[ln - 1]}`.length + 1;
          if (localChars + rowLen > remaining) break;
          localChars += rowLen;
          lastFit = ln;
        }
        if (lastFit >= start) {
          selectedRanges.push([start, lastFit]);
          usedChars += localChars;
        }
      }
      break;
    }
  }

  // Always add header window (truncated to remaining budget if needed)
  if (headerRange[1] >= 1) {
    selectedRanges.push(headerRange);
  }

  selectedRanges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of selectedRanges) {
    const prev = merged[merged.length - 1];
    if (prev && start <= prev[1] + 4) {
      prev[1] = Math.max(prev[1], end);
    } else {
      merged.push([start, end]);
    }
  }

  const chunks: string[] = [];
  let emittedChars = 0;
  for (let i = 0; i < merged.length; i++) {
    const [start, end] = merged[i];
    if (i > 0) {
      const gap = `... (lines ${merged[i - 1][1] + 1}-${start - 1} omitted) ...`;
      chunks.push(gap);
      emittedChars += gap.length + 1;
    }
    for (let ln = start; ln <= end; ln++) {
      const row = `${ln}: ${lines[ln - 1]}`;
      if (emittedChars + row.length + 1 > maxFileChars) {
        chunks.push(`... (truncated after line ${ln - 1}) ...`);
        return { numberedContent: chunks.join('\n'), isExcerpt: true };
      }
      chunks.push(row);
      emittedChars += row.length + 1;
    }
  }

  return { numberedContent: chunks.join('\n'), isExcerpt: true };
}

function buildCompactRepoMap(files: CodeFile[], maxEntries: number): string {
  const scored = files.map((file) => {
    const lower = file.path.toLowerCase();
    let priority = 0;
    if (TEST_FILE_PATTERN.test(lower)) priority -= 30;
    if (/^(cmd|pkg|internal|src|app|server|lib|core|api)\//i.test(lower)) priority += 20;
    if (ENTRY_FILE_PATTERNS.some((re) => re.test(lower))) priority += 30;
    const depth = lower.split('/').length;
    priority -= depth * 2;
    return { path: file.path, priority };
  });

  scored.sort((a, b) => b.priority - a.priority || a.path.localeCompare(b.path));
  const shown = scored.slice(0, maxEntries).map((s) => s.path);
  const remainder = files.length - shown.length;
  return remainder > 0
    ? `${shown.join('\n')}\n... (+${remainder} more files)`
    : shown.join('\n');
}

export function buildGroundedContext(
  question: string,
  files: CodeFile[],
  allFunctions: DetectedFunction[],
  options: RetrieverOptions = {}
): GroundedContextBundle {
  const maxFiles = options.maxFiles ?? 12;
  const maxTotalChars = options.maxTotalChars ?? 52000;
  const maxFileChars = options.maxFileChars ?? 11000;
  const maxRepoMapEntries = options.maxRepoMapEntries ?? 220;

  const repoMapText = buildCompactRepoMap(files, maxRepoMapEntries);
  if (files.length === 0) {
    return {
      repoMapText: '',
      selectedFiles: [],
      totalFiles: 0,
      fileLineCounts: {},
      expandedTerms: [],
    };
  }

  // Only inspect line counts for loaded files (skips empty lazy placeholders & avoids giant JSON payloads)
  const fileLineCounts: Record<string, number> = {};
  for (const file of files) {
    if (file.isLoaded === false) continue;
    fileLineCounts[file.path] = file.content.split('\n').length;
  }

  const { exactTerms, expandedTerms, wantsEntryPoint, wantsTests } = extractQueryTerms(question);

  const fnsByFile = new Map<string, DetectedFunction[]>();
  for (const fn of allFunctions) {
    const list = fnsByFile.get(fn.filePath) || [];
    list.push(fn);
    fnsByFile.set(fn.filePath, list);
  }

  const loadedFiles = files.filter((file) => file.isLoaded !== false && file.content.length > 0);
  const scoredFiles = loadedFiles.map((file) => {
    const lowerPath = file.path.toLowerCase();
    const lowerName = file.name.toLowerCase();
    const lowerContent = file.content.toLowerCase();
    const fileFns = fnsByFile.get(file.path) || [];

    let score = 0;
    const matchedFunctions = new Set<string>();
    const matchedLines: number[] = [];

    // Prefer exact user-typed English/identifier terms strongly
    for (const term of exactTerms) {
      if (pathSegmentMatch(lowerName, term)) score += 26;
      else if (pathSegmentMatch(lowerPath, term)) score += 16;

      for (const fn of fileFns) {
        const lowerFn = fn.name.toLowerCase();
        if (lowerFn === term) {
          score += 24;
          matchedFunctions.add(fn.name);
          matchedLines.push(fn.startLine);
        } else if (term.length >= 3 && lowerFn.includes(term)) {
          score += 12;
          matchedFunctions.add(fn.name);
          matchedLines.push(fn.startLine);
        }
      }

      const bodyHits = countCappedMatches(lowerContent, term, 6);
      score += bodyHits * 3.5;
    }

    // Add Persian-expanded concept terms
    for (const term of expandedTerms) {
      if (exactTerms.includes(term)) continue;
      if (pathSegmentMatch(lowerName, term)) score += 12;
      else if (pathSegmentMatch(lowerPath, term)) score += 8;

      for (const fn of fileFns) {
        const lowerFn = fn.name.toLowerCase();
        if (lowerFn === term || (term.length >= 4 && lowerFn.includes(term))) {
          score += 9;
          matchedFunctions.add(fn.name);
          matchedLines.push(fn.startLine);
        }
      }

      const bodyHits = countCappedMatches(lowerContent, term, 4);
      score += bodyHits * 1.5;
    }

    // Entry-point boost when user asks where execution/feature starts
    if (wantsEntryPoint) {
      if (ENTRY_FILE_PATTERNS.some((re) => re.test(lowerPath))) score += 14;
      if (/(^|\/)(cmd|pkg|src|internal|app|server)\//i.test(lowerPath)) score += 5;
      for (const fn of fileFns) {
        if (/^(main|up|create|start|run|execute|init|bootstrap)$/i.test(fn.name)) {
          score += 10;
          matchedFunctions.add(fn.name);
          matchedLines.push(fn.startLine);
        }
      }
    }

    // Gentle boost if user currently has this file open
    if (options.activeFilePath && file.path === options.activeFilePath) {
      score += 4;
    }

    // De-prioritize tests unless the user explicitly asks about tests
    if (!wantsTests && TEST_FILE_PATTERN.test(lowerPath)) {
      score *= 0.35;
    }

    // Find up to 12 line numbers matching top terms for excerpting huge files
    if (score > 0 && file.content.length > maxFileChars * 0.8) {
      const contentLines = lowerContent.split('\n');
      const searchTerms = exactTerms.length > 0 ? exactTerms : expandedTerms.slice(0, 8);
      for (let i = 0; i < contentLines.length && matchedLines.length < 18; i++) {
        const ln = contentLines[i];
        if (searchTerms.some((term) => term.length >= 3 && ln.includes(term))) {
          matchedLines.push(i + 1);
        }
      }
    }

    // Slightly favor readable code files over docs/manifests when scores tie
    if (/\.(json|lock|yaml|yml|toml|txt|md)$/i.test(lowerName) && !exactTerms.some((t) => lowerName.includes(t))) {
      score *= 0.72;
    }

    return {
      file,
      score,
      matchedFunctions: Array.from(matchedFunctions).slice(0, 8),
      matchedLines,
    };
  });

  scoredFiles.sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path));

  const selectedFiles: RetrievedFileSnippet[] = [];
  let totalCharsUsed = 0;

  for (const item of scoredFiles) {
    if (selectedFiles.length >= maxFiles) break;
    // Always include at least the top 3 files even if no keyword hit (e.g. broad overview questions)
    if (item.score <= 0 && selectedFiles.length >= 3) break;

    const remainingBudget = maxTotalChars - totalCharsUsed;
    if (remainingBudget < 600) break;

    const budgetForFile = Math.min(maxFileChars, remainingBudget);
    const { numberedContent, isExcerpt } = buildNumberedContent(
      item.file.content,
      item.matchedLines,
      budgetForFile
    );

    selectedFiles.push({
      filePath: item.file.path,
      language: item.file.language,
      lineCount: fileLineCounts[item.file.path] || 1,
      score: Math.round(item.score * 10) / 10,
      matchedFunctions: item.matchedFunctions,
      numberedContent,
      isExcerpt,
    });
    totalCharsUsed += numberedContent.length;
    if (totalCharsUsed >= maxTotalChars) break;
  }

  // Cap fileLineCounts payload cleanly (always includes all selectedFiles first)
  const cappedLineCounts: Record<string, number> = {};
  for (const sf of selectedFiles) {
    cappedLineCounts[sf.filePath] = sf.lineCount;
  }
  let countAdded = Object.keys(cappedLineCounts).length;
  for (const [fp, cnt] of Object.entries(fileLineCounts)) {
    if (countAdded >= 800) break;
    if (!(fp in cappedLineCounts)) {
      cappedLineCounts[fp] = cnt;
      countAdded++;
    }
  }

  return {
    repoMapText,
    selectedFiles,
    totalFiles: files.length,
    fileLineCounts: cappedLineCounts,
    expandedTerms,
  };
}

/**
 * Ultra-fast path & filename ranker designed for 50,000+ file lazy repositories.
 * Runs purely on paths/loaded-functions without requiring file contents to be downloaded first!
 */
export function rankCandidateFilePaths(
  question: string,
  files: CodeFile[],
  allFunctions: DetectedFunction[],
  options: { maxCandidates?: number; activeFilePath?: string | null } = {}
): string[] {
  const maxCandidates = options.maxCandidates ?? 12;
  if (files.length === 0) return [];

  const { exactTerms, expandedTerms, wantsEntryPoint, wantsTests } = extractQueryTerms(question);
  const fnsByFile = new Map<string, string[]>();
  for (const fn of allFunctions) {
    const arr = fnsByFile.get(fn.filePath) || [];
    arr.push(fn.name.toLowerCase());
    fnsByFile.set(fn.filePath, arr);
  }

  const scored: Array<{ path: string; score: number }> = [];
  for (const file of files) {
    const lowerPath = file.path.toLowerCase();
    const lowerName = file.name.toLowerCase();
    let score = 0;

    for (const term of exactTerms) {
      if (pathSegmentMatch(lowerName, term)) score += 28;
      else if (pathSegmentMatch(lowerPath, term)) score += 16;
    }

    for (const term of expandedTerms) {
      if (exactTerms.includes(term)) continue;
      if (pathSegmentMatch(lowerName, term)) score += 12;
      else if (pathSegmentMatch(lowerPath, term)) score += 8;
    }

    const fnNames = fnsByFile.get(file.path);
    if (fnNames) {
      for (const fnName of fnNames) {
        if (exactTerms.some((t) => fnName === t || (t.length >= 3 && fnName.includes(t)))) {
          score += 18;
        } else if (expandedTerms.some((t) => t.length >= 4 && fnName.includes(t))) {
          score += 8;
        }
      }
    }

    if (wantsEntryPoint) {
      if (ENTRY_FILE_PATTERNS.some((re) => re.test(lowerPath))) score += 16;
      if (/(^|\/)(compiler|library|cmd|pkg|src|internal|app|server|core)\//i.test(lowerPath)) {
        score += 6;
      }
      if (/^(lib|mod|main|index)\.(rs|go|ts|tsx|js|py|c|cpp)$/i.test(lowerName)) {
        score += 8;
      }
    }

    if (options.activeFilePath && file.path === options.activeFilePath) {
      score += 5;
    }

    // Prefer real source code files over docs/manifests/tests on ties
    if (/\.(json|lock|yaml|yml|toml|txt|md)$/i.test(lowerName) && !exactTerms.some((t) => lowerName.includes(t))) {
      score *= 0.65;
    }
    if (!wantsTests && TEST_FILE_PATTERN.test(lowerPath)) {
      score *= 0.25;
    }

    // Prefer shallower, core files when scores tie
    if (score > 0) {
      const depth = lowerPath.split('/').length;
      score += Math.max(0, 6 - depth) * 0.5;
      scored.push({ path: file.path, score });
    }
  }

  if (scored.length === 0) {
    return files
      .filter((f) => !TEST_FILE_PATTERN.test(f.path.toLowerCase()))
      .slice(0, maxCandidates)
      .map((f) => f.path);
  }

  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return scored.slice(0, maxCandidates).map((s) => s.path);
}
