import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  GitHubImportError,
  fetchGitHubFilesBatch,
  importGitHubRepository,
} from './server/githubImporter.ts';
import {
  buildTranscriptionPrompt,
  cleanTranscriptOutput,
  validateAudioPayload,
} from './server/audioTranscribe.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 4000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared Gemini client for text & structured code analysis
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for Gemini TTS (gemini-3.8-flash-lite-tts)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
const DEFAULT_ANALYSIS_MODEL = 'gemini-helium';
const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const DEFAULT_EN_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const DEFAULT_BILINGUAL_TRANSCRIBE_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_BILINGUAL_TRANSCRIBE_MODEL = 'gemini-helium';

const RECOMMENDED_MODEL_ORDER = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
];

const BUILTIN_ALLOWED_MODELS = new Set([
  ...RECOMMENDED_MODEL_ORDER,
  'gemini-4-helium',
  'gemini-3.1-flash-lite',
  'gemini-3.1-pro-preview',
]);

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'lyria-realtime-exp',
]);

const NON_TEXT_MODEL_KEYWORDS = [
  'tts',
  'image',
  'banana',
  'transcribe',
  'lyria',
  'computer-use',
  'embedding',
  'customtools',
  'live',
  'omni',
  'genie',
  'veo',
  'imagen',
  'robotics',
  'decision',
  'aqa',
];

const verifiedModelIds = new Set<string>(BUILTIN_ALLOWED_MODELS);

function isSupportedTextModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  if (!lower.startsWith('gemini-')) return false;
  if (DEPRECATED_MODELS.has(lower)) return false;
  if (lower.startsWith('gemini-1.5-') || lower.startsWith('gemini-2.0-')) return false;
  if (NON_TEXT_MODEL_KEYWORDS.some((kw) => lower.includes(kw))) return false;
  return /^gemini-[a-z0-9.-]+$/i.test(modelId);
}

function resolveAnalysisModel(requested: unknown): string {
  if (typeof requested !== 'string') return DEFAULT_ANALYSIS_MODEL;
  const clean = requested.trim().replace(/^models\//, '');
  if (!isSupportedTextModel(clean)) return DEFAULT_ANALYSIS_MODEL;
  if (!verifiedModelIds.has(clean)) return DEFAULT_ANALYSIS_MODEL;
  return clean;
}

function buildGenerationConfig(modelId: string): { thinking_level?: 'minimal' | 'low' } | undefined {
  const lower = modelId.toLowerCase();
  if (lower === 'gemini-helium' || lower === 'gemini-4-helium') {
    return { thinking_level: 'minimal' };
  }
  return undefined;
}

interface StructuredApiError {
  status: number;
  code: string;
  message: string;
  detail?: string;
  retryAfter?: string;
  model?: string;
  isQuotaExceeded: boolean;
}

function extractGeminiError(err: unknown, language: 'fa' | 'en' = 'fa'): StructuredApiError {
  const fallback =
    language === 'fa'
      ? 'خطای غیرمنتظره‌ای هنگام ارتباط با سرویس Gemini رخ داد.'
      : 'Unexpected server error while calling Gemini API.';

  if (!err || typeof err !== 'object') {
    return { status: 500, code: 'internal_error', message: fallback, isQuotaExceeded: false };
  }

  const e = err as {
    status?: number;
    statusCode?: number;
    code?: string | number;
    message?: string;
    error?: { message?: string; code?: string | number; status?: string };
  };

  const nestedMessage = typeof e.error?.message === 'string' ? e.error.message : '';
  const nestedCode = e.error?.code ? String(e.error.code) : '';
  const topCode = e.code ? String(e.code) : '';
  const rawMessage = (nestedMessage || (typeof e.message === 'string' ? e.message : '') || fallback).trim();
  const normalizedCode = (nestedCode || topCode || e.error?.status || '').toLowerCase();
  const numericStatus = Number(e.status || e.statusCode || 0);
  const lowerMsg = rawMessage.toLowerCase();

  // Detect rate-limit / Free Tier / quota exhaustion across both legacy and Interactions API shapes
  const isRateLimit =
    numericStatus === 429 ||
    normalizedCode === 'too_many_requests' ||
    normalizedCode === 'resource_exhausted' ||
    normalizedCode === 'rate_limit_exceeded' ||
    lowerMsg.includes('rate limit exceeded') ||
    lowerMsg.includes('too_many_requests') ||
    lowerMsg.includes('resource_exhausted') ||
    lowerMsg.includes('quota exceeded') ||
    lowerMsg.includes('429');

  if (isRateLimit) {
    const modelMatch = rawMessage.match(/model\s+([a-z0-9._-]+)/i);
    const limitMatch = rawMessage.match(/\(limit:\s*([^)]+)\)/i);
    const retryMatch = rawMessage.match(/retry in\s+([0-9hms.\s]+)/i);
    const model = modelMatch?.[1];
    const limitInfo = limitMatch?.[1]?.trim();
    const retryAfter = retryMatch?.[1]?.trim();

    let message: string;
    if (language === 'fa') {
      const ltr = (s: string) => `\u2066${s}\u2069`;
      const parts: string[] = [
        model
          ? `محدودیت نرخ یا سهمیه (${ltr('Free Tier')}) برای مدل ${ltr(model)} پر شده است`
          : 'محدودیت نرخ یا سهمیه درخواست Gemini پر شده است',
      ];
      if (limitInfo) parts.push(`(سقف: ${ltr(limitInfo)})`);
      if (retryAfter) parts.push(`— امکان تلاش مجدد پس از ${ltr(retryAfter)}.`);
      else parts.push('. لطفاً کمی بعد دوباره تلاش کنید یا پلن خود را بررسی کنید.');
      message = parts.join(' ');
    } else {
      message = rawMessage;
    }

    return {
      status: 429,
      code: 'too_many_requests',
      message,
      detail: rawMessage.slice(0, 420),
      retryAfter,
      model,
      isQuotaExceeded: true,
    };
  }

  const isAuthError =
    numericStatus === 401 ||
    numericStatus === 403 ||
    normalizedCode === 'unauthenticated' ||
    normalizedCode === 'permission_denied' ||
    lowerMsg.includes('api_key_invalid') ||
    lowerMsg.includes('permission_denied') ||
    lowerMsg.includes('unauthorized');

  if (isAuthError) {
    return {
      status: numericStatus === 401 ? 401 : 403,
      code: normalizedCode || 'permission_denied',
      message:
        language === 'fa'
          ? 'کلید Gemini API معتبر نیست یا دسترسی ندارد. لطفاً Settings > Secrets یا فایل .env را بررسی کنید.'
          : 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets or your .env file.',
      detail: rawMessage.slice(0, 320),
      isQuotaExceeded: false,
    };
  }

  return {
    status: numericStatus >= 400 && numericStatus < 600 ? numericStatus : 500,
    code: normalizedCode || 'api_error',
    message: rawMessage.slice(0, 400),
    isQuotaExceeded: false,
  };
}

