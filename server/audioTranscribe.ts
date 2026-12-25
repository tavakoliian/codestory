export type TranscriptionLanguage = 'fa' | 'en';

export const MIN_AUDIO_BYTES = 256;
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB decoded audio limit
export const MAX_AUDIO_BASE64_LENGTH = Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 64;

export const ALLOWED_AUDIO_MIME_TYPES = new Set<string>([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/aac',
  'audio/flac',
]);

const MIME_ALIASES: Record<string, string> = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/mp4a-latm': 'audio/mp4',
  'audio/x-flac': 'audio/flac',
  'audio/x-aac': 'audio/aac',
  'audio/opus': 'audio/ogg',
  // Some browsers label audio-only MediaRecorder blobs as video/webm or video/mp4
  'video/webm': 'audio/webm',
};

export interface ValidatedAudioPayload {
  base64: string;
  mimeType: string;
  language: TranscriptionLanguage;
  byteLength: number;
}

export type AudioValidationResult =
  | { ok: true; value: ValidatedAudioPayload }
  | { ok: false; status: number; code: string; error: string };

/**
 * Strips codec parameters (e.g. "audio/webm;codecs=opus" -> "audio/webm"),
 * maps common browser MIME aliases to canonical IANA audio MIME types,
 * and rejects unsupported or non-audio values.
 */
export function normalizeAudioMimeType(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!base) return null;
  const canonical = MIME_ALIASES[base] ?? base;
  if (!ALLOWED_AUDIO_MIME_TYPES.has(canonical)) return null;
  return canonical;
}

/**
 * Computes exact decoded byte length of a validated base64 string without allocating a Buffer.
 */
export function estimateBase64ByteLength(base64: string): number {
  const len = base64.length;
  if (len === 0) return 0;
  let padding = 0;
  if (base64.endsWith('==')) padding = 2;
  else if (base64.endsWith('=')) padding = 1;
  return Math.floor((len * 3) / 4) - padding;
}

const DATA_URL_AUDIO_RE = /^data:([^;,]+)(?:;[^;,]*)*;base64,([\s\S]+)$/i;
const VALID_BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Validates and normalizes the incoming JSON body for POST /api/transcribe.
 */
export function validateAudioPayload(body: unknown): AudioValidationResult {
  const payload = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const language: TranscriptionLanguage = payload.language === 'en' ? 'en' : 'fa';

  const rawAudio = typeof payload.audio === 'string' ? payload.audio.trim() : '';
  if (!rawAudio) {
    return {
      ok: false,
      status: 400,
      code: 'empty_audio',
      error:
        language === 'fa'
          ? 'فایل صوتی دریافت نشد. لطفاً دوباره ضبط کنید.'
          : 'No audio data received. Please record again.',
    };
  }

  let rawMime: unknown = payload.mimeType;
  let base64 = rawAudio;

  const dataUrlMatch = DATA_URL_AUDIO_RE.exec(rawAudio);
  if (dataUrlMatch) {
    if (!rawMime) rawMime = dataUrlMatch[1];
    base64 = dataUrlMatch[2];
  }

  // Strip whitespace inserted by line-wrapping encoders
  base64 = base64.replace(/\s+/g, '');

  const mimeType = normalizeAudioMimeType(rawMime);
  if (!mimeType) {
    return {
      ok: false,
      status: 400,
      code: 'unsupported_audio_mime',
      error:
        language === 'fa'
          ? 'فرمت صوتی پشتیبانی نمی‌شود. لطفاً دوباره ضبط کنید.'
          : 'Unsupported audio format. Please try recording again.',
    };
  }

  if (base64.length > MAX_AUDIO_BASE64_LENGTH) {
    return {
      ok: false,
      status: 413,
      code: 'audio_too_large',
      error:
        language === 'fa'
          ? 'حجم فایل صوتی بیش از حد مجاز (۴ مگابایت) است. لطفاً پیام کوتاه‌تری ضبط کنید.'
          : 'Audio exceeds the 4 MB limit. Please record a shorter prompt.',
    };
  }

  if (base64.length === 0 || base64.length % 4 !== 0 || !VALID_BASE64_RE.test(base64)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_audio_encoding',
      error:
        language === 'fa'
          ? 'داده صوتی نامعتبر است. لطفاً دوباره ضبط کنید.'
          : 'Invalid audio encoding. Please record again.',
    };
  }

  const byteLength = estimateBase64ByteLength(base64);
  if (byteLength < MIN_AUDIO_BYTES) {
    return {
      ok: false,
      status: 400,
      code: 'audio_too_short',
      error:
        language === 'fa'
          ? 'صدای ضبط‌شده خیلی کوتاه است. لطفاً دوباره صحبت کنید.'
          : 'Recording is too short. Please speak and try again.',
    };
  }

  if (byteLength > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      status: 413,
      code: 'audio_too_large',
      error:
        language === 'fa'
          ? 'حجم فایل صوتی بیش از حد مجاز (۴ مگابایت) است. لطفاً پیام کوتاه‌تری ضبط کنید.'
          : 'Audio exceeds the 4 MB limit. Please record a shorter prompt.',
    };
  }

  return {
    ok: true,
    value: {
      base64,
      mimeType,
      language,
      byteLength,
    },
  };
}

