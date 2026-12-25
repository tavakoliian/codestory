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
  'find', 'tell', 'explain', 'file', 'files', 'code', 'project', 'repo',
  'repository', 'source', 'function', 'functions', 'method', 'methods',
  'class', 'classes', 'struct', 'line', 'lines', 'are', 'be', 'by', 'as',
  'we', 'you', 'they', 'have', 'has', 'had', 'not', 'no', 'yes', 'all',
  'handle', 'handles', 'handled', 'handling', 'implemented', 'implement',
  'used', 'use', 'using', 'work', 'works', 'working', 'defined', 'define',
]);

const PERSIAN_STOPWORDS = new Set([
  'در', 'از', 'به', 'با', 'که', 'این', 'آن', 'را', 'و', 'یا', 'است', 'هست',
  'شود', 'می', 'میشه', 'میشود', 'کجا', 'کجاست', 'چی', 'چیه', 'چیست', 'کدام',
  'کدوم', 'چطور', 'چگونه', 'چرا', 'برای', 'روی', 'توی', 'تو', 'داخل', 'من',
  'ما', 'شما', 'اون', 'اینجا', 'آنجا', 'بگو', 'نشان', 'نشون', 'بده', 'پیدا',
  'کن', 'توضیح', 'فایل', 'فایلها', 'کد', 'سورس', 'پروژه', 'تابع', 'توابع',
  'متد', 'خط', 'ها', 'های', 'یک', 'یه', 'چه', 'همه', 'فقط', 'دارد', 'داره',
  'بود', 'شد', 'باید', 'آیا', 'واقع', 'موقعی', 'وقتی', 'زمان', 'اگر', 'تا',
  'هم', 'مثل', 'یعنی', 'انجام', 'کار', 'میکند', 'میکنه', 'هستند', 'استفاده',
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
    keywords: ['container', 'containers', 'docker', 'compose', 'service', 'services', 'image', 'runtime', 'daemon', 'moby'],
  },
  {
    triggers: ['شبکه', 'پورت', 'اتصال', 'درخواست', 'ای پی آی', 'api', 'مسیر', 'روت', 'روتر', 'میدلور', 'میدل‌ور'],
    keywords: ['network', 'net', 'port', 'connect', 'http', 'request', 'client', 'server', 'route', 'router', 'handler', 'endpoint', 'api', 'socket', 'middleware'],
  },
  {
    triggers: ['والیوم', 'دیتابیس', 'ذخیره', 'کش', 'حافظه', 'دیسک', 'کوئری', 'اسکیما', 'مایگریشن'],
    keywords: ['volume', 'mount', 'storage', 'store', 'db', 'database', 'sql', 'query', 'save', 'write', 'read', 'cache', 'persist', 'schema', 'migration'],
  },
  {
    triggers: ['تنظیمات', 'کانفیگ', 'پیکربندی', 'متغیر', 'محیط'],
    keywords: ['config', 'configuration', 'cfg', 'env', 'environment', 'settings', 'options', 'opts', 'flag', 'flags', 'yaml', 'toml', 'load'],
  },
  {
    triggers: ['احراز', 'هویت', 'ورود', 'لاگین', 'توکن', 'دسترسی', 'مجوز', 'امنیت'],
    keywords: ['auth', 'authenticate', 'authorization', 'login', 'signin', 'token', 'jwt', 'session', 'permission', 'role', 'middleware', 'verify'],
  },
  {
    triggers: ['خطا', 'ارور', 'استثنا', 'مشکل', 'لاگ', 'دیباگ', 'تلاش'],
    keywords: ['error', 'err', 'errors', 'exception', 'catch', 'diagnostic', 'fail', 'retry', 'log', 'logger', 'warn', 'debug'],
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
    triggers: ['لکسر', 'لکس', 'توکنایزر', 'توکن'],
    keywords: ['lexer', 'lex', 'tokenize', 'tokenizer', 'token', 'scanner', 'cursor'],
  },
  {
    triggers: ['پارسر', 'پارس', 'تحلیلگر', 'گرامر', 'درخت نحو'],
    keywords: ['parser', 'parse', 'ast', 'syntax', 'grammar', 'tokenstream'],
  },
  {
    triggers: ['کامپایلر', 'کامپایل', 'تایپ چک', 'بارو چک', 'بررسی قرض'],
    keywords: ['compiler', 'rustc', 'compile', 'typeck', 'borrowck', 'hir', 'mir', 'codegen'],
  },
  {
    triggers: ['صف', 'ورکر', 'زمانبندی', 'ترد', 'همزمانی', 'اسینک'],
    keywords: ['queue', 'worker', 'job', 'task', 'schedule', 'scheduler', 'thread', 'async', 'spawn', 'pool'],
  },
  {
    triggers: ['رندر', 'صفحه', 'کامپوننت', 'رابط', 'قالب'],
    keywords: ['render', 'component', 'view', 'template', 'layout', 'ui', 'widget', 'page'],
  },
  {
    triggers: ['استریم', 'وب هوک', 'وب‌هوک', 'رویداد', 'سوکت'],
    keywords: ['stream', 'webhook', 'event', 'emit', 'listener', 'socket', 'ws', 'websocket', 'sse'],
  },
  {
    triggers: ['تست', 'آزمون', 'اعتبارسنجی'],
    keywords: ['test', 'spec', 'verify', 'validate', 'check', 'assert', 'mock'],
  },
  {
    triggers: ['معماری', 'ساختار', 'پوشه', 'دایرکتوری', 'ماژول', 'جریان', 'فلو'],
    keywords: ['main', 'index', 'app', 'server', 'cmd', 'pkg', 'internal', 'src', 'core', 'service', 'lib', 'readme'],
  },
];