function sendErrorResponse(
  res: Response,
  apiErr: StructuredApiError,
  extra: Record<string, unknown> = {}
) {
  res.status(apiErr.status).json({
    ...extra,
    error: apiErr.message,
    code: apiErr.code,
    ...(apiErr.retryAfter ? { retryAfter: apiErr.retryAfter } : {}),
    ...(apiErr.model ? { model: apiErr.model } : {}),
    ...(apiErr.detail ? { detail: apiErr.detail } : {}),
    isQuotaExceeded: apiErr.isQuotaExceeded,
  });
}

const app = express();

// Dedicated audio transcription route with a higher JSON cap (for up to 4 MB base64 audio)
// mounted before the global 2 MB parser so all other endpoints keep a tight body limit.
app.post(
  '/api/transcribe',
  express.json({ limit: '6mb' }),
  async (req: Request, res: Response) => {
    const reqLang = req.body?.language === 'en' ? 'en' : 'fa';
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error:
            reqLang === 'fa'
              ? 'کلید Gemini API در محیط سرور تنظیم نشده است.'
              : 'GEMINI_API_KEY is not configured on the server.',
          code: 'missing_api_key',
        });
        return;
      }

      const validation = validateAudioPayload(req.body);
      if (!validation.ok) {
        res.status(validation.status).json({
          error: validation.error,
          code: validation.code,
        });
        return;
      }

      const { base64, mimeType, language } = validation.value;
      const prompt = buildTranscriptionPrompt(language);

      let rawText = '';
      let usedModel =
        language === 'en' ? DEFAULT_EN_TRANSCRIBE_MODEL : DEFAULT_BILINGUAL_TRANSCRIBE_MODEL;

      if (language === 'en') {
        // Dedicated v1beta ASR model (~0.8s) for strict English-only transcription
        const interaction = await audioAi.interactions.create({
          model: DEFAULT_EN_TRANSCRIBE_MODEL,
          input: [
            {
              type: 'audio',
              data: base64,
              mime_type: mimeType,
            },
            {
              type: 'text',
              text: prompt,
            },
          ],
          store: false,
        });
        rawText = typeof interaction.output_text === 'string' ? interaction.output_text : '';
      } else {
        // Dynamic Persian + English code-switching requires system_instruction fidelity:
        // gemini-3.5-flash-lite (thinking_level: minimal, temperature: 0) accurately keeps
        // every English word in Latin script and every Persian word in Persian script
        // without transliteration or any hardcoded word list (~4s). Fallback to gemini-helium
        // only on transient model unavailability.
        const runBilingual = async (model: string) => {
          const interaction = await ai.interactions.create({
            model,
            system_instruction: prompt,
            input: [
              {
                type: 'audio',
                data: base64,
                mime_type: mimeType,
              },
              {
                type: 'text',
                text: 'Transcribe this audio verbatim following every script-preservation rule.',
              },
            ],
            generation_config: {
              temperature: 0,
              thinking_level: 'minimal',
            },
            store: false,
          });
          return typeof interaction.output_text === 'string' ? interaction.output_text : '';
        };

        try {
          rawText = await runBilingual(DEFAULT_BILINGUAL_TRANSCRIBE_MODEL);
          usedModel = DEFAULT_BILINGUAL_TRANSCRIBE_MODEL;
        } catch (primaryErr) {
          const status =
            primaryErr && typeof primaryErr === 'object' && 'status' in primaryErr
              ? Number((primaryErr as { status?: unknown }).status)
              : 0;
          const msg = primaryErr instanceof Error ? primaryErr.message.toLowerCase() : '';
          const shouldFallback =
            status === 404 ||
            status === 503 ||
            msg.includes('not found') ||
            msg.includes('overloaded') ||
            msg.includes('high demand') ||
            msg.includes('unavailable');

          if (!shouldFallback) {
            throw primaryErr;
          }
          rawText = await runBilingual(FALLBACK_BILINGUAL_TRANSCRIBE_MODEL);
          usedModel = FALLBACK_BILINGUAL_TRANSCRIBE_MODEL;
        }
      }

      const text = cleanTranscriptOutput(rawText);

      res.json({
        text,
        model: usedModel,
      });
    } catch (err) {
      const apiErr = extractGeminiError(err, reqLang);
      sendErrorResponse(res, apiErr);
    }
  }
);