/**
 * Builds strict verbatim transcription instructions with zero hardcoded word lists.
 *
 * - 'fa': Dynamic word-by-word code-switching between Persian and English scripts.
 *   Every word uttered in English MUST be written in Latin script (never transliterated
 *   into Persian and never translated). Every word uttered in Persian MUST be written
 *   in Persian script.
 * - 'en': Strictly English transcript only.
 */
export function buildTranscriptionPrompt(language: TranscriptionLanguage): string {
  if (language === 'en') {
    return [
      'You are a high-accuracy verbatim speech-to-text transcriber for a software developer asking a question about source code.',
      'Rules:',
      '1. Transcribe the spoken audio strictly and exclusively in English using standard Latin script.',
      '2. Preserve exact technical identifiers, acronyms, file paths, symbols, and proper nouns with accurate spelling and casing as spoken.',
      '3. Do not answer the question, do not summarize, do not paraphrase, and do not add words that were not spoken.',
      '4. Output ONLY the raw transcribed text with no preamble, no labels, no surrounding quotation marks, and no markdown code fences.',
      '5. If the audio contains only silence, background noise, or no intelligible speech, output an empty string.',
    ].join('\n');
  }

  return [
    'You are a high-accuracy verbatim bilingual (Persian + English) speech-to-text transcriber for a software developer asking a question about source code.',
    'Strict script-preservation rules (apply dynamically to every single word heard in the audio; do NOT rely on any fixed vocabulary list):',
    '1. Detect the spoken language of each individual word or phrase directly from the speaker’s pronunciation and context.',
    '2. Every word, phrase, technical term, identifier, acronym, library/framework name, file/folder name, function/class/variable name, or concept spoken in English MUST be written in standard English (Latin) script with accurate English spelling and natural casing.',
    '3. Every word or phrase spoken in Persian MUST be written in standard Persian script with natural spelling and proper Persian half-spaces (ZWNJ) where appropriate.',
    '4. NEVER transliterate English words into Persian script, and NEVER translate English words into Persian.',
    '5. NEVER translate Persian words into English.',
    '6. Preserve mixed-language word order exactly as the speaker said it so the resulting sentence reads naturally with Persian and English scripts side by side.',
    '7. Do NOT answer the question, do NOT summarize, do NOT explain, and do NOT invent words that were not spoken.',
    '8. Output ONLY the raw transcribed text with no preamble, no labels, no surrounding quotation marks, and no markdown code fences.',
    '9. If the audio contains only silence, background noise, or no intelligible speech, output an empty string.',
  ].join('\n');
}

/**
 * Strips accidental markdown fences, wrapping quotes, or empty-transcript markers
 * while preserving mixed Persian + English text verbatim.
 */
export function cleanTranscriptOutput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let text = raw.trim();
  if (!text) return '';

  // Remove accidental enclosing markdown code fence
  const fenceMatch = /^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/.exec(text);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  // Strip a single pair of outer straight/guillemet/smart quotes if the entire output is wrapped
  const quotePairs: Array<[string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ['«', '»'],
    ['“', '”'],
  ];
  for (const [open, close] of quotePairs) {
    if (text.length >= 2 && text.startsWith(open) && text.endsWith(close)) {
      const inner = text.slice(1, -1).trim();
      // Only unwrap if inner doesn't itself contain an unmatched quote of the same kind
      if (!inner.includes(open) && !inner.includes(close)) {
        text = inner;
      }
      break;
    }
  }

  // Treat explicit empty-audio sentinel words produced by some models as silence
  const lower = text.toLowerCase();
  if (
    lower === '""' ||
    lower === "''" ||
    lower === '[silence]' ||
    lower === '(silence)' ||
    lower === '[empty]' ||
    lower === '[no speech]' ||
    lower === 'null' ||
    lower === 'none'
  ) {
    return '';
  }

  return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