// Concept keywords that are super generic across repos get slightly lower IDF/base weight
const GENERIC_EXPANSION_WORDS = new Set([
  'new', 'init', 'run', 'up', 'start', 'make', 'read', 'write', 'save', 'load',
  'check', 'get', 'set', 'err', 'error', 'log', 'cmd', 'src', 'lib', 'app',
  'file', 'code', 'core', 'data', 'util', 'utils', 'helper', 'common', 'base',
]);

const ENTRY_POINT_INTENT_KEYWORDS = new Set([
  'main', 'entry', 'entrypoint', 'start', 'init', 'boot', 'bootstrap', 'cmd', 'cli', 'up', 'run',
]);

const ENTRY_FILE_PATTERNS = [
  /(^|\/)cmd\/[^/]+\/(main|up|create|start|run)\.(go|ts|js|py|rs)$/i,
  /(^|\/)cmd\/(main|up|create|start|run)\.(go|ts|js|py|rs)$/i,
  /(^|\/)(main|index|app|server|cli|entry|entrypoint|bootstrap|manage|wsgi|asgi|program|application)\.(ts|tsx|js|jsx|mjs|go|py|rs|java|kt|cs|rb|php|c|cc|cpp|swift)$/i,
  /(^|\/)(lib|mod|__init__)\.(rs|py)$/i,
  /(^|\/)src\/bin\/[^/]+\.rs$/i,
  /(^|\/)pkg\/[^/]+\/(up|create|start|run|build|service|compose)\.(go|ts|js|py|rs)$/i,
  /(^|\/)(readme|architecture)(\.md)?$/i,
];

const CORE_DIR_PATTERN =
  /(^|\/)(compiler|library|cmd|pkg|internal|src|app|server|lib|core|api|services?|modules?|crates?|packages?)\//i;

const TEST_FILE_PATTERN =
  /(^|\/)(__tests__|tests?|spec|e2e|benches?|examples?|fixtures?|mocks?|ui-fulldeps|run-make)(\/|$)|(\.|_)(test|spec)\.[a-z0-9]+$|(^|\/)tests?\.(rs|py|ts|tsx|js|jsx|go|c|cc|cpp|java|rb|php)$/i;

const DOC_OR_CONFIG_EXT_PATTERN = /\.(json|lock|yaml|yml|toml|txt|md|rst|ini|cfg)$/i;
const DOC_PROSE_PATTERN = /\.(md|rst|txt)$/i;
const TEMPLATE_OR_DOTDIR_PATTERN = /(^|\/)\.github\/|issue_template|pull_request_template/i;