app.use(express.json({ limit: '2mb' }));

// Route 1: Exhaustive recursive public GitHub repository importer (supports NDJSON progress stream)
app.post('/api/github/import', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
  const wantStream = req.body?.stream === true;

  if (!wantStream) {
    try {
      const result = await importGitHubRepository(rawUrl);
      res.json(result);
    } catch (err) {
      if (err instanceof GitHubImportError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const apiErr = extractGeminiError(err, 'fa');
      sendErrorResponse(res, apiErr);
    }
    return;
  }

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      abortController.abort();
    }
  });

  const emitLine = (payload: Record<string, unknown>) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`${JSON.stringify(payload)}\n`);
  };

  try {
    const result = await importGitHubRepository(rawUrl, {
      signal: abortController.signal,
      onProgress: (progress) => {
        emitLine({ type: 'progress', ...progress });
      },
    });

    if (clientClosed || res.writableEnded) return;

    const resultJson = JSON.stringify(result);
    const totalBytes = Buffer.byteLength(resultJson, 'utf8');
    emitLine({ type: 'result_start', totalBytes });

    // Write the result JSON in slices so the client renders smooth exact byte-transfer progress
    const resultBuffer = Buffer.from(`{"type":"result","data":${resultJson}}\n`, 'utf8');
    const chunkSize = 128 * 1024;
    for (let offset = 0; offset < resultBuffer.length; offset += chunkSize) {
      if (clientClosed || res.writableEnded) return;
      const slice = resultBuffer.subarray(offset, Math.min(resultBuffer.length, offset + chunkSize));
      const canContinue = res.write(slice);
      if (!canContinue) {
        await new Promise<void>((resolve) => {
          const onDone = () => {
            res.off('drain', onDone);
            res.off('close', onDone);
            resolve();
          };
          res.once('drain', onDone);
          res.once('close', onDone);
        });
      }
    }

    if (!clientClosed && !res.writableEnded) {
      res.end();
    }
  } catch (err) {
    if (clientClosed || res.writableEnded) return;
    if (err instanceof GitHubImportError) {
      emitLine({ type: 'error', status: err.status, error: err.message });
      res.end();
      return;
    }
    const apiErr = extractGeminiError(err, 'fa');
    emitLine({ type: 'error', status: apiErr.status, error: apiErr.message });
    res.end();
  }
});

