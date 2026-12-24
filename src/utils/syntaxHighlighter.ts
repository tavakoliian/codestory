export type TokenType =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'type'
  | 'function'
  | 'operator'
  | 'property'
  | 'punctuation';

export interface SyntaxToken {
  type: TokenType;
  value: string;
}

const JS_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'break',
  'continue',
  'default',
  'import',
  'export',
  'from',
  'as',
  'new',
  'class',
  'extends',
  'implements',
  'interface',
  'type',
  'enum',
  'async',
  'await',
  'try',
  'catch',
  'finally',
  'throw',
  'typeof',
  'instanceof',
  'in',
  'of',
  'true',
  'false',
  'null',
  'undefined',
  'void',
  'this',
  'super',
  'public',
  'private',
  'protected',
  'readonly',
  'static',
]);

const PY_KEYWORDS = new Set([
  'def',
  'class',
  'return',
  'if',
  'elif',
  'else',
  'for',
  'while',
  'in',
  'not',
  'and',
  'or',
  'is',
  'import',
  'from',
  'as',
  'pass',
  'break',
  'continue',
  'try',
  'except',
  'finally',
  'raise',
  'with',
  'lambda',
  'yield',
  'async',
  'await',
  'True',
  'False',
  'None',
  'self',
]);

const SYSTEMS_KEYWORDS = new Set([
  'func',
  'fn',
  'pub',
  'mod',
  'use',
  'struct',
  'impl',
  'trait',
  'match',
  'let',
  'mut',
  'const',
  'var',
  'package',
  'return',
  'if',
  'else',
  'for',
  'range',
  'while',
  'loop',
  'switch',
  'case',
  'defer',
  'go',
  'chan',
  'select',
  'true',
  'false',
  'nil',
  'null',
  'public',
  'private',
  'protected',
  'static',
  'void',
  'class',
  'new',
  'this',
  'final',
  'override',
  'using',
  'namespace',
  'include',
]);

function getKeywordSet(language: string): Set<string> {
  if (language === 'python' || language === 'ruby') return PY_KEYWORDS;
  if (['go', 'rust', 'java', 'kotlin', 'csharp', 'c', 'cpp', 'swift'].includes(language)) {
    return SYSTEMS_KEYWORDS;
  }
  if (language === 'json') return new Set(['true', 'false', 'null']);
  return JS_KEYWORDS;
}

export function tokenizeLine(line: string, language: string): SyntaxToken[] {
  if (!line) return [];

  const tokens: SyntaxToken[] = [];
  const keywords = getKeywordSet(language);
  const hashComment = ['python', 'ruby', 'yaml', 'bash', 'sh'].includes(language);
  let i = 0;

  while (i < line.length) {
    const ch = line[i];
    const rest = line.slice(i);

    // Single-line comments
    if ((hashComment && ch === '#') || (!hashComment && rest.startsWith('//'))) {
      tokens.push({ type: 'comment', value: rest });
      break;
    }

    // Block comment snippet on single line
    if (rest.startsWith('/*')) {
      const end = rest.indexOf('*/', 2);
      if (end !== -1) {
        tokens.push({ type: 'comment', value: rest.slice(0, end + 2) });
        i += end + 2;
      } else {
        tokens.push({ type: 'comment', value: rest });
        break;
      }
      continue;
    }

    // Strings & template literals
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      const value = line.slice(i, j);
      // Detect JSON keys
      if (language === 'json' && /^\s*:/.test(line.slice(j))) {
        tokens.push({ type: 'property', value });
      } else {
        tokens.push({ type: 'string', value });
      }
      i = j;
      continue;
    }

    // Whitespace
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /\s/.test(line[j])) j++;
      tokens.push({ type: 'plain', value: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[0-9._a-fAxX]/.test(line[j])) j++;
      tokens.push({ type: 'number', value: line.slice(i, j) });
      i = j;
      continue;
    }

    // Identifiers, keywords, types, function calls
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      const nextNonSpace = line.slice(j).match(/^\s*(.)/)?.[1];

      if (keywords.has(word)) {
        tokens.push({ type: 'keyword', value: word });
      } else if (nextNonSpace === '(') {
        tokens.push({ type: 'function', value: word });
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && language !== 'python') {
        tokens.push({ type: 'type', value: word });
      } else if (nextNonSpace === ':' && language !== 'python') {
        tokens.push({ type: 'property', value: word });
      } else {
        tokens.push({ type: 'plain', value: word });
      }
      i = j;
      continue;
    }

    // Operators
    if (/[=+\-*/%<>!&|?:]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[=+\-*/%<>!&|?:]/.test(line[j]) && j - i < 3) j++;
      tokens.push({ type: 'operator', value: line.slice(i, j) });
      i = j;
      continue;
    }

    // Punctuation
    tokens.push({ type: 'punctuation', value: ch });
    i++;
  }

  return tokens;
}

export function getTokenClassName(type: TokenType): string {
  switch (type) {
    case 'keyword':
      return 'text-[#FF7B72]';
    case 'string':
      return 'text-[#A5D6FF]';
    case 'comment':
      return 'text-[#6E7D91] italic';
    case 'number':
      return 'text-[#79C0FF]';
    case 'type':
      return 'text-[#FFA657]';
    case 'function':
      return 'text-[#D2A8FF]';
    case 'property':
      return 'text-[#7EE787]';
    case 'operator':
      return 'text-[#79C0FF]';
    case 'punctuation':
      return 'text-[#8B949E]';
    default:
      return 'text-[#E6EDF3]';
  }
}
