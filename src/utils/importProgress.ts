export type GitHubImportStage =
  | 'resolving_repo'
  | 'resolving_subpath'
  | 'downloading_tarball'
  | 'extracting_tarball'
  | 'downloading_tree'
  | 'scanning_subtrees'
  | 'indexing_files'
  | 'downloading_files'
  | 'transferring_result'
  | 'complete';

export interface GitHubImportProgress {
  stage: GitHubImportStage;
  /** Exact 0..100 percentage strictly when a true denominator is known; null otherwise. */
  percent: number | null;
  percentExact: boolean;
  receivedBytes?: number;
  totalBytes?: number;
  completedItems?: number;
  totalItems?: number;
  elapsedMs: number;
}

/**
 * Computes a clamped integer percentage (0..100) only when a valid positive denominator exists.
 */
export function computeExactPercent(done: number, total: number): number | null {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  const ratio = Math.max(0, Math.min(1, done / total));
  return Math.round(ratio * 100);
}

/**
 * Reads Content-Length ONLY when the response is NOT transparently compressed (gzip/br/deflate).
 * When `content-encoding` is set, fetch() yields decompressed bytes while Content-Length reflects
 * compressed wire bytes, so comparing them produces bogus >100% progress.
 */
export function parseSafeContentLength(
  contentLengthHeader: string | null,
  contentEncodingHeader: string | null
): number | null {
  if (contentEncodingHeader) {
    const normalized = contentEncodingHeader.trim().toLowerCase();
    if (normalized && normalized !== 'identity') {
      return null;
    }
  }
  if (!contentLengthHeader) return null;
  const parsed = Number(contentLengthHeader.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed);
}

/**
 * Formats byte counts cleanly for display inside LTR monospace counters.
 */
export function formatTransferSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

/**
 * Finds the first newline byte (0x0A) inside a Uint8Array starting at `fromIndex`.
 */
export function indexOfNewline(buf: Uint8Array, fromIndex = 0): number {
  for (let i = fromIndex; i < buf.length; i++) {
    if (buf[i] === 0x0a) return i;
  }
  return -1;
}

/**
 * Concatenates two byte arrays into a single Uint8Array.
 */
export function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/**
 * Returns the exact byte progress of the trailing `{"type":"result","data":...}` NDJSON line
 * after `result_start` has reported `totalBytes`.
 */
export function computeResultTransferProgress(
  rawBytesAfterStart: number,
  totalJsonBytes: number
): { receivedBytes: number; totalBytes: number; percent: number | null } {
  // Subtract the small `{"type":"result","data":` prefix so receivedBytes reflects actual data bytes
  const prefixOverhead = 24;
  const adjustedReceived = Math.max(0, Math.min(totalJsonBytes, rawBytesAfterStart - prefixOverhead));
  return {
    receivedBytes: adjustedReceived,
    totalBytes: totalJsonBytes,
    percent: computeExactPercent(adjustedReceived, totalJsonBytes),
  };
}