// Route 1.2: On-demand lazy batch file loader (zero GitHub REST API quota via raw.githubusercontent.com)
app.post('/api/github/files', async (req: Request, res: Response) => {
  try {
    const owner = typeof req.body?.owner === 'string' ? req.body.owner : '';
    const repo = typeof req.body?.repo === 'string' ? req.body.repo : '';
    const ref = typeof req.body?.ref === 'string' ? req.body.ref : '';
    const subPath = typeof req.body?.subPath === 'string' ? req.body.subPath : '';
    const paths = Array.isArray(req.body?.paths) ? req.body.paths : [];
    const result = await fetchGitHubFilesBatch({ owner, repo, ref, subPath, paths });
    res.json(result);
  } catch (err) {
    if (err instanceof GitHubImportError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const apiErr = extractGeminiError(err, 'fa');
    sendErrorResponse(res, apiErr);
  }
});

// Route 1.5: Read-only server API key & default model status (never exposes key value)
app.get('/api/settings/status', (_req: Request, res: Response) => {
  res.json({
    keyConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
    defaultModel: DEFAULT_ANALYSIS_MODEL,
    ttsModel: DEFAULT_TTS_MODEL,
  });
});

// Route 1.6: Test server-side Gemini connection and list available text/code models
app.post('/api/settings/test', async (_req: Request, res: Response) => {
  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_API_KEY.trim()) {
    res.status(400).json({
      ok: false,
      keyConfigured: false,
      error:
        'کلید GEMINI_API_KEY روی سرور تنظیم نشده است. لطفاً آن را در Settings > Secrets یا فایل .env پروژه تنظیم کنید.',
    });
    return;
  }

  const startedAt = Date.now();
  try {
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    const seen = new Set<string>();
    const models: Array<{ id: string; displayName: string; recommended: boolean }> = [];

    for await (const model of pager) {
      const id = String(model.name || '').replace(/^models\//, '').trim();
      if (!id || seen.has(id)) continue;
      const actions = Array.isArray(model.supportedActions) ? model.supportedActions : [];
      if (actions.length > 0 && !actions.includes('generateContent')) continue;
      if (!isSupportedTextModel(id)) continue;

      seen.add(id);
      verifiedModelIds.add(id);
      models.push({
        id,
        displayName: model.displayName || id,
        recommended: RECOMMENDED_MODEL_ORDER.includes(id),
      });
    }

    models.sort((a, b) => {
      const aIdx = RECOMMENDED_MODEL_ORDER.indexOf(a.id);
      const bIdx = RECOMMENDED_MODEL_ORDER.indexOf(b.id);
      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
      if (aIdx !== -1) return -1;
      if (bIdx !== -1) return 1;
      return a.displayName.localeCompare(b.displayName);
    });

    res.json({
      ok: true,
      keyConfigured: true,
      latencyMs: Date.now() - startedAt,
      defaultModel: DEFAULT_ANALYSIS_MODEL,
      models,
    });
  } catch (err) {
    const apiErr = extractGeminiError(err, 'fa');
    sendErrorResponse(res, apiErr, { ok: false, keyConfigured: true });
  }
});

// Route 2: Gemini line-by-line patient teacher walkthrough generator
app.post('/api/explain', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'کلید Gemini API در محیط سرور تنظیم نشده است. لطفاً Settings > Secrets را بررسی کنید.',
      });
      return;
    }

    const entryFunction = typeof req.body?.entryFunction === 'string' ? req.body.entryFunction.trim() : '';
    const entryFile = typeof req.body?.entryFile === 'string' ? req.body.entryFile.trim() : '';
    const language = req.body?.language === 'en' ? 'en' : 'fa';
    const selectedModel = resolveAnalysisModel(req.body?.model);
    const sampleInput = typeof req.body?.sampleInput === 'string' ? req.body.sampleInput.trim().slice(0, 1500) : '';
    const collectedFunctions = Array.isArray(req.body?.functions) ? req.body.functions.slice(0, 18) : [];

    if (!entryFunction || !entryFile || collectedFunctions.length === 0) {
      res.status(400).json({ error: 'اطلاعات تابع انتخاب‌شده ناقص است.' });
      return;
    }

    // Build numbered source bundle so Gemini cites exact 1-based file line numbers
    const bundleText = collectedFunctions
      .map(
        (fn: {
          name: string;
          filePath: string;
          startLine: number;
          endLine: number;
          code: string;
          depth: number;
        }) => {
          const numbered = String(fn.code || '')
            .split('\n')
            .map((line, idx) => `${fn.startLine + idx}: ${line}`)
            .join('\n');
          return `=== FUNCTION: ${fn.name} | FILE: ${fn.filePath} | LINES: ${fn.startLine}-${fn.endLine} | CALL_DEPTH: ${fn.depth} ===\n${numbered}`;
        }
      )
      .join('\n\n');

    const languageDirective =
      language === 'fa'
        ? `ALL explanations, title, storyOverview, variable notes, action labels, whatItDoes, whyItIsHere, whatItIsFor, and spokenScript MUST be written in natural, warm, clear, beginner-friendly Persian (فارسی روان و محاوره‌ای-محترمانه مثل یک معلم خصوصی صبور). Keep code identifiers, file paths, variable names, types, and values in their original English code form inside text where helpful.`
        : `ALL explanations, title, storyOverview, variable notes, action labels, whatItDoes, whyItIsHere, whatItIsFor, and spokenScript MUST be written in warm, clear, beginner-friendly English like a patient private mentor.`;

    const systemInstruction = `You are a remarkably patient, warm, deeply clear programming teacher creating an interactive animated line-by-line walkthrough for a complete beginner exploring an unfamiliar codebase.

${languageDirective}

CRITICAL PEDAGOGICAL RULES:
1. Begin with an engaging, simple real-world analogy/story in "storyOverview" (2–4 sentences) so the learner sees the big picture immediately.
2. Trace execution from the FIRST line of "${entryFunction}" in "${entryFile}" and go LINE BY LINE through the actual execution path using the provided sample input (or a realistic concrete example input if none was provided).
3. WHENEVER a line calls another function included in the bundle, you MUST:
   - Emit a "call" step on the caller's line explaining WHY we are pausing here and jumping into that helper function.
   - Immediately DIVE INSIDE the called function ("enter_function" step on its first line), push a new frame onto "callStack", and explain every important line inside it patiently!
   - When the helper finishes, emit a "return" step with its concrete return value, pop its frame on the following caller step, and show how the caller receives that returned value.
4. For EVERY single step, fill all three teaching sections with real beginner-level depth (never generic one-liners):
   - "whatItDoes": Exact plain explanation of what this line executes right now with the concrete values.
   - "whyItIsHere": Why the programmer put this line at this exact spot (problem prevented or dependency satisfied).
   - "whatItIsFor": The bigger purpose / real-world role this line plays in the overall story.
   - "spokenScript": A warm, conversational 2–4 sentence spoken script (ready for natural TTS reading aloud) combining what, why, and the concrete value seamlessly as a patient teacher sitting next to the student. Avoid raw markdown symbols, bullet points, or heavy punctuation in spokenScript.
5. Maintain an ACCURATE live simulation:
   - Keep "line" strictly within the exact numbered lines shown in the bundle for that "filePath".
   - Keep "callStack" accurate from bottom (entry function) to top (currently executing function), including frame functionName, filePath, line, and summary args.
   - Keep "variables" accurate at EVERY step (local variables currently alive in the active frame plus notable changes). Set "changed": true ONLY on variables created or updated on that exact step, and populate "previousValue" when updated.
   - Populate "graphNodes" and "graphEdges" representing all functions traversed so the UI can draw an animated call graph.
6. Aim for a thorough yet crisp walkthrough of 12 to 24 steps so every important line and nested helper call is deeply explained without dragging on redundantly.
7. Output ONLY valid JSON matching the exact schema.`;

    const prompt = `Entry function: ${entryFunction}
Entry file: ${entryFile}
Sample input: ${sampleInput || '(Pick a realistic, easy-to-follow beginner example input and clearly introduce it in step 1.)'}

Collected function call tree (with exact 1-based file line numbers):
${bundleText}

Trace this execution step by step with complete variable states, call stack frames, call graph, and patient teacher narration.`;

    const schema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        storyOverview: { type: 'string' },
        sampleInputSummary: { type: 'string' },
        finalReturnValue: { type: 'string' },
        graphNodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              functionName: { type: 'string' },
              filePath: { type: 'string' },
              line: { type: 'integer' },
              depth: { type: 'integer' },
              roleSummary: { type: 'string' },
            },
            required: ['id', 'functionName', 'filePath', 'line', 'depth', 'roleSummary'],
          },
        },
        graphEdges: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              from: { type: 'string' },
              to: { type: 'string' },
              label: { type: 'string' },
            },
            required: ['from', 'to', 'label'],
          },
        },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              stepNumber: { type: 'integer' },
              functionName: { type: 'string' },
              filePath: { type: 'string' },
              line: { type: 'integer' },
              eventType: {
                type: 'string',
                enum: ['enter_function', 'statement', 'assign', 'branch', 'loop', 'call', 'return'],
              },
              actionTitle: { type: 'string' },
              whatItDoes: { type: 'string' },
              whyItIsHere: { type: 'string' },
              whatItIsFor: { type: 'string' },
              spokenScript: { type: 'string' },
              callTarget: { type: 'string' },
              returnValue: { type: 'string' },
              callStack: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    functionName: { type: 'string' },
                    filePath: { type: 'string' },
                    line: { type: 'integer' },
                    argsSummary: { type: 'string' },
                  },
                  required: ['functionName', 'filePath', 'line', 'argsSummary'],
                },
              },
              variables: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    type: { type: 'string' },
                    value: { type: 'string' },
                    previousValue: { type: 'string' },
                    changed: { type: 'boolean' },
                    note: { type: 'string' },
                  },
                  required: ['name', 'type', 'value', 'changed'],
                },
              },
            },
            required: [
              'stepNumber',
              'functionName',
              'filePath',
              'line',
              'eventType',
              'actionTitle',
              'whatItDoes',
              'whyItIsHere',
              'whatItIsFor',
              'spokenScript',
              'callStack',
              'variables',
            ],
          },
        },
      },
      required: ['title', 'storyOverview', 'sampleInputSummary', 'graphNodes', 'graphEdges', 'steps'],
    };

    const wantsStream =
      req.body?.streamProgress === true ||
      String(req.headers.accept || '').includes('application/x-ndjson');

    const knownNames = new Set<string>(
      collectedFunctions
        .map((fn: { name?: string }) => (typeof fn?.name === 'string' ? fn.name : ''))
        .filter(Boolean)
    );

    const generationConfig = buildGenerationConfig(selectedModel);

    if (!wantsStream) {
      const interaction = await ai.interactions.create({
        model: selectedModel,
        input: prompt,
        system_instruction: systemInstruction,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'مدل پاسخ متنی معتبری برنگرداند. لطفاً دوباره تلاش کنید.' });
        return;
      }

      const walkthrough = JSON.parse(rawText);
      res.json(walkthrough);
      return;
    }

    // Streaming NDJSON progress mode for live UI feedback
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    // IMPORTANT: In Node.js 18+/22+, `req.on('close')` fires immediately once the POST body
    // finishes parsing. Only `res.on('close')` with `!res.writableEnded` detects true client abort.
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    const emit = (payload: Record<string, unknown>) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`${JSON.stringify(payload)}\n`);
    };

    const startedAt = Date.now();
    let hasStreamedText = false;

    emit({
      type: 'stage',
      stage: 'calling_model',
      progress: 18,
      model: selectedModel,
      elapsedSeconds: 0,
    });

    // Keep-alive heartbeat so proxies stay open and the UI confirms the server is actively waiting
    const heartbeatTimer = setInterval(() => {
      if (clientClosed || res.writableEnded || hasStreamedText) return;
      emit({
        type: 'heartbeat',
        stage: 'calling_model',
        elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000),
        model: selectedModel,
      });
    }, 2500);

    try {
      const stream = await ai.interactions.create({
        model: selectedModel,
        input: prompt,
        system_instruction: systemInstruction,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        stream: true,
        store: false,
      });

      let rawText = '';
      let lastEmitAt = 0;
      let lastReportedFn: string | null = null;
      const discoveredOrder: string[] = [];
      const discoveredSet = new Set<string>();
      const estimatedTargetChars = Math.max(4000, Math.min(28000, collectedFunctions.length * 1800));

      const emitGeneratingProgress = () => {
        const fnMatches = rawText.matchAll(/"functionName"\s*:\s*"([^"]+)"/g);
        for (const m of fnMatches) {
          const candidate = m[1];
          if (knownNames.has(candidate) && !discoveredSet.has(candidate)) {
            discoveredSet.add(candidate);
            discoveredOrder.push(candidate);
          }
          if (knownNames.has(candidate)) {
            lastReportedFn = candidate;
          }
        }

        const stepMatches = rawText.match(/"stepNumber"\s*:/g);
        const stepsGenerated = stepMatches ? stepMatches.length : 0;

        const fnCoverage = knownNames.size > 0 ? discoveredSet.size / knownNames.size : 0;
        const charCoverage = Math.min(1, rawText.length / estimatedTargetChars);
        const progress = Math.min(
          94,
          Math.max(30, Math.round(30 + Math.max(charCoverage * 0.72 + fnCoverage * 0.28, charCoverage) * 64))
        );

        const completedFunctions =
          discoveredOrder.length > 1
            ? discoveredOrder.slice(0, discoveredOrder.length - 1)
            : [];

        emit({
          type: 'progress',
          stage: 'generating',
          progress,
          model: selectedModel,
          elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000),
          charsReceived: rawText.length,
          stepsGenerated,
          activeFunction: lastReportedFn || discoveredOrder[discoveredOrder.length - 1] || entryFunction,
          completedFunctions,
        });
      };

      for await (const event of stream) {
        if (clientClosed) break;

        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          hasStreamedText = true;
          rawText += event.delta.text;

          const now = Date.now();
          if (now - lastEmitAt >= 150) {
            lastEmitAt = now;
            emitGeneratingProgress();
          }
        }
      }

      if (clientClosed) {
        return;
      }

      const trimmed = rawText.trim();
      if (!trimmed) {
        emit({
          type: 'error',
          error: 'مدل پاسخ متنی معتبری برنگرداند. لطفاً دوباره تلاش کنید.',
        });
        res.end();
        return;
      }

      // Always flush the latest streamed progress snapshot even if deltas arrived in a fast burst
      emitGeneratingProgress();

      emit({
        type: 'stage',
        stage: 'finalizing',
        progress: 97,
        model: selectedModel,
        elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000),
        charsReceived: trimmed.length,
        completedFunctions: Array.from(knownNames),
      });

      const walkthrough = JSON.parse(trimmed);
      emit({
        type: 'result',
        progress: 100,
        data: walkthrough,
      });
      res.end();
    } finally {
      clearInterval(heartbeatTimer);
    }
  } catch (err) {
    const reqLang = req.body?.language === 'en' ? 'en' : 'fa';
    const apiErr = extractGeminiError(err, reqLang);
    if (res.headersSent) {
      if (!res.writableEnded) {
        res.write(
          `${JSON.stringify({
            type: 'error',
            error: apiErr.message,
            code: apiErr.code,
            retryAfter: apiErr.retryAfter,
            model: apiErr.model,
            isQuotaExceeded: apiErr.isQuotaExceeded,
          })}\n`
        );
        res.end();
      }
      return;
    }
    sendErrorResponse(res, apiErr);
  }
});

