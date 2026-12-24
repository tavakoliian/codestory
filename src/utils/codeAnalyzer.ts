import type { CodeFile, CollectedFunction, DetectedFunction } from '../types';

const CONTROL_KEYWORDS = new Set([
  'if',
  'else',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'new',
  'typeof',
  'instanceof',
  'await',
  'throw',
  'case',
  'do',
  'try',
  'finally',
  'class',
  'interface',
  'type',
  'import',
  'export',
  'from',
  'def',
  'elif',
  'except',
  'with',
  'yield',
  'lambda',
  'print',
  'len',
  'range',
  'str',
  'int',
  'float',
  'bool',
  'list',
  'dict',
  'set',
  'tuple',
  'sum',
  'min',
  'max',
  'sorted',
  'round',
  'enumerate',
  'zip',
  'map',
  'filter',
  'reduce',
  'console',
  'Math',
  'JSON',
  'Object',
  'Array',
  'String',
  'Number',
  'Boolean',
  'Promise',
  'Date',
  'Error',
  'parseInt',
  'parseFloat',
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'super',
  'this',
  'self',
  'require',
  'fetch',
]);

function extractCalledIdentifiers(code: string, ownName: string): string[] {
  const withoutComments = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/#[^\n]*/g, '')
    .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '');

  const calls = new Set<string>();
  const callRegex = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let match: RegExpExecArray | null;

  while ((match = callRegex.exec(withoutComments)) !== null) {
    const ident = match[1];
    if (ident === ownName) continue;
    if (CONTROL_KEYWORDS.has(ident)) continue;
    calls.add(ident);
  }

  return Array.from(calls);
}

function findBraceEndLine(lines: string[], startIndex: number): number {
  let depth = 0;
  let sawOpenBrace = false;

  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i].replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '').replace(/\/\/[^\n]*/g, '');
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === '{') {
        depth++;
        sawOpenBrace = true;
      } else if (ch === '}') {
        depth--;
        if (sawOpenBrace && depth === 0) {
          return i;
        }
      }
    }
    if (!sawOpenBrace && i > startIndex + 3) {
      return i;
    }
  }

  return Math.min(lines.length - 1, startIndex + 40);
}

function findPythonEndLine(lines: string[], startIndex: number): number {
  const defLine = lines[startIndex];
  const baseIndent = defLine.match(/^(\s*)/)?.[1].length ?? 0;
  let lastContentLine = startIndex;

  for (let i = startIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
    if (indent <= baseIndent) {
      break;
    }
    lastContentLine = i;
  }

  return lastContentLine;
}

