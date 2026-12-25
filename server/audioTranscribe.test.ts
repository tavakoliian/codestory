import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AUDIO_BYTES,
  MIN_AUDIO_BYTES,
  buildTranscriptionPrompt,
  cleanTranscriptOutput,
  estimateBase64ByteLength,
  normalizeAudioMimeType,
  validateAudioPayload,
} from './audioTranscribe.ts';

function makeValidBase64(byteCount: number): string {
  return Buffer.alloc(byteCount, 0x42).toString('base64');
}

test('normalizeAudioMimeType strips codec params and maps browser aliases', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/ogg; codecs=opus'), 'audio/ogg');
  assert.equal(normalizeAudioMimeType('AUDIO/MP3'), 'audio/mpeg');
  assert.equal(normalizeAudioMimeType('audio/x-wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('video/webm;codecs=opus'), 'audio/webm');
});

test('normalizeAudioMimeType rejects unsupported and non-audio types', () => {
  assert.equal(normalizeAudioMimeType(''), null);
  assert.equal(normalizeAudioMimeType(null), null);
  assert.equal(normalizeAudioMimeType('image/png'), null);
  assert.equal(normalizeAudioMimeType('text/html'), null);
  assert.equal(normalizeAudioMimeType('application/json'), null);
  assert.equal(normalizeAudioMimeType('audio/x-unknown-codec'), null);
});

test('estimateBase64ByteLength matches Buffer.byteLength exactly', () => {
  for (const len of [0, 1, 2, 3, 4, 255, 256, 1024, 1025, 1026]) {
    const b64 = Buffer.alloc(len, 0x11).toString('base64');
    assert.equal(estimateBase64ByteLength(b64), len);
  }
});

test('validateAudioPayload accepts clean base64 and data URL audio payloads', () => {
  const b64 = makeValidBase64(MIN_AUDIO_BYTES + 100);
  const direct = validateAudioPayload({
    audio: b64,
    mimeType: 'audio/webm;codecs=opus',
    language: 'fa',
  });
  assert.equal(direct.ok, true);
  if (direct.ok) {
    assert.equal(direct.value.mimeType, 'audio/webm');
    assert.equal(direct.value.language, 'fa');
    assert.equal(direct.value.byteLength, MIN_AUDIO_BYTES + 100);
  }

  const dataUrl = validateAudioPayload({
    audio: `data:audio/mp4;codecs=mp4a.40.2;base64,${b64}`,
    language: 'en',
  });
  assert.equal(dataUrl.ok, true);
  if (dataUrl.ok) {
    assert.equal(dataUrl.value.mimeType, 'audio/mp4');
    assert.equal(dataUrl.value.language, 'en');
    assert.equal(dataUrl.value.base64, b64);
  }
});

test('validateAudioPayload rejects empty, invalid, too-short, unsupported, and oversized audio', () => {
  const empty = validateAudioPayload({ audio: '', mimeType: 'audio/webm', language: 'fa' });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, 'empty_audio');

  const badMime = validateAudioPayload({
    audio: makeValidBase64(512),
    mimeType: 'image/svg+xml',
    language: 'en',
  });
  assert.equal(badMime.ok, false);
  if (!badMime.ok) assert.equal(badMime.code, 'unsupported_audio_mime');

  const badB64 = validateAudioPayload({
    audio: 'not-valid-base64!!!',
    mimeType: 'audio/webm',
    language: 'en',
  });
  assert.equal(badB64.ok, false);
  if (!badB64.ok) assert.equal(badB64.code, 'invalid_audio_encoding');

  const tooShort = validateAudioPayload({
    audio: makeValidBase64(64),
    mimeType: 'audio/wav',
    language: 'en',
  });
  assert.equal(tooShort.ok, false);
  if (!tooShort.ok) assert.equal(tooShort.code, 'audio_too_short');

  const oversized = validateAudioPayload({
    audio: makeValidBase64(MAX_AUDIO_BYTES + 64),
    mimeType: 'audio/webm',
    language: 'fa',
  });
  assert.equal(oversized.ok, false);
  if (!oversized.ok) {
    assert.equal(oversized.code, 'audio_too_large');
    assert.equal(oversized.status, 413);
  }
});

test('buildTranscriptionPrompt enforces strict bilingual code-switching without any hardcoded word list', () => {
  const faPrompt = buildTranscriptionPrompt('fa');
  assert.match(faPrompt, /NEVER transliterate/i);
  assert.match(faPrompt, /NEVER translate English words into Persian/i);
  assert.match(faPrompt, /NEVER translate Persian words into English/i);
  assert.match(faPrompt, /Latin/i);
  assert.match(faPrompt, /fixed vocabulary list/i);

  // Ensure no hardcoded programming/tool word list slipped into the prompt
  for (const forbiddenListItem of ['docker', 'react', 'kubernetes', 'usestate', 'typescript', 'github', 'middleware']) {
    assert.equal(
      faPrompt.toLowerCase().includes(forbiddenListItem),
      false,
      `Prompt must not hardcode English word: ${forbiddenListItem}`
    );
  }

  const enPrompt = buildTranscriptionPrompt('en');
  assert.match(enPrompt, /exclusively in English/i);
  assert.match(enPrompt, /verbatim/i);
});

test('cleanTranscriptOutput strips wrapping quotes/fences while preserving mixed scripts verbatim', () => {
  assert.equal(
    cleanTranscriptOutput('"توی این فایل چطور state management و error handling پیاده‌سازی شده؟"'),
    'توی این فایل چطور state management و error handling پیاده‌سازی شده؟'
  );
  assert.equal(
    cleanTranscriptOutput('«این function چرا async هست؟»'),
    'این function چرا async هست؟'
  );
  assert.equal(
    cleanTranscriptOutput('```text\nCheck where borrow checker runs.\n```'),
    'Check where borrow checker runs.'
  );
  assert.equal(cleanTranscriptOutput('   [silence]  '), '');
  assert.equal(cleanTranscriptOutput(''), '');
  assert.equal(cleanTranscriptOutput(null), '');
  // Keep legitimate internal quotes untouched
  assert.equal(
    cleanTranscriptOutput('"foo" و "bar" توی کد چه فرقی دارن؟'),
    '"foo" و "bar" توی کد چه فرقی دارن؟'
  );
});