// Route 2.5: Strictly source-grounded Code Q&A endpoint
app.post('/api/ask-code', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'کلید Gemini API در محیط سرور تنظیم نشده است. لطفاً Settings > Secrets را بررسی کنید.',
      });
      return;
    }

    const question =
      typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 2000) : '';
    const language = req.body?.language === 'en' ? 'en' : 'fa';
    const selectedModel = resolveAnalysisModel(req.body?.model);
    const repoMap =
      typeof req.body?.repoMap === 'string' ? req.body.repoMap.slice(0, 14000) : '';
    const rawContextFiles = Array.isArray(req.body?.contextFiles)
      ? req.body.contextFiles.slice(0, 16)
      : [];
    const rawLineCounts =
      req.body?.fileLineCounts && typeof req.body.fileLineCounts === 'object'
        ? (req.body.fileLineCounts as Record<string, unknown>)
        : {};
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];

    if (!question) {
      res.status(400).json({
        error: language === 'fa' ? 'لطفاً سؤال خود را وارد کنید.' : 'Please enter a question.',
      });
      return;
    }

    if (rawContextFiles.length === 0) {
      res.status(400).json({
        error:
          language === 'fa'
            ? 'هیچ فایلی برای بررسی ارسال نشده است. ابتدا یک پروژه باز کنید.'
            : 'No source files were provided. Please load a project first.',
      });
      return;
    }

    const contextLineCounts = new Map<string, number>();
    const validatedContextFiles: Array<{
      filePath: string;
      language: string;
      lineCount: number;
      matchedFunctions: string[];
      numberedContent: string;
      isExcerpt: boolean;
    }> = [];

    let totalChars = 0;
    for (const item of rawContextFiles) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const filePath = typeof entry.filePath === 'string' ? entry.filePath.trim().slice(0, 320) : '';
      const numberedContent =
        typeof entry.numberedContent === 'string' ? entry.numberedContent.slice(0, 14000) : '';
      if (!filePath || !numberedContent) continue;
      if (totalChars + numberedContent.length > 62000) break;

      const parsedLineCount = Math.max(1, Math.min(200000, Math.floor(Number(entry.lineCount) || 1)));
      const matchedFunctions = Array.isArray(entry.matchedFunctions)
        ? entry.matchedFunctions
            .filter((name): name is string => typeof name === 'string')
            .slice(0, 8)
        : [];

      contextLineCounts.set(filePath, parsedLineCount);
      validatedContextFiles.push({
        filePath,
        language: typeof entry.language === 'string' ? entry.language.slice(0, 32) : 'text',
        lineCount: parsedLineCount,
        matchedFunctions,
        numberedContent,
        isExcerpt: entry.isExcerpt === true,
      });
      totalChars += numberedContent.length;
    }

    if (validatedContextFiles.length === 0) {
      res.status(400).json({
        error:
          language === 'fa'
            ? 'فایل معتبری برای تحلیل دریافت نشد.'
            : 'No valid source files received for analysis.',
      });
      return;
    }

    // Also build a capped allowlist of real project paths from fileLineCounts
    const allKnownLineCounts = new Map<string, number>(contextLineCounts);
    let knownCount = 0;
    for (const [key, val] of Object.entries(rawLineCounts)) {
      if (knownCount >= 2000) break;
      const cleanPath = key.trim().slice(0, 320);
      const count = Math.floor(Number(val));
      if (cleanPath && Number.isFinite(count) && count >= 1) {
        if (!allKnownLineCounts.has(cleanPath)) {
          allKnownLineCounts.set(cleanPath, Math.min(200000, count));
        }
        knownCount++;
      }
    }

    const sourceBundle = validatedContextFiles
      .map((f) => {
        const fnHint =
          f.matchedFunctions.length > 0 ? ` | KEY_FUNCTIONS: ${f.matchedFunctions.join(', ')}` : '';
        const modeHint = f.isExcerpt ? ' | EXCERPT (exact 1-based line numbers)' : ' | FULL_FILE';
        return `=== FILE: ${f.filePath} | LANG: ${f.language} | TOTAL_LINES: ${f.lineCount}${modeHint}${fnHint} ===\n${f.numberedContent}`;
      })
      .join('\n\n');

    const historyText = rawHistory
      .map((msg: unknown) => {
        if (!msg || typeof msg !== 'object') return '';
        const m = msg as Record<string, unknown>;
        const role = m.role === 'assistant' ? 'Assistant' : 'User';
        const content = typeof m.content === 'string' ? m.content.trim().slice(0, 700) : '';
        return content ? `${role}: ${content}` : '';
      })
      .filter(Boolean)
      .join('\n');

    const languageDirective =
      language === 'fa'
        ? 'Write "answer", each reference "reason", and "followUps" in clear, precise, natural Persian (فارسی دقیق و قابل فهم). Keep file paths, function names, struct/class names, and code snippets in their original English form wrapped in single backticks like `createContainer()`.'
        : 'Write "answer", each reference "reason", and "followUps" in clear, precise, developer-friendly English. Keep file paths, function names, and code identifiers wrapped in single backticks.';

    const systemInstruction = `You are a strictly source-grounded code architecture assistant answering questions ONLY using the provided repository files and file-path map.

${languageDirective}

STRICT GROUNDING RULES:
1. Answer ONLY from the source files provided below. NEVER invent, guess, or recall file paths, function names, parameters, or line numbers from general training memory.
2. When citing code evidence in "references", prefer files whose full/excerpted code appears in INSPECTED_SOURCE_FILES and copy the EXACT "filePath", EXACT "functionName", and EXACT 1-based "line" number shown in the numbered lines.
3. If the answer genuinely is NOT present in the inspected source files (or only hinted at in REPO_FILE_MAP whose code wasn't opened), state that honestly in "answer" and set "notFoundInSource": true. Do NOT fabricate details.
4. For entry-point / "where does X start?" questions, clearly trace the exact chain from the entry function to the core implementation function(s) and put the primary starting file/function FIRST in "references".
5. Keep "answer" focused, structured, and easy to scan (2–6 crisp paragraphs or numbered points using plain text with backticks for code identifiers—no HTML).
6. Include 2–4 concrete clickable "references" when supported by the source code, and 2–3 helpful "followUps" questions the user could ask next about this exact repository.
7. Output ONLY valid JSON matching the exact schema.`;

    const prompt = `${historyText ? `RECENT CONVERSATION:\n${historyText}\n\n` : ''}USER QUESTION:
${question}

REPO_FILE_MAP (paths present in the loaded project):
${repoMap || validatedContextFiles.map((f) => f.filePath).join('\n')}

INSPECTED_SOURCE_FILES (with exact 1-based line numbers):
${sourceBundle}`;

    const schema = {
      type: 'object',
      properties: {
        answer: { type: 'string' },
        notFoundInSource: { type: 'boolean' },
        references: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              filePath: { type: 'string' },
              functionName: { type: 'string' },
              line: { type: 'integer' },
              endLine: { type: 'integer' },
              reason: { type: 'string' },
            },
            required: ['filePath', 'line', 'reason'],
          },
        },
        followUps: {
          type: 'array',
          items: { type: 'string' },
        },
      },
      required: ['answer', 'notFoundInSource', 'references', 'followUps'],
    };

    const generationConfig = buildGenerationConfig(selectedModel);
    const interaction = await ai.interactions.create({
      model: selectedModel,
      input: prompt,
      system_instruction: systemInstruction,
      ...(generationConfig ? { generation_config: generationConfig } : {}),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        error:
          language === 'fa'
            ? 'مدل پاسخ متنی معتبری برنگرداند. لطفاً دوباره تلاش کنید.'
            : 'The model did not return a valid text response. Please try again.',
      });
      return;
    }

    let parsed: {
      answer?: unknown;
      notFoundInSource?: unknown;
      references?: unknown;
      followUps?: unknown;
    };
    try {
      parsed = JSON.parse(rawText);
    } catch {
      res.status(502).json({
        error:
          language === 'fa'
            ? 'ساختار پاسخ مدل ناقص بود. لطفاً سؤال را دوباره ارسال کنید.'
            : 'The model returned malformed JSON. Please retry your question.',
      });
      return;
    }

    const answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
    if (!answer) {
      res.status(502).json({
        error:
          language === 'fa'
            ? 'پاسخ مدل خالی بود. لطفاً دوباره تلاش کنید.'
            : 'The model returned an empty answer. Please try again.',
      });
      return;
    }

    // Server-side verification: keep ONLY real file paths present in the loaded project
    // and clamp every line/endLine strictly within that file's real line count.
    const seenRefs = new Set<string>();
    const verifiedReferences: Array<{
      filePath: string;
      functionName?: string;
      line: number;
      endLine?: number;
      reason: string;
    }> = [];

    if (Array.isArray(parsed.references)) {
      for (const ref of parsed.references) {
        if (!ref || typeof ref !== 'object') continue;
        const r = ref as Record<string, unknown>;
        const rawPath = typeof r.filePath === 'string' ? r.filePath.trim().replace(/^\.?\//, '') : '';
        if (!rawPath) continue;

        let matchedPath: string | null = null;
        if (allKnownLineCounts.has(rawPath)) {
          matchedPath = rawPath;
        } else {
          // Case-insensitive exact fallback if model differed only in casing
          for (const candidate of allKnownLineCounts.keys()) {
            if (candidate.toLowerCase() === rawPath.toLowerCase()) {
              matchedPath = candidate;
              break;
            }
          }
        }
        if (!matchedPath) continue;

        const maxLines = allKnownLineCounts.get(matchedPath) || 1;
        const line = Math.max(1, Math.min(maxLines, Math.floor(Number(r.line) || 1)));
        const rawEnd = Number(r.endLine);
        const endLine =
          Number.isFinite(rawEnd) && rawEnd >= line
            ? Math.min(maxLines, Math.floor(rawEnd))
            : undefined;
        const functionName =
          typeof r.functionName === 'string' && r.functionName.trim().length > 0
            ? r.functionName.trim().replace(/\(\)$/, '').slice(0, 120)
            : undefined;
        const reason = typeof r.reason === 'string' ? r.reason.trim().slice(0, 320) : '';

        const dedupeKey = `${matchedPath}:${line}:${functionName || ''}`;
        if (seenRefs.has(dedupeKey)) continue;
        seenRefs.add(dedupeKey);

        verifiedReferences.push({
          filePath: matchedPath,
          ...(functionName ? { functionName } : {}),
          line,
          ...(endLine ? { endLine } : {}),
          reason,
        });
        if (verifiedReferences.length >= 8) break;
      }
    }

    const followUps = Array.isArray(parsed.followUps)
      ? parsed.followUps
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .map((q) => q.trim().slice(0, 220))
          .slice(0, 3)
      : [];

    res.json({
      answer,
      notFoundInSource: parsed.notFoundInSource === true,
      references: verifiedReferences,
      followUps,
      analyzedFilesCount: validatedContextFiles.length,
      analyzedFiles: validatedContextFiles.map((f) => f.filePath),
      model: selectedModel,
    });
  } catch (err) {
    const reqLang = req.body?.language === 'en' ? 'en' : 'fa';
    const apiErr = extractGeminiError(err, reqLang);
    sendErrorResponse(res, apiErr);
  }
});

