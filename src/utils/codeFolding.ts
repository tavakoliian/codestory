import type { DetectedFunction } from '../types';

const INDENT_LANGUAGES = new Set(['python', 'yaml']);

/**
 * Computes collapsible block ranges (1-based startLine -> 1-based endLine).
 * Supports brace-delimited languages (skipping strings and comments),
 * indentation-based languages (Python/YAML), and detected multi-line functions.
 */
export function computeFoldRanges(
  content: string,
  language: string,
  detectedFunctions: DetectedFunction[] = []
): Map<number, number> {
  const ranges = new Map<number, number>();
  const lines = content.split('\n');

  if (INDENT_LANGUAGES.has(language)) {
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const isBlockHeader =
        language === 'python'
          ? trimmed.endsWith(':') && !trimmed.startsWith('@')
          : trimmed.endsWith(':') || /^-\s+\w+:/.test(trimmed);
      if (!isBlockHeader) continue;

      const baseIndent = raw.search(/\S/);
      let lastContentLine = i;

      for (let j = i + 1; j < lines.length; j++) {
        const nextRaw = lines[j];
        const nextTrimmed = nextRaw.trim();
        if (!nextTrimmed || nextTrimmed.startsWith('#')) continue;
        const nextIndent = nextRaw.search(/\S/);
        if (nextIndent <= baseIndent) break;
        lastContentLine = j;
      }

      if (lastContentLine > i) {
        ranges.set(i + 1, lastContentLine + 1);
      }
    }
  } else {
    // Brace/bracket scanner skipping quotes and comments
    const stack: Array<{ char: string; line: number }> = [];
    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inBacktick = false;
    let inBlockComment = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNum = i + 1;

      for (let c = 0; c < line.length; c++) {
        const ch = line[c];
        const next = line[c + 1];

        if (inBlockComment) {
          if (ch === '*' && next === '/') {
            inBlockComment = false;
            c += 1;
          }
          continue;
        }

        if (inSingleQuote) {
          if (ch === '\\') {
            c += 1;
          } else if (ch === "'") {
            inSingleQuote = false;
          }
          continue;
        }

        if (inDoubleQuote) {
          if (ch === '\\') {
            c += 1;
          } else if (ch === '"') {
            inDoubleQuote = false;
          }
          continue;
        }

        if (inBacktick) {
          if (ch === '\\') {
            c += 1;
          } else if (ch === '`') {
            inBacktick = false;
          }
          continue;
        }

        // Comments
        if (ch === '/' && next === '/') {
          break;
        }
        if (ch === '/' && next === '*') {
          inBlockComment = true;
          c += 1;
          continue;
        }

        // Quotes
        if (ch === "'") {
          inSingleQuote = true;
          continue;
        }
        if (ch === '"') {
          inDoubleQuote = true;
          continue;
        }
        if (ch === '`') {
          inBacktick = true;
          continue;
        }

        if (ch === '{' || ch === '[') {
          stack.push({ char: ch, line: lineNum });
        } else if (ch === '}' || ch === ']') {
          const expected = ch === '}' ? '{' : '[';
          for (let s = stack.length - 1; s >= 0; s--) {
            if (stack[s].char === expected) {
              const opener = stack[s];
              stack.splice(s);
              if (lineNum > opener.line) {
                const existing = ranges.get(opener.line);
                if (!existing || lineNum > existing) {
                  ranges.set(opener.line, lineNum);
                }
              }
              break;
            }
          }
        }
      }
    }
  }

  // Ensure every detected multi-line function also has a fold range on its start line
  for (const fn of detectedFunctions) {
    if (fn.endLine > fn.startLine && !ranges.has(fn.startLine)) {
      ranges.set(fn.startLine, fn.endLine);
    }
  }

  return ranges;
}

/**
 * Returns the set of 1-based line numbers currently hidden inside folded blocks.
 */
export function computeHiddenLines(
  foldRanges: Map<number, number>,
  foldedStarts: Set<number>
): Set<number> {
  const hidden = new Set<number>();
  for (const start of foldedStarts) {
    const end = foldRanges.get(start);
    if (!end || end <= start) continue;
    for (let ln = start + 1; ln <= end; ln++) {
      hidden.add(ln);
    }
  }
  return hidden;
}
