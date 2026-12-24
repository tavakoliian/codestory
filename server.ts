import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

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

const ALLOWED_CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'go',
  'rs',
  'java',
  'kt',
  'cs',
  'c',
  'h',
  'cpp',
  'hpp',
  'php',
  'rb',
  'swift',
  'sql',
  'html',
  'css',
  'scss',
  'json',
  'yaml',
  'yml',
  'md',
]);

const IGNORED_PATH_SEGMENTS = [
  'node_modules/',
  '.git/',
  'dist/',
  'build/',
  'coverage/',
  '.next/',
  '__pycache__/',
  '.venv/',
  'venv/',
  'vendor/',
  'target/',
  '.idea/',
  '.vscode/',
];

const IGNORED_FILENAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'cargo.lock',
  'poetry.lock',
]);

function detectLanguageServer(filePath: string): string {
  const lower = filePath.toLowerCase();
  const ext = lower.split('.').pop() || '';
  switch (ext) {
    case 'ts':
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
      return 'kotlin';
    case 'cs':
      return 'csharp';
    case 'c':
    case 'h':
      return 'c';
    case 'cpp':
    case 'hpp':
      return 'cpp';
    case 'php':
      return 'php';
    case 'rb':
      return 'ruby';
    case 'swift':
      return 'swift';
    case 'sql':
      return 'sql';
    case 'html':
      return 'html';
    case 'css':
    case 'scss':
      return 'css';
    case 'json':
      return 'json';
    case 'yaml':
    case 'yml':
      return 'yaml';
    case 'md':
      return 'markdown';
    default:
      return 'plaintext';
  }
}

interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  branch?: string;
}