// Route 3: Natural Gemini TTS voice synthesis (gemini-3.8-flash-lite-tts on v1beta)
app.post('/api/tts', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'کلید Gemini API در محیط سرور تنظیم نشده است.' });
      return;
    }

    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 1800) : '';
    const language = req.body?.language === 'en' ? 'en' : 'fa';
    const requestedVoice = typeof req.body?.voice === 'string' ? req.body.voice : 'Kore';
    const voice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

    if (!text) {
      res.status(400).json({ error: 'متن برای تبدیل به صدا خالی است.' });
      return;
    }

    const speechStyle =
      language === 'fa'
        ? 'Warm, calm, patient Persian programming teacher explaining code clearly to a beginner, with natural pacing and brief thoughtful pauses'
        : 'Warm, calm, patient programming mentor explaining code clearly to a beginner, with natural pacing and brief thoughtful pauses';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text,
          annotations: [
            {
              type: 'speech_metadata',
              style: speechStyle,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          language === 'en' ? { language: 'en-US', voice } : { voice },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'فایل صوتی از سرویس Gemini TTS دریافت نشد.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    });
  } catch (err) {
    const reqLang = req.body?.language === 'en' ? 'en' : 'fa';
    const apiErr = extractGeminiError(err, reqLang);
    sendErrorResponse(res, apiErr);
  }
});

// Mount Vite dev middleware in development, static dist/ in production
async function startServer() {
  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(process.env.DISABLE_HMR === 'true'
          ? { hmr: false }
          : { ws: { server: httpServer } }),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CodeStory Studio server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