export function detectFunctionsInFile(file: CodeFile): DetectedFunction[] {
  const lang = file.language;
  if (['json', 'markdown', 'css', 'html', 'yaml', 'plaintext', 'sql'].includes(lang)) {
    return [];
  }

  const lines = file.content.split('\n');
  const detected: DetectedFunction[] = [];
  const seenLines = new Set<number>();

  const pushFunction = (name: string, startIdx: number, endIdx: number, params: string, signature: string) => {
    const startLine = startIdx + 1;
    if (seenLines.has(startLine)) return;
    if (CONTROL_KEYWORDS.has(name)) return;
    seenLines.add(startLine);

    const endLine = Math.max(startLine, endIdx + 1);
    const code = lines.slice(startIdx, endIdx + 1).join('\n');

    detected.push({
      id: `${file.path}::${name}@${startLine}`,
      name,
      filePath: file.path,
      language: lang,
      startLine,
      endLine,
      params: params.trim(),
      signature: signature.trim(),
      code,
      calledIdentifiers: extractCalledIdentifiers(code, name),
    });
  };

  if (lang === 'python') {
    const pyDef = /^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)/;
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(pyDef);
      if (!match) continue;
      const endIdx = findPythonEndLine(lines, i);
      pushFunction(match[1], i, endIdx, match[2], lines[i]);
    }
    return detected;
  }

  if (lang === 'go') {
    const goFunc = /^\s*func\s+(?:\([^)]*\)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)/;
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(goFunc);
      if (!match) continue;
      const endIdx = findBraceEndLine(lines, i);
      pushFunction(match[1], i, endIdx, match[2], lines[i]);
    }
    return detected;
  }

  if (lang === 'rust') {
    const rsFunc = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>]*>)?\s*\(([^)]*)/;
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(rsFunc);
      if (!match) continue;
      const endIdx = findBraceEndLine(lines, i);
      pushFunction(match[1], i, endIdx, match[2], lines[i]);
    }
    return detected;
  }

  // JS / TS / TSX / JSX / Java / C# / C / C++ / PHP / Kotlin
  const jsFuncDecl = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)/;
  const jsArrowDecl = /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\(([^)]*)\)|([A-Za-z_$][A-Za-z0-9_$]*))\s*(?::\s*[^=]+)?=>/;
  const classMethodDecl =
    /^\s*(?:(?:public|private|protected|static|readonly|async|override|virtual|final)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)\s*(?::\s*[^{;=]+)?\s*\{/;
  const typedCFuncDecl =
    /^\s*(?:(?:public|private|protected|static|async|virtual|final|inline|const)\s+)*[A-Za-z_][A-Za-z0-9_<>\[\]*&]*\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?:const)?\s*\{/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue;

    let match = line.match(jsFuncDecl);
    if (match) {
      const endIdx = findBraceEndLine(lines, i);
      pushFunction(match[1], i, endIdx, match[2], line);
      continue;
    }

    match = line.match(jsArrowDecl);
    if (match) {
      const endIdx = findBraceEndLine(lines, i);
      pushFunction(match[1], i, endIdx, match[2] ?? match[3] ?? '', line);
      continue;
    }

    if (['typescript', 'tsx', 'javascript', 'jsx', 'php'].includes(lang)) {
      match = line.match(classMethodDecl);
      if (match && !trimmed.startsWith('return ') && !trimmed.includes('= function')) {
        const name = match[1];
        if (!CONTROL_KEYWORDS.has(name) && name !== 'constructor') {
          const endIdx = findBraceEndLine(lines, i);
          pushFunction(name, i, endIdx, match[2], line);
          continue;
        }
      }
    } else {
      match = line.match(typedCFuncDecl);
      if (match && !CONTROL_KEYWORDS.has(match[1])) {
        const endIdx = findBraceEndLine(lines, i);
        pushFunction(match[1], i, endIdx, match[2], line);
      }
    }
  }

  return detected;
}

export function detectAllFunctions(files: CodeFile[]): DetectedFunction[] {
  const all: DetectedFunction[] = [];
  for (const file of files) {
    all.push(...detectFunctionsInFile(file));
  }
  return all;
}

export function collectCallTree(
  entryFn: DetectedFunction,
  allFunctions: DetectedFunction[],
  options: { maxDepth?: number; maxFunctions?: number } = {}
): CollectedFunction[] {
  const maxDepth = options.maxDepth ?? 4;
  const maxFunctions = options.maxFunctions ?? 14;

  const byName = new Map<string, DetectedFunction[]>();
  for (const fn of allFunctions) {
    const existing = byName.get(fn.name) || [];
    existing.push(fn);
    byName.set(fn.name, existing);
  }

  const visited = new Set<string>();
  const collected: CollectedFunction[] = [];

  const visit = (fn: DetectedFunction, depth: number) => {
    if (visited.has(fn.id) || collected.length >= maxFunctions || depth > maxDepth) {
      return;
    }
    visited.add(fn.id);
    collected.push({
      name: fn.name,
      filePath: fn.filePath,
      startLine: fn.startLine,
      endLine: fn.endLine,
      depth,
      code: fn.code,
    });

    if (depth === maxDepth) return;

    for (const calleeName of fn.calledIdentifiers) {
      const candidates = byName.get(calleeName);
      if (!candidates || candidates.length === 0) continue;
      // Prefer a function defined in the same file first, otherwise the first match
      const sameFile = candidates.find((c) => c.filePath === fn.filePath);
      const target = sameFile || candidates[0];
      visit(target, depth + 1);
    }
  };

  visit(entryFn, 0);
  return collected;
}