const FUNCTION_DEF_LINE_PATTERN =
  /^\s*(?:export\s+)?(?:default\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(?:const\s+)?(?:static\s+)?(?:fn|func|function|def|class|struct|enum|trait|impl|interface|type)\s+[A-Za-z_]/;

const COMMENT_OR_IMPORT_LINE_PATTERN =
  /^\s*(?:\/\/|\/\*|\*|#|import\s|export\s+\*|use\s|from\s+\S+\s+import|package\s|#include\s)/;

function normalizePersian(input: string): string {
  return input
    .toLowerCase()
    .replace(/\u200c/g, ' ') // Persian ZWNJ → space
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .trim();
}

/**
 * Splits CamelCase, PascalCase, snake_case, kebab-case, dot.case, and path segments
 * while preserving original case boundaries BEFORE lowercasing.
 */
function splitIdentifierWords(raw: string): string[] {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-./\\:()[\]{}]+/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

const ALLOWED_PREFIX_SUFFIXES = /^(s|es|ed|ing|er|ers|or|ors|ion|ions|ive|al|ly|ment|ize|izer|izing|ized|e|en|ure|ured|uring|uration|ity|ies|ied|ck|cfg)$/;

/**
 * Matches a query term against tokenized identifier words of a path/filename/function.
 * Eliminates false-positive mid-word matches ("port" in "export"/"report") and false
 * prefix matches ("port" in "portable") while keeping true stems ("parse"↔"parser",
 * "config"↔"configuration", "borrow"↔"borrowck", "container"↔"containers").
 */
function matchTermInTokens(tokens: string[], lowerFull: string, term: string): number {
  if (!term || term.length < 2) return 0;

  if (term.includes('/') || term.includes('.')) {
    return lowerFull.includes(term) ? 1.0 : 0;
  }

  let best = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === term) return 1.0;

    if (term.length >= 3 && tok.length >= 4) {
      if (tok.startsWith(term)) {
        const tail = tok.slice(term.length);
        if (ALLOWED_PREFIX_SUFFIXES.test(tail) || (term.length >= 6 && tail.length <= 5)) {
          best = Math.max(best, 0.82);
        }
      } else if (term.startsWith(tok) && tok.length >= 4) {
        const tail = term.slice(tok.length);
        if (ALLOWED_PREFIX_SUFFIXES.test(tail) || (tok.length >= 6 && tail.length <= 5)) {
          best = Math.max(best, 0.78);
        }
      } else if (term.length >= 6 && tok.includes(term)) {
        best = Math.max(best, 0.55);
      } else if (
        (term === 'check' || term === 'checker') &&
        tok.length >= 6 &&
        tok.endsWith('ck')
      ) {
        // Common compiler abbreviations like borrowck, typeck
        best = Math.max(best, 0.72);
      }
    }
  }

  if (best === 0 && term.length >= 7 && lowerFull.includes(term)) {
    return 0.6;
  }

  return best;
}

/**
 * Lightweight boundary-aware line match count (prevents "port" matching "import"/"export").
 */
function countBoundaryMatches(haystack: string, term: string, cap = 6): number {
  if (!term || term.length < 2) return 0;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern =
    term.length <= 5
      ? new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'g')
      : new RegExp(escaped, 'g');
  let count = 0;
  while (count < cap && pattern.exec(haystack) !== null) count++;
  return count;
}

