# CodeStory Studio

> [!CAUTION]
> **Required Environment Setup — Read Before Running!**
>
> You **must** configure both of the following environment variables in your `.env` file (or your hosting provider's Secrets / Environment Variables) before using CodeStory Studio:
>
> ```env
> GEMINI_API_KEY=your_gemini_api_key_here
> GITHUB_TOKEN=your_github_personal_access_token_here
> ```
>
> - **`GEMINI_API_KEY`** *(Required)* — Powers line-by-line code walkthroughs, **Ask Code** Q&A, and voice narration.
> - **`GITHUB_TOKEN`** *(Strongly Required for GitHub Imports)* — Without a token, GitHub strictly limits unauthenticated requests to **60 requests/hour per shared IP**, which quickly triggers rate-limit errors when importing repositories. Create a free, read-only **Fine-grained Personal Access Token** (`Public repositories` access only) in GitHub **Settings → Developer settings → Personal access tokens** to increase the limit to **5,000 requests/hour**.
>
> *Both keys are read strictly on the server and are never exposed to the browser.*

CodeStory Studio is a dark, VS Code-style interactive web IDE that helps developers read, understand, and explore unfamiliar codebases without compiling or running them locally.

Import any public GitHub repository (or upload local folders/files), click **Play** on any function to hear a patient, line-by-line voice walkthrough with animated call flow tracing, or switch to **Ask Code** to query the repository strictly from its source code with clickable file and line references.

---

## Key Features

### 1. Recursive Project Explorer & Import
- **Full GitHub Repository Import (`POST /api/github/import`)**: Recursively fetches nested directories and readable source files from any public GitHub URL (including subfolder `/tree/<branch>/<path>` links) using a single-request tarball extractor with PAX/GNU LongLink support, empty-directory preservation, binary filtering, and an iterative BFS Git Trees API fallback.
- **Giant Repository Lazy-Index Mode (`POST /api/github/files`)**: Repositories over 60 MB (such as `rust-lang/rust`) or dense monorepos automatically switch to a lightweight metadata-only lazy index using GitHub's Trees API. File contents are fetched on demand from `raw.githubusercontent.com` (zero GitHub REST quota) whenever you open a file, jump to a citation, or ask a question in **Ask Code**. Targeted subfolder links (`/tree/<branch>/<path>`) resolve directly via subtree SHA without downloading the full repository archive.
- **Local Folder & File Upload**: Drag-and-drop or browse local folders and source files directly in the browser (up to 2,500 files / 20 MB total).
- **Collapsed by Default & Fast Explorer**: All folders start collapsed on import with `O(N)` tree building, capped live search (top 200 matches), and paginated huge folders so even 50,000+ file repositories stay responsive.

### 2. Interactive Code Editor
- **Syntax Highlighting**: Clean, high-contrast highlighting across TypeScript, JavaScript, Python, Go, Rust, Java, C/C++, HTML, CSS, JSON, YAML, Markdown, and more.
- **IDE Code Folding**: Subtle hover-revealed fold chevrons next to functions, multi-line `{ ... }` / `[ ... ]` blocks, and indentation blocks (Python/YAML), complete with clickable `⋯ N` collapsed indicators. Referenced or active walkthrough lines automatically unfold.
- **Per-Function Play Triggers**: Hovering any detected function reveals a green **Play** button in the gutter to launch a walkthrough starting from that function.
- **View & Edit Toggle**: Inspect code interactively or switch to raw edit mode for quick tweaks.

### 3. Voice Assistant — Line-by-Line Walkthroughs (`POST /api/explain` & `POST /api/tts`)
- **Cross-File Call Chain Collection**: Automatically traces called helper functions across multiple files (up to configurable depth) before sending the numbered bundle to Gemini.
- **Streaming Live Progress**: Real-time percentage bar, stage descriptions, step counter, received payload size, active model name, elapsed timer, and a per-function checklist.
- **Patient 3-Part Explanations**: Every step explains *what* the line does, *why* it is there, and *what* it is for, paired with a natural conversational script.
- **Gemini Voice Synthesis**: Natural spoken narration via `gemini-3.8-flash-lite-tts` with selectable voices (`Kore`, `Puck`, `Charon`, `Fenrir`, `Zephyr`), playback speed control, prefetching, auto-advance, and mute (text-only) mode.
- **Playback Controls**: Play/Pause, Previous, Next, Replay, keyboard shortcuts (`Space`, `←`, `→`, `Esc`), and an interactive execution timeline.

### 4. Stack Trace & Animated Call Graph
- **Live Call Stack & Variables**: Track active stack frames and see exactly which variables are created or updated at every step.
- **Animated SVG Call Graph**: Visualizes function call relationships with clickable nodes to jump straight to the relevant file and line.

### 5. Source-Grounded Code Q&A — Ask Code (`POST /api/ask-code`)
- **Dedicated Right-Panel Tab**: Click between **Voice Assistant** and **Ask Code** directly in the right panel header.
- **Bilingual Smart Retriever**: Maps both English identifiers and Persian software concepts (e.g., entry points, container creation, networking, configuration, auth, errors) to relevant files and functions using a compact repo path map and line-numbered excerpts.
- **Strict Grounding & Server Verification**: Answers are restricted to the loaded project's source files. Every cited file path is verified server-side against the workspace allowlist, and line numbers are clamped to real file bounds.
- **Clickable Source Reference Cards**: Clicking any citation opens the file tab, unfolds hidden blocks if needed, scrolls straight to the line, and highlights it in sky blue. Matching functions also show a green **Play** button to jump right into a voice walkthrough.

### 6. Settings & In-App Error Reporting
- **Connection Test & Live Model Selector (`GET /api/settings/status`, `POST /api/settings/test`)**: Verify your server-side Gemini connection, inspect latency, and choose from live account models.
- **In-App API & Rate-Limit Alerts**: Quota/Free Tier limits (e.g., `too_many_requests` with retry timing) and API errors are structured on the server and surfaced cleanly inside the app with a dismissible banner—including a one-click **Continue muted (text only)** action when TTS hits a daily quota—without flooding the terminal.
- **Bilingual Interface**: Toggle smoothly between **Persian (RTL)** and **English (LTR)** while keeping code, paths, and the 3-pane IDE layout strictly LTR.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide Icons
- **Backend**: Express 4 running on Node.js (`tsx server.ts` in development)
- **AI SDK**: `@google/genai` (Interactions API for structured code walkthroughs, source-grounded Q&A, and Gemini TTS)
- **Testing**: Built-in Node.js test runner (`node:test`) with `tsx`

---

## Getting Started

### Prerequisites
- Node.js 18+ (Node 22 recommended)
- A valid Gemini API key (`GEMINI_API_KEY`)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Create a `.env` file in the project root (or configure secrets in your hosting environment):

```env
GEMINI_API_KEY=your_gemini_api_key_here
GITHUB_TOKEN=your_github_personal_access_token_here
PORT=4000
```

> **Security note:** `GEMINI_API_KEY` and `GITHUB_TOKEN` are read strictly on the server and are never exposed to or entered through the browser UI.

### 3. Run in Development
```bash
npm run dev
```
The app starts on `http://localhost:4000` (or the port specified in `PORT`).

### 4. Production Build & Start
```bash
npm run build
npm start
```

---

## Available Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Starts Express + Vite middleware dev server (`tsx server.ts`) |
| `npm run build` | Builds the production client bundle into `dist/` |
| `npm start` | Starts the server in production mode (`node server.ts`) |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm run clean` | Removes `dist/` and `server.js` |

### Running Unit Tests
```bash
npx tsx --test server/githubImporter.test.ts src/utils/codeAnalyzer.test.ts src/utils/syntaxHighlighter.test.ts src/utils/codeFolding.test.ts src/utils/sourceRetriever.test.ts
```

---

## Project Structure

```text
├── server.ts                       # Express server, API routes & Vite middleware
├── server/
│   ├── githubImporter.ts           # Recursive GitHub tarball + BFS Tree importer
│   └── githubImporter.test.ts
├── src/
│   ├── App.tsx                     # Workspace state, playback loop, Q&A & alerts
│   ├── types.ts                    # Shared TypeScript interfaces
│   ├── i18n/translations.ts        # Persian (fa) and English (en) copy
│   ├── components/
│   │   ├── TopBar.tsx              # Header, project button, voice, language & settings
│   │   ├── AppAlertBanner.tsx      # Dismissible in-app API / rate-limit alert banner
│   │   ├── FileExplorer.tsx        # Collapsed-by-default recursive file tree
│   │   ├── CodeEditor.tsx          # Highlighted editor, Play triggers & folding
│   │   ├── PlaybackControls.tsx    # Step playback, speed, auto-advance & mute
│   │   ├── BottomPanel.tsx         # Call stack, live variables & animated SVG graph
│   │   ├── TeacherPanel.tsx        # Voice Assistant | Ask Code right panel
│   │   ├── CodeQAPanel.tsx         # Source-grounded Q&A chat & citation cards
│   │   ├── ImportModal.tsx         # GitHub URL & local folder/file upload modal
│   │   ├── SampleInputModal.tsx    # Optional sample input before walkthrough start
│   │   └── SettingsModal.tsx       # Server status, live connection test & model picker
│   └── utils/
│       ├── codeAnalyzer.ts         # Cross-file function & call-tree analyzer
│       ├── codeFolding.ts          # Brace & indentation fold-range detector
│       ├── sourceRetriever.ts      # Bilingual source-grounded context retriever
│       ├── syntaxHighlighter.ts    # Multi-language line tokenizer
│       └── languages.ts            # Language detection, badges, tree & preferences
├── vite.config.ts
└── package.json
```

---

## API Routes

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/github/import` | `POST` | Imports a public GitHub repo/subfolder (tarball full mode or lazy-index mode for giant repos) |
| `/api/github/files` | `POST` | Fetches 1–20 lazy-indexed file contents on demand from `raw.githubusercontent.com` |
| `/api/settings/status` | `GET` | Returns server key configuration status and default model IDs |
| `/api/settings/test` | `POST` | Tests live Gemini connectivity and returns available text models |
| `/api/explain` | `POST` | Generates structured line-by-line walkthroughs (supports NDJSON streaming) |
| `/api/ask-code` | `POST` | Answers questions strictly grounded in provided project files with verified citations |
| `/api/tts` | `POST` | Synthesizes spoken narration audio via `gemini-3.8-flash-lite-tts` |

---

## Keyboard Shortcuts

- `Space` — Play / Pause walkthrough
- `ArrowRight` — Next step
- `ArrowLeft` — Previous step
- `Escape` — Close open modals