function parseGitHubUrl(rawUrl: string): ParsedGitHubRepo | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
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

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length < 2) {
    return null;
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  const validName = /^[A-Za-z0-9._-]+$/;
  if (!validName.test(owner) || !validName.test(repo)) {
    return null;
  }

  let branch: string | undefined;
  if (segments[2] === 'tree' && segments[3]) {
    branch = segments[3];
    if (!/^[A-Za-z0-9._/-]+$/.test(branch)) {
      return null;
    }
  }

  return { owner, repo, branch };
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const fallback = 'Unexpected server error while calling Gemini API.';
  if (!err || typeof err !== 'object') {
    return { status: 500, message: fallback };
  }
  const e = err as { status?: number; statusCode?: number; message?: string };
  const rawMessage = typeof e.message === 'string' ? e.message : fallback;
  const code = Number(e.status || e.statusCode || 0);

  if (code === 429 || rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message:
        'سهمیه یا محدودیت نرخ درخواست Gemini پر شده است. لطفاً کمی بعد دوباره تلاش کنید یا کلید API را در Settings > Secrets بررسی کنید.',
    };
  }
  if (code === 403 || code === 401 || rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'کلید Gemini API معتبر نیست یا تنظیم نشده است. لطفاً پنل Settings > Secrets را بررسی کنید.',
    };
  }
  return {
    status: code >= 400 && code < 600 ? code : 500,
    message: rawMessage.slice(0, 400),
  };
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// Route 1: Safe public GitHub repository importer
app.post('/api/github/import', async (req: Request, res: Response) => {
  try {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const parsed = parseGitHubUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({
        error: 'لطفاً یک لینک معتبر مخزن عمومی گیت‌هاب مانند https://github.com/owner/repo وارد کنید.',
      });
      return;
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'CodeStory-Studio',
    };

    const repoMetaResp = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
      { headers, signal: AbortSignal.timeout(12000) }
    );

    if (repoMetaResp.status === 404) {
      res.status(404).json({ error: 'مخزن گیت‌هاب پیدا نشد یا عمومی نیست.' });
      return;
    }
    if (repoMetaResp.status === 403) {
      res.status(429).json({ error: 'محدودیت نرخ درخواست گیت‌هاب موقتاً پر شده است. کمی بعد دوباره تلاش کنید.' });
      return;
    }
    if (!repoMetaResp.ok) {
      res.status(502).json({ error: 'دریافت اطلاعات مخزن از گیت‌هاب ناموفق بود.' });
      return;
    }

    const repoMeta = (await repoMetaResp.json()) as { default_branch?: string; name?: string; description?: string };
    const branch = parsed.branch || repoMeta.default_branch || 'main';

    const treeResp = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers, signal: AbortSignal.timeout(15000) }
    );

    if (!treeResp.ok) {
      res.status(502).json({ error: `دریافت فهرست فایل‌های شاخه ${branch} ناموفق بود.` });
      return;
    }

    const treeData = (await treeResp.json()) as {
      tree?: Array<{ path: string; type: string; size?: number }>;
    };

    const allEntries = Array.isArray(treeData.tree) ? treeData.tree : [];
    const candidateFiles = allEntries
      .filter((entry) => {
        if (entry.type !== 'blob') return false;
        if (typeof entry.size === 'number' && entry.size > 60000) return false;
        const lower = entry.path.toLowerCase();
        if (IGNORED_PATH_SEGMENTS.some((seg) => lower.includes(seg))) return false;
        const baseName = lower.split('/').pop() || '';
        if (IGNORED_FILENAMES.has(baseName)) return false;
        if (baseName.endsWith('.min.js') || baseName.endsWith('.min.css') || baseName.endsWith('.map')) {
          return false;
        }
        const ext = baseName.includes('.') ? baseName.split('.').pop() || '' : '';
        return ALLOWED_CODE_EXTENSIONS.has(ext);
      })
      .sort((a, b) => {
        const aDepth = a.path.split('/').length;
        const bDepth = b.path.split('/').length;
        const aSrc = a.path.startsWith('src/') || a.path.startsWith('lib/') || a.path.startsWith('app/') ? 0 : 1;
        const bSrc = b.path.startsWith('src/') || b.path.startsWith('lib/') || b.path.startsWith('app/') ? 0 : 1;
        if (aSrc !== bSrc) return aSrc - bSrc;
        if (aDepth !== bDepth) return aDepth - bDepth;
        return a.path.localeCompare(b.path);
      })
      .slice(0, 35);

    if (candidateFiles.length === 0) {
      res.status(400).json({ error: 'فایل کد قابل خواندن در این مخزن پیدا نشد.' });
      return;
    }

    // Fetch raw files from raw.githubusercontent.com in small parallel batches
    const fetchedFiles: Array<{
      id: string;
      path: string;
      name: string;
      language: string;
      content: string;
    }> = [];

    const batchSize = 8;
    for (let i = 0; i < candidateFiles.length; i += batchSize) {
      const batch = candidateFiles.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (entry) => {
          try {
            const encodedPath = entry.path.split('/').map(encodeURIComponent).join('/');
            const rawResp = await fetch(
              `https://raw.githubusercontent.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/${encodeURIComponent(branch)}/${encodedPath}`,
              { signal: AbortSignal.timeout(10000) }
            );
            if (!rawResp.ok) return null;
            const content = await rawResp.text();
            if (content.length > 60000) return null;
            return {
              id: entry.path,
              path: entry.path,
              name: entry.path.split('/').pop() || entry.path,
              language: detectLanguageServer(entry.path),
              content,
            };
          } catch {
            return null;
          }
        })
      );
      for (const item of results) {
        if (item) fetchedFiles.push(item);
      }
    }

    if (fetchedFiles.length === 0) {
      res.status(502).json({ error: 'دانلود محتوای فایل‌های مخزن ناموفق بود.' });
      return;
    }

    res.json({
      projectName: `${parsed.owner}/${parsed.repo}`,
      branch,
      description: repoMeta.description || '',
      files: fetchedFiles,
      truncated: allEntries.filter((e) => e.type === 'blob').length > candidateFiles.length,
    });
  } catch (err) {
    console.error('GitHub import error:', err);
    res.status(500).json({ error: 'خطا در اتصال به گیت‌هاب. لطفاً دوباره تلاش کنید.' });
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

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'medium',
      },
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
  } catch (err) {
    console.error('Explain API error:', err);
    const { status, message } = extractGeminiError(err);
    res.status(status).json({ error: message });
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
    console.error('TTS API error:', err);
    const { status, message } = extractGeminiError(err);
    res.status(status).json({ error: message });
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