export function extractQueryTerms(question: string): {
  exactTerms: string[];
  expandedTerms: string[];
  wantsEntryPoint: boolean;
  wantsTests: boolean;
} {
  // Split using ORIGINAL case first so CamelCase/PascalCase identifiers like RawStrError split accurately!
  const originalTokens = question
    .replace(/\u200c/g, ' ')
    .split(/[^\p{L}\p{N}_./-]+/u)
    .filter(Boolean);
  const normalized = normalizePersian(question);

  const exactSet = new Set<string>();
  const expandedSet = new Set<string>();
  let wantsEntryPoint = false;
  let wantsTests = false;

  for (const rawOrig of originalTokens) {
    const rawLower = normalizePersian(rawOrig);
    if (PERSIAN_STOPWORDS.has(rawLower) || ENGLISH_STOPWORDS.has(rawLower)) continue;
    if (rawLower.length < 2) continue;

    if (/^[A-Za-z0-9_./-]+$/.test(rawOrig)) {
      exactSet.add(rawLower);
      // Split CamelCase / snake_case / path segments from original casing
      for (const sub of splitIdentifierWords(rawOrig)) {
        if (!ENGLISH_STOPWORDS.has(sub)) {
          exactSet.add(sub);
        }
      }
      if (ENTRY_POINT_INTENT_KEYWORDS.has(rawLower)) wantsEntryPoint = true;
      if (rawLower === 'test' || rawLower === 'tests' || rawLower === 'spec') wantsTests = true;
    } else {
      expandedSet.add(rawLower);
    }
  }

  for (const rule of PERSIAN_CONCEPT_EXPANSIONS) {
    const matched = rule.triggers.some((trigger) => normalized.includes(normalizePersian(trigger)));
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

/**
 * Computes BM25-style Inverse Document Frequency weights for query terms using all repo file paths.
 * Runs in milliseconds even on 60,000+ file repositories (zero file contents touched).
 */
function computePathTermIdf(files: CodeFile[], terms: string[]): Map<string, number> {
  const idfMap = new Map<string, number>();
  const total = Math.max(1, files.length);
  const sampleStep = files.length > 15000 ? Math.ceil(files.length / 15000) : 1;
  const sampledCount = Math.ceil(files.length / sampleStep);

  for (const term of terms) {
    if (term.length < 2) {
      idfMap.set(term, 0.5);
      continue;
    }
    let df = 0;
    for (let i = 0; i < files.length; i += sampleStep) {
      if (files[i].path.toLowerCase().includes(term)) {
        df++;
      }
    }
    // Smooth IDF clamped to [0.55, 2.6]
    const rawIdf = Math.log(1 + (sampledCount - df + 0.5) / (df + 0.5));
    const scale = total < 12 ? 1.0 : Math.min(2.6, Math.max(0.55, rawIdf / 2.2));
    idfMap.set(term, GENERIC_EXPANSION_WORDS.has(term) ? scale * 0.65 : scale);
  }
  return idfMap;
}

/**
 * Selects the highest-value, non-overlapping excerpt windows across the ENTIRE file
 * (never letting import/license comments at the top starve the actual function body!).
 */
function buildNumberedContent(
  content: string,
  rankedLineCandidates: Array<{ line: number; weight: number }>,
  maxFileChars: number
): { numberedContent: string; isExcerpt: boolean } {
  const lines = content.split('\n');
  const fullFormatted = lines.map((line, i) => `${i + 1}: ${line}`).join('\n');
  if (fullFormatted.length <= maxFileChars) {
    return { numberedContent: fullFormatted, isExcerpt: false };
  }

  // Deduplicate & suppress lines too close to a higher-priority already-selected peak
  const sortedCandidates = [...rankedLineCandidates]
    .filter((c) => c.line >= 1 && c.line <= lines.length)
    .sort((a, b) => b.weight - a.weight || a.line - b.line);

  const peaks: number[] = [];
  for (const c of sortedCandidates) {
    if (peaks.every((p) => Math.abs(p - c.line) > 12)) {
      peaks.push(c.line);
      if (peaks.length >= 10) break;
    }
  }

  const headerRange: [number, number] = [1, Math.min(lines.length, peaks.length > 0 ? 16 : 45)];
  const headerBudget = peaks.length > 0 ? Math.min(620, Math.floor(maxFileChars * 0.22)) : maxFileChars;

  const estimateRangeChars = ([s, e]: [number, number]): number => {
    let total = 0;
    for (let ln = s; ln <= e; ln++) total += `${ln}: ${lines[ln - 1]}`.length + 1;
    return total;
  };

  const reservedHeader = Math.min(headerBudget, estimateRangeChars(headerRange));
  const matchBudget = Math.max(400, maxFileChars - reservedHeader - 80);

  const selectedRanges: Array<[number, number]> = [];
  let usedChars = 0;

  // Allocate budget to highest-scoring peaks FIRST (even if near line 1,000!)
  for (const ln of peaks) {
    const start = Math.max(1, ln - 8);
    const end = Math.min(lines.length, ln + 26);
    const cost = estimateRangeChars([start, end]);
    if (usedChars + cost <= matchBudget) {
      selectedRanges.push([start, end]);
      usedChars += cost;
    } else {
      const remaining = matchBudget - usedChars;
      if (remaining > 180) {
        let localChars = 0;
        let lastFit = start - 1;
        for (let cur = start; cur <= end; cur++) {
          const rowLen = `${cur}: ${lines[cur - 1]}`.length + 1;
          if (localChars + rowLen > remaining) break;
          localChars += rowLen;
          lastFit = cur;
        }
        if (lastFit >= start) {
          selectedRanges.push([start, lastFit]);
          usedChars += localChars;
        }
      }
      break;
    }
  }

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

/**
 * Builds a QUESTION-AWARE compact repository file map so Gemini always sees the most
 * relevant paths even inside a 60,000-file monorepo (plus top core/entry files).
 */
function buildCompactRepoMap(
  files: CodeFile[],
  maxEntries: number,
  priorityPaths: string[] = []
): string {
  const included = new Set<string>();
  const shown: string[] = [];

  for (const p of priorityPaths) {
    if (shown.length >= Math.min(maxEntries, 150)) break;
    if (!included.has(p)) {
      included.add(p);
      shown.push(p);
    }
  }

  if (shown.length < maxEntries) {
    const remaining = maxEntries - shown.length;
    // Fast single pass without sorting all 60,000 entries if huge
    const scoredCore: Array<{ path: string; priority: number }> = [];
    for (const file of files) {
      if (included.has(file.path)) continue;
      const lower = file.path.toLowerCase();
      if (files.length > 5000 && TEST_FILE_PATTERN.test(lower)) continue;

      let priority = 0;
      if (TEST_FILE_PATTERN.test(lower)) priority -= 30;
      if (CORE_DIR_PATTERN.test(lower)) priority += 20;
      if (ENTRY_FILE_PATTERNS.some((re) => re.test(lower))) priority += 30;
      const depth = lower.split('/').length;
      priority -= depth * 2;
      if (files.length <= 5000 || priority >= 10) {
        scoredCore.push({ path: file.path, priority });
      }
    }
    scoredCore.sort((a, b) => b.priority - a.priority || a.path.localeCompare(b.path));
    for (const item of scoredCore.slice(0, remaining)) {
      included.add(item.path);
      shown.push(item.path);
    }
  }

  const remainder = files.length - shown.length;
  return remainder > 0
    ? `${shown.join('\n')}\n... (+${remainder.toLocaleString()} more files)`
    : shown.join('\n');
}

/**
 * Scores every line of a large file to find the best excerpt peaks across the whole file.
 */
function findRankedLineCandidates(
  lines: string[],
  fileFns: DetectedFunction[],
  exactTerms: string[],
  expandedTerms: string[],
  idfMap: Map<string, number>
): Array<{ line: number; weight: number }> {
  const candidates: Array<{ line: number; weight: number }> = [];

  for (const fn of fileFns) {
    const fnLower = fn.name.toLowerCase();
    const fnTokens = splitIdentifierWords(fn.name);
    let weight = 0;
    for (const term of exactTerms) {
      const m = matchTermInTokens(fnTokens, fnLower, term);
      if (m > 0) weight += 28 * m * (idfMap.get(term) ?? 1);
    }
    if (weight === 0) {
      for (const term of expandedTerms) {
        if (exactTerms.includes(term)) continue;
        const m = matchTermInTokens(fnTokens, fnLower, term);
        if (m > 0) weight += 12 * m * (idfMap.get(term) ?? 0.8);
      }
    }
    if (weight > 0) {
      candidates.push({ line: fn.startLine, weight: weight + 10 });
    }
  }

  const scanTerms = exactTerms.length > 0 ? exactTerms : expandedTerms.slice(0, 8);
  const compiledScan = scanTerms
    .filter((t) => t.length >= 2)
    .map((term) => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return {
        term,
        idf: idfMap.get(term) ?? 1,
        re:
          term.length <= 5
            ? new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`)
            : new RegExp(escaped),
      };
    });

  if (compiledScan.length > 0) {
    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      if (!rawLine || rawLine.length > 400) continue;
      const lower = rawLine.toLowerCase();
      let lineScore = 0;
      let distinctHits = 0;

      for (const entry of compiledScan) {
        if (entry.re.test(lower)) {
          distinctHits++;
          lineScore += 6 * entry.idf;
        }
      }
      if (distinctHits === 0) continue;
      if (distinctHits >= 2) lineScore += distinctHits * 4;
      if (FUNCTION_DEF_LINE_PATTERN.test(rawLine)) lineScore += 14;
      if (COMMENT_OR_IMPORT_LINE_PATTERN.test(rawLine)) lineScore *= 0.35;

      candidates.push({ line: i + 1, weight: lineScore });
    }
  }

  return candidates;
}

/**
 * Ultra-fast path, identifier & IDF ranker designed for 50,000+ file lazy repositories.
 * Runs purely on paths and already-loaded functions without downloading file contents first!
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
  const allTerms = Array.from(new Set([...exactTerms, ...expandedTerms]));
  const idfMap = computePathTermIdf(files, allTerms);

  const fnsByFile = new Map<string, string[]>();
  for (const fn of allFunctions) {
    const arr = fnsByFile.get(fn.filePath) || [];
    arr.push(fn.name);
    fnsByFile.set(fn.filePath, arr);
  }

  const lowerQ = normalizePersian(question);
  const wantsDocs =
    /\b(doc|docs|readme|guide|changelog|license|contributing)\b/i.test(lowerQ) ||
    lowerQ.includes('مستندات') ||
    lowerQ.includes('راهنما');

  // Pre-compute fast substring probes so 95%+ non-matching files in 60k-file repos skip regex tokenization!
  const probeTerms = allTerms.filter((t) => t.length >= 2);
  const hasCkQuery = exactTerms.includes('check') || exactTerms.includes('checker');

  const scored: Array<{ path: string; score: number }> = [];
  for (const file of files) {
    const lowerPath = file.path.toLowerCase();
    const fnNames = fnsByFile.get(file.path);
    const isActive = options.activeFilePath && file.path === options.activeFilePath;

    let maybeMatches = Boolean(isActive || fnNames);
    if (!maybeMatches && wantsEntryPoint && ENTRY_FILE_PATTERNS.some((re) => re.test(lowerPath))) {
      maybeMatches = true;
    }
    if (!maybeMatches) {
      for (let i = 0; i < probeTerms.length; i++) {
        if (lowerPath.includes(probeTerms[i])) {
          maybeMatches = true;
          break;
        }
      }
    }
    if (!maybeMatches && hasCkQuery && lowerPath.includes('ck')) {
      maybeMatches = true;
    }
    if (!maybeMatches) continue;

    const lowerName = file.name.toLowerCase();
    const nameTokens = splitIdentifierWords(file.name);
    const pathTokens = splitIdentifierWords(file.path);

    let score = 0;
    let exactCoverage = 0;
    let expandedCoverage = 0;

    for (const term of exactTerms) {
      const idf = idfMap.get(term) ?? 1;
      const nameHit = matchTermInTokens(nameTokens, lowerName, term);
      const pathHit = nameHit > 0 ? 0 : matchTermInTokens(pathTokens, lowerPath, term);
      if (nameHit > 0) {
        score += 30 * nameHit * idf;
        exactCoverage++;
      } else if (pathHit > 0) {
        score += 18 * pathHit * idf;
        exactCoverage++;
      }
    }

    for (const term of expandedTerms) {
      if (exactTerms.includes(term)) continue;
      const idf = idfMap.get(term) ?? 0.8;
      const nameHit = matchTermInTokens(nameTokens, lowerName, term);
      const pathHit = nameHit > 0 ? 0 : matchTermInTokens(pathTokens, lowerPath, term);
      if (nameHit > 0) {
        score += 13 * nameHit * idf;
        expandedCoverage++;
      } else if (pathHit > 0) {
        score += 8 * pathHit * idf;
        expandedCoverage++;
      }
    }

    // Check functions already loaded in memory (huge precision boost when user opens/loads a file)
    if (fnNames) {
      let fnBonus = 0;
      for (const rawFn of fnNames) {
        const fnLower = rawFn.toLowerCase();
        const fnTokens = splitIdentifierWords(rawFn);
        for (const t of exactTerms) {
          const hit = matchTermInTokens(fnTokens, fnLower, t);
          if (hit > 0) {
            fnBonus += 20 * hit * (idfMap.get(t) ?? 1);
            exactCoverage++;
            break;
          }
        }
        for (const t of expandedTerms) {
          if (exactTerms.includes(t)) continue;
          const hit = matchTermInTokens(fnTokens, fnLower, t);
          if (hit > 0) {
            fnBonus += 7 * hit * (idfMap.get(t) ?? 0.8);
            break;
          }
        }
      }
      score += Math.min(60, fnBonus);
    }

    // Multi-term coverage bonus: matching 3 distinct terms beats hitting 1 generic term!
    if (exactCoverage >= 2) {
      score += exactCoverage * 10;
    }
    if (expandedCoverage >= 2) {
      score += Math.min(18, expandedCoverage * 4);
    }

    if (wantsEntryPoint) {
      if (ENTRY_FILE_PATTERNS.some((re) => re.test(lowerPath))) score += 14;
      if (CORE_DIR_PATTERN.test(lowerPath)) score += 5;
      if (/^(lib|mod|main|index)\.(rs|go|ts|tsx|js|py|c|cpp)$/i.test(lowerName)) score += 8;
    }

    if (isActive) {
      score += 5;
    }

    if (TEMPLATE_OR_DOTDIR_PATTERN.test(lowerPath) && !exactTerms.includes('github')) {
      score *= 0.25;
    }
    if (!wantsDocs && DOC_PROSE_PATTERN.test(lowerName)) {
      score *= 0.35;
    } else if (
      DOC_OR_CONFIG_EXT_PATTERN.test(lowerName) &&
      !exactTerms.some((t) => lowerName.includes(t))
    ) {
      score *= 0.65;
    }
    if (!wantsTests && TEST_FILE_PATTERN.test(lowerPath)) {
      score *= 0.12;
    }

    if (score > 0) {
      const depth = lowerPath.split('/').length;
      score += Math.max(0, 6 - depth) * 0.45;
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

/**
 * Lightweight 1-hop local import/module resolver for lazy repositories.
 * Parses `mod foo;`, `from .foo import`, `import ... from './foo'`, `require('./foo')`, `#include "foo.h"`
 * from top loaded files and returns matching unloaded workspace file paths (zero REST API quota!).
 */
export function extractLocalImportCandidates(
  seedFiles: CodeFile[],
  allWorkspaceFiles: CodeFile[],
  maxExtras = 6
): string[] {
  if (seedFiles.length === 0 || allWorkspaceFiles.length === 0 || maxExtras <= 0) return [];

  const fileLookup = new Map<string, CodeFile>();
  for (const f of allWorkspaceFiles) {
    fileLookup.set(f.path, f);
  }

  const extras: string[] = [];
  const seen = new Set<string>();

  const tryAdd = (candidatePath: string) => {
    if (extras.length >= maxExtras || seen.has(candidatePath)) return;
    const normalized = candidatePath
      .split('/')
      .reduce<string[]>((acc, seg) => {
        if (!seg || seg === '.') return acc;
        if (seg === '..') {
          acc.pop();
          return acc;
        }
        acc.push(seg);
        return acc;
      }, [])
      .join('/');
    const match = fileLookup.get(normalized);
    if (match && match.isLoaded === false) {
      seen.add(normalized);
      extras.push(normalized);
    }
  };

  for (const file of seedFiles.slice(0, 4)) {
    if (!file.content) continue;
    const slash = file.path.lastIndexOf('/');
    const dir = slash === -1 ? '' : file.path.slice(0, slash);
    const prefix = dir ? `${dir}/` : '';
    const lang = file.language.toLowerCase();

    // Rust: `mod cursor;` or `pub mod parser;`
    if (lang === 'rust' || file.name.endsWith('.rs')) {
      const modRe = /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*;/gm;
      let m: RegExpExecArray | null;
      while ((m = modRe.exec(file.content)) !== null) {
        const modName = m[1];
        if (modName === 'tests' || modName === 'test') continue;
        tryAdd(`${prefix}${modName}.rs`);
        tryAdd(`${prefix}${modName}/mod.rs`);
      }
    }

    // JS/TS: `import ... from './foo'` / `require('./foo')`
    if (/(javascript|typescript)/i.test(lang) || /\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(file.name)) {
      const jsRe = /(?:from|require\()\s*['"](\.[^'"]+)['"]/g;
      let m: RegExpExecArray | null;
      while ((m = jsRe.exec(file.content)) !== null) {
        const rel = m[1];
        const base = `${prefix}${rel}`;
        for (const ext of ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js']) {
          tryAdd(`${base}${ext}`);
        }
      }
    }

    // Python: `from .cursor import ...`
    if (lang === 'python' || file.name.endsWith('.py')) {
      const pyRe = /^\s*from\s+\.([a-zA-Z0-9_.]+)\s+import/gm;
      let m: RegExpExecArray | null;
      while ((m = pyRe.exec(file.content)) !== null) {
        const modPath = m[1].replace(/\./g, '/');
        tryAdd(`${prefix}${modPath}.py`);
        tryAdd(`${prefix}${modPath}/__init__.py`);
      }
    }

    // C/C++: `#include "local.h"`
    if (/^(c|cpp|c\+\+)$/i.test(lang) || /\.(c|cc|cpp|h|hpp)$/i.test(file.name)) {
      const incRe = /^\s*#include\s+"([^"]+)"/gm;
      let m: RegExpExecArray | null;
      while ((m = incRe.exec(file.content)) !== null) {
        tryAdd(`${prefix}${m[1]}`);
      }
    }

    if (extras.length >= maxExtras) break;
  }

  return extras;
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

  if (files.length === 0) {
    return {
      repoMapText: '',
      selectedFiles: [],
      totalFiles: 0,
      fileLineCounts: {},
      expandedTerms: [],
    };
  }

  const { exactTerms, expandedTerms, wantsEntryPoint, wantsTests } = extractQueryTerms(question);
  const allTerms = Array.from(new Set([...exactTerms, ...expandedTerms]));
  const idfMap = computePathTermIdf(files, allTerms);

  // Build question-aware repo map priority list across ALL workspace paths (including lazy!)
  const rankedPathHints = rankCandidateFilePaths(question, files, allFunctions, {
    maxCandidates: Math.min(maxRepoMapEntries, 150),
    activeFilePath: options.activeFilePath,
  });
  const repoMapText = buildCompactRepoMap(files, maxRepoMapEntries, rankedPathHints);

  // Only inspect line counts for loaded files (skips empty lazy placeholders & avoids giant JSON payloads)
  const fileLineCounts: Record<string, number> = {};
  const loadedFiles: CodeFile[] = [];
  for (const file of files) {
    if (file.isLoaded === false || file.content.length === 0) continue;
    loadedFiles.push(file);
    fileLineCounts[file.path] = file.content.split('\n').length;
  }

  const fnsByFile = new Map<string, DetectedFunction[]>();
  for (const fn of allFunctions) {
    const list = fnsByFile.get(fn.filePath) || [];
    list.push(fn);
    fnsByFile.set(fn.filePath, list);
  }

  const scoredFiles = loadedFiles.map((file) => {
    const lowerPath = file.path.toLowerCase();
    const lowerName = file.name.toLowerCase();
    const lowerContent = file.content.toLowerCase();
    const nameTokens = splitIdentifierWords(file.name);
    const pathTokens = splitIdentifierWords(file.path);
    const fileFns = fnsByFile.get(file.path) || [];

    let score = 0;
    let exactTermsMatched = 0;
    const matchedFunctions = new Set<string>();
    const directLineCandidates: Array<{ line: number; weight: number }> = [];

    // Exact query terms (CamelCase/snake_case aware, boundary-safe, IDF-weighted)
    for (const term of exactTerms) {
      const idf = idfMap.get(term) ?? 1;
      let matchedThisTerm = false;

      const nameHit = matchTermInTokens(nameTokens, lowerName, term);
      const pathHit = nameHit > 0 ? 0 : matchTermInTokens(pathTokens, lowerPath, term);
      if (nameHit > 0) {
        score += 28 * nameHit * idf;
        matchedThisTerm = true;
      } else if (pathHit > 0) {
        score += 16 * pathHit * idf;
        matchedThisTerm = true;
      }

      for (const fn of fileFns) {
        const fnLower = fn.name.toLowerCase();
        const fnTokens = splitIdentifierWords(fn.name);
        const fnHit = matchTermInTokens(fnTokens, fnLower, term);
        if (fnHit > 0) {
          score += 24 * fnHit * idf;
          matchedFunctions.add(fn.name);
          directLineCandidates.push({ line: fn.startLine, weight: 40 * fnHit * idf });
          matchedThisTerm = true;
        }
      }

      const bodyHits = countBoundaryMatches(lowerContent, term, 6);
      if (bodyHits > 0) {
        score += bodyHits * 3.5 * idf;
        matchedThisTerm = true;
      }
      if (matchedThisTerm) exactTermsMatched++;
    }

    // Multi-term distinct coverage bonus (strong AND preference!)
    if (exactTermsMatched >= 2) {
      score += exactTermsMatched * 11;
    }

    // Persian-expanded concept terms (lower weight, boundary-safe, IDF-weighted)
    let expandedTermsMatched = 0;
    for (const term of expandedTerms) {
      if (exactTerms.includes(term)) continue;
      const idf = idfMap.get(term) ?? 0.8;
      let matchedThisTerm = false;

      const nameHit = matchTermInTokens(nameTokens, lowerName, term);
      const pathHit = nameHit > 0 ? 0 : matchTermInTokens(pathTokens, lowerPath, term);
      if (nameHit > 0) {
        score += 12 * nameHit * idf;
        matchedThisTerm = true;
      } else if (pathHit > 0) {
        score += 8 * pathHit * idf;
        matchedThisTerm = true;
      }

      for (const fn of fileFns) {
        const fnLower = fn.name.toLowerCase();
        const fnTokens = splitIdentifierWords(fn.name);
        const fnHit = matchTermInTokens(fnTokens, fnLower, term);
        if (fnHit > 0) {
          score += 9 * fnHit * idf;
          matchedFunctions.add(fn.name);
          directLineCandidates.push({ line: fn.startLine, weight: 22 * fnHit * idf });
          matchedThisTerm = true;
        }
      }

      const bodyHits = countBoundaryMatches(lowerContent, term, 4);
      if (bodyHits > 0) {
        score += bodyHits * 1.5 * idf;
        matchedThisTerm = true;
      }
      if (matchedThisTerm) expandedTermsMatched++;
    }

    if (expandedTermsMatched >= 2) {
      score += Math.min(18, expandedTermsMatched * 3);
    }

    // Entry-point boost when user asks where execution/feature starts
    if (wantsEntryPoint) {
      if (ENTRY_FILE_PATTERNS.some((re) => re.test(lowerPath))) score += 14;
      if (CORE_DIR_PATTERN.test(lowerPath)) score += 5;
      for (const fn of fileFns) {
        if (/^(main|up|create|start|run|execute|init|bootstrap)$/i.test(fn.name)) {
          score += 10;
          matchedFunctions.add(fn.name);
          directLineCandidates.push({ line: fn.startLine, weight: 24 });
        }
      }
    }

    if (options.activeFilePath && file.path === options.activeFilePath) {
      score += 4;
    }

    if (!wantsTests && TEST_FILE_PATTERN.test(lowerPath)) {
      score *= 0.3;
    }

    if (DOC_OR_CONFIG_EXT_PATTERN.test(lowerName) && !exactTerms.some((t) => lowerName.includes(t))) {
      score *= 0.7;
    }

    return {
      file,
      fileFns,
      score,
      matchedFunctions: Array.from(matchedFunctions).slice(0, 8),
      directLineCandidates,
    };
  });

  scoredFiles.sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path));

  const selectedFiles: RetrievedFileSnippet[] = [];
  let totalCharsUsed = 0;

  for (const item of scoredFiles) {
    if (selectedFiles.length >= maxFiles) break;
    if (item.score <= 0 && selectedFiles.length >= 3) break;

    const remainingBudget = maxTotalChars - totalCharsUsed;
    if (remainingBudget < 600) break;

    const budgetForFile = Math.min(maxFileChars, remainingBudget);
    const needsExcerpt = item.file.content.length > budgetForFile * 0.9;
    const rankedCandidates = needsExcerpt
      ? [
          ...item.directLineCandidates,
          ...findRankedLineCandidates(
            item.file.content.split('\n'),
            item.fileFns,
            exactTerms,
            expandedTerms,
            idfMap
          ),
        ]
      : item.directLineCandidates;

    const { numberedContent, isExcerpt } = buildNumberedContent(
      item.file.content,
      rankedCandidates,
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
