import { useEffect, useRef, useState, type DragEvent } from 'react';
import { FolderInput, Github, Loader2, Upload, X } from 'lucide-react';
import type { CodeFile, GitHubRepoMeta, Language } from '../types';
import type { Translations } from '../i18n/translations';
import {
  LOCAL_IMPORT_LIMITS,
  classifyLocalCandidates,
  collectDroppedEntries,
  detectLocalProjectName,
  readLocalFileAsTextSafe,
  type DropFileSystemEntry,
} from '../utils/localImporter';
import {
  computeExactPercent,
  computeResultTransferProgress,
  concatBytes,
  formatTransferSize,
  indexOfNewline,
  type GitHubImportProgress,
  type GitHubImportStage,
} from '../utils/importProgress';

interface GitHubImportPayload {
  error?: string;
  projectName?: string;
  owner?: string;
  repo?: string;
  branch?: string;
  subPath?: string;
  mode?: 'full' | 'lazy';
  truncated?: boolean;
  files?: CodeFile[];
  lazyFiles?: LazyFileTuple[];
  directories?: string[];
}

function getImportStageLabel(stage: GitHubImportStage, language: Language): string {
  if (language === 'fa') {
    switch (stage) {
      case 'resolving_repo':
        return 'در حال اتصال و بررسی مخزن گیت‌هاب...';
      case 'resolving_subpath':
        return 'در حال یافتن پوشه انتخاب‌شده...';
      case 'downloading_tarball':
        return 'در حال دانلود آرشیو مخزن...';
      case 'extracting_tarball':
        return 'در حال استخراج و پالایش فایل‌ها...';
      case 'downloading_tree':
        return 'در حال دریافت ساختار فایل‌ها از گیت‌هاب...';
      case 'scanning_subtrees':
        return 'در حال پیمایش زیرپوشه‌های باقی‌مانده...';
      case 'indexing_files':
        return 'در حال فهرست‌سازی فایل‌های پروژه...';
      case 'downloading_files':
        return 'در حال دریافت محتوای فایل‌ها...';
      case 'transferring_result':
        return 'در حال انتقال فهرست پروژه به مرورگر...';
      case 'complete':
        return 'آماده شد';
    }
  }
  switch (stage) {
    case 'resolving_repo':
      return 'Connecting and inspecting repository...';
    case 'resolving_subpath':
      return 'Locating selected subfolder...';
    case 'downloading_tarball':
      return 'Downloading repository archive...';
    case 'extracting_tarball':
      return 'Extracting and filtering source files...';
    case 'downloading_tree':
      return 'Fetching repository file tree...';
    case 'scanning_subtrees':
      return 'Scanning remaining subdirectories...';
    case 'indexing_files':
      return 'Indexing project files...';
    case 'downloading_files':
      return 'Downloading source files...';
    case 'transferring_result':
      return 'Transferring project index to browser...';
    case 'complete':
      return 'Complete';
  }
}

type LazyFileTuple = [path: string, language: string, size: number];

export interface LocalImportMeta {
  mode: 'full' | 'lazy';
  handles: Map<string, File>;
  skippedBinary: number;
  skippedLarge: number;
  truncated: boolean;
}

interface ImportModalProps {
  t: Translations;
  language: Language;
  initialTab: 'github' | 'local';
  onClose: () => void;
  onProjectLoaded: (
    projectName: string,
    files: CodeFile[],
    entryFile?: string,
    defaultSampleInput?: string,
    directories?: string[],
    githubMeta?: GitHubRepoMeta | null,
    localMeta?: LocalImportMeta | null
  ) => void;
}

export function ImportModal({
  t,
  language,
  initialTab,
  onClose,
  onProjectLoaded,
}: ImportModalProps) {
  const [tab, setTab] = useState<'github' | 'local'>(initialTab);
  const [githubUrl, setGithubUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [githubProgress, setGithubProgress] = useState<GitHubImportProgress | null>(null);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [localProgressPercent, setLocalProgressPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      importAbortRef.current?.abort();
    };
  }, []);

  const handleCloseModal = () => {
    importAbortRef.current?.abort();
    onClose();
  };

  const applyGitHubImportData = (data: GitHubImportPayload): boolean => {
    const isLazy = data.mode === 'lazy' && Array.isArray(data.lazyFiles);
    const loadedFiles: CodeFile[] = isLazy
      ? (data.lazyFiles || []).map(([filePath, lang, size]) => {
          const slash = filePath.lastIndexOf('/');
          return {
            id: filePath,
            path: filePath,
            name: slash === -1 ? filePath : filePath.slice(slash + 1),
            language: lang,
            content: '',
            isLoaded: false,
            size,
          };
        })
      : (data.files || []).map((f) => ({ ...f, isLoaded: true }));

    if (loadedFiles.length === 0 && !data.directories?.length) {
      setError(
        data.error ||
          (language === 'fa'
            ? 'دریافت مخزن گیت‌هاب ناموفق بود.'
            : 'GitHub import failed.')
      );
      return false;
    }

    const githubMeta: GitHubRepoMeta | null =
      data.owner && data.repo && data.branch
        ? {
            owner: data.owner,
            repo: data.repo,
            branch: data.branch,
            subPath: data.subPath || '',
            mode: isLazy ? 'lazy' : 'full',
            truncated: Boolean(data.truncated),
          }
        : null;

    onProjectLoaded(
      data.projectName || 'github-repo',
      loadedFiles,
      undefined,
      undefined,
      data.directories || [],
      githubMeta
    );
    onClose();
    return true;
  };

  const handleGitHubImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = githubUrl.trim();
    if (!trimmed) {
      setError(
        language === 'fa'
          ? 'لطفاً لینک مخزن گیت‌هاب را وارد کنید.'
          : 'Please enter a GitHub repository URL.'
      );
      return;
    }

    importAbortRef.current?.abort();
    const controller = new AbortController();
    importAbortRef.current = controller;

    const startedAt = Date.now();
    setLoading(true);
    setError(null);
    setGithubProgress({
      stage: 'resolving_repo',
      percent: null,
      percentExact: false,
      elapsedMs: 0,
    });

    try {
      const resp = await fetch('/api/github/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, stream: true }),
        signal: controller.signal,
      });

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/x-ndjson') || !resp.body) {
        let data: GitHubImportPayload = {};
        try {
          data = (await resp.json()) as GitHubImportPayload;
        } catch {
          // non-JSON proxy error
        }
        if (!resp.ok) {
          setError(
            data.error ||
              (language === 'fa'
                ? 'دریافت مخزن گیت‌هاب ناموفق بود.'
                : 'GitHub import failed.')
          );
          return;
        }
        applyGitHubImportData(data);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let pendingBytes: Uint8Array = new Uint8Array(0);
      let resultTotalBytes: number | null = null;
      let resultRawBytesReceived = 0;
      let lastTransferUiUpdate = 0;
      let finalPayload: GitHubImportPayload | null = null;
      let streamError: string | null = null;

      const handleLine = (lineBytes: Uint8Array) => {
        if (lineBytes.length === 0) return;
        const text = decoder.decode(lineBytes);
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(text) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.type === 'progress') {
          setGithubProgress({
            stage: (msg.stage as GitHubImportStage) || 'resolving_repo',
            percent: typeof msg.percent === 'number' ? msg.percent : null,
            percentExact: Boolean(msg.percentExact),
            receivedBytes: typeof msg.receivedBytes === 'number' ? msg.receivedBytes : undefined,
            totalBytes: typeof msg.totalBytes === 'number' ? msg.totalBytes : undefined,
            completedItems: typeof msg.completedItems === 'number' ? msg.completedItems : undefined,
            totalItems: typeof msg.totalItems === 'number' ? msg.totalItems : undefined,
            elapsedMs: typeof msg.elapsedMs === 'number' ? msg.elapsedMs : Date.now() - startedAt,
          });
        } else if (msg.type === 'result_start') {
          const total = typeof msg.totalBytes === 'number' && msg.totalBytes > 0 ? msg.totalBytes : null;
          resultTotalBytes = total;
          resultRawBytesReceived = 0;
          setGithubProgress({
            stage: 'transferring_result',
            percent: total ? 0 : null,
            percentExact: total !== null,
            receivedBytes: 0,
            totalBytes: total ?? undefined,
            elapsedMs: Date.now() - startedAt,
          });
        } else if (msg.type === 'result') {
          finalPayload = (msg.data as GitHubImportPayload) || null;
          resultTotalBytes = null;
          setGithubProgress({
            stage: 'complete',
            percent: 100,
            percentExact: true,
            elapsedMs: Date.now() - startedAt,
          });
        } else if (msg.type === 'error') {
          streamError =
            typeof msg.error === 'string' && msg.error
              ? msg.error
              : language === 'fa'
              ? 'دریافت مخزن گیت‌هاب ناموفق بود.'
              : 'GitHub import failed.';
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        if (resultTotalBytes !== null) {
          // Everything after `result_start\n` is the trailing result JSON line (exact byte tracking!)
          const nlIdx = indexOfNewline(value);
          if (nlIdx === -1) {
            resultRawBytesReceived += value.byteLength;
            pendingBytes = concatBytes(pendingBytes, value);
            const now = Date.now();
            if (now - lastTransferUiUpdate >= 60) {
              lastTransferUiUpdate = now;
              const t = computeResultTransferProgress(resultRawBytesReceived, resultTotalBytes);
              setGithubProgress({
                stage: 'transferring_result',
                percent: t.percent,
                percentExact: t.percent !== null,
                receivedBytes: t.receivedBytes,
                totalBytes: t.totalBytes,
                elapsedMs: now - startedAt,
              });
            }
          } else {
            const head = value.subarray(0, nlIdx);
            const tail = value.subarray(nlIdx + 1);
            const completeLine = concatBytes(pendingBytes, head);
            pendingBytes = new Uint8Array(0);
            handleLine(completeLine);
            if (tail.length > 0) {
              pendingBytes = concatBytes(pendingBytes, tail);
            }
          }
          continue;
        }

        pendingBytes = concatBytes(pendingBytes, value);
        while (true) {
          const nlIdx = indexOfNewline(pendingBytes);
          if (nlIdx === -1) break;
          const lineBytes = pendingBytes.subarray(0, nlIdx);
          pendingBytes = pendingBytes.subarray(nlIdx + 1);
          handleLine(lineBytes);
          if (resultTotalBytes !== null) {
            // Remaining bytes already belong to the trailing result JSON payload
            resultRawBytesReceived = pendingBytes.byteLength;
            break;
          }
        }
      }

      if (pendingBytes.byteLength > 0) {
        handleLine(pendingBytes);
      }

      if (controller.signal.aborted) return;

      if (streamError) {
        setError(streamError);
        return;
      }
      if (!finalPayload) {
        setError(
          language === 'fa'
            ? 'دریافت مخزن گیت‌هاب ناموفق بود.'
            : 'GitHub import failed.'
        );
        return;
      }
      applyGitHubImportData(finalPayload);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(
        language === 'fa'
          ? 'ارتباط با سرور برای دریافت مخزن برقرار نشد.'
          : 'Failed to reach the server to import the repository.'
      );
    } finally {
      if (importAbortRef.current === controller) {
        importAbortRef.current = null;
        setLoading(false);
        setGithubProgress(null);
      }
    }
  };

  const finalizeLocalCandidates = async (
    rawItems: Array<{ relativePath: string; file: File }>,
    extraDirectories: string[] = []
  ) => {
    const classified = classifyLocalCandidates(rawItems, extraDirectories);
    if (classified.entries.length === 0 && classified.directories.length === 0) {
      setError(
        language === 'fa'
          ? 'فایل کد متنی معتبری در انتخاب شما پیدا نشد.'
          : 'No readable source code files were found in your selection.'
      );
      return;
    }

    const projectName = detectLocalProjectName(classified.entries.map((e) => e.path));

    // Giant local repo fast-path: index metadata instantly & read files on demand from browser File handles!
    if (classified.mode === 'lazy') {
      const handles = new Map<string, File>();
      const lazyFiles: CodeFile[] = classified.entries.map((entry) => {
        handles.set(entry.path, entry.file);
        return {
          id: entry.path,
          path: entry.path,
          name: entry.name,
          language: entry.language,
          content: '',
          isLoaded: false,
          size: entry.size,
        };
      });

      onProjectLoaded(
        projectName,
        lazyFiles,
        undefined,
        undefined,
        classified.directories,
        null,
        {
          mode: 'lazy',
          handles,
          skippedBinary: classified.skippedBinary,
          skippedLarge: classified.skippedLarge,
          truncated: classified.truncated,
        }
      );
      onClose();
      return;
    }

    // Normal/medium local repo: read eagerly in parallel batches with null-byte binary protection
    const loaded: CodeFile[] = [];
    let skippedBinary = classified.skippedBinary;
    const total = classified.entries.length;
    const batchSize = LOCAL_IMPORT_LIMITS.readConcurrency;

    for (let i = 0; i < total; i += batchSize) {
      const batch = classified.entries.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async (entry) => {
          const readRes = await readLocalFileAsTextSafe(entry.file);
          if (!readRes.ok) {
            return null;
          }
          return {
            id: entry.path,
            path: entry.path,
            name: entry.name,
            language: entry.language,
            content: readRes.content,
            isLoaded: true,
            size: entry.size,
          } satisfies CodeFile;
        })
      );

      for (const item of batchResults) {
        if (!item) {
          skippedBinary += 1;
          continue;
        }
        loaded.push(item);
      }

      if (total > 20) {
        const done = Math.min(total, i + batch.length);
        setLocalProgressPercent(computeExactPercent(done, total));
        setProgressText(
          language === 'fa'
            ? `در حال خواندن فایل‌های محلی... (${done.toLocaleString()} / ${total.toLocaleString()})`
            : `Reading local files... (${done.toLocaleString()} / ${total.toLocaleString()})`
        );
      }
    }

    if (loaded.length === 0 && classified.directories.length === 0) {
      setError(
        language === 'fa'
          ? 'فایل کد متنی معتبری در انتخاب شما پیدا نشد.'
          : 'No readable source code files were found in your selection.'
      );
      return;
    }

    loaded.sort((a, b) => a.path.localeCompare(b.path));
    onProjectLoaded(
      projectName,
      loaded,
      undefined,
      undefined,
      classified.directories,
      null,
      {
        mode: 'full',
        handles: new Map(),
        skippedBinary,
        skippedLarge: classified.skippedLarge,
        truncated: classified.truncated,
      }
    );
    onClose();
  };

  const ingestFileList = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) return;

    setLoading(true);
    setProgressText(null);
    setLocalProgressPercent(null);
    setError(null);
    try {
      const rawItems = arr.map((file) => ({
        relativePath:
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
        file,
      }));
      await finalizeLocalCandidates(rawItems);
    } catch {
      setError(
        language === 'fa' ? 'خطا در خواندن فایل‌های محلی.' : 'Failed to read local files.'
      );
    } finally {
      setLoading(false);
      setProgressText(null);
      setLocalProgressPercent(null);
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);

    // Traverse dropped directories recursively via FileSystemEntry API (fixes Chrome/Firefox
    // dropping folders as empty 0-byte items and loops readEntries() past the 100-item cap!)
    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
      const rootEntries: DropFileSystemEntry[] = [];
      for (const item of Array.from(items)) {
        const withEntry = item as DataTransferItem & {
          webkitGetAsEntry?: () => DropFileSystemEntry | null;
        };
        if (typeof withEntry.webkitGetAsEntry === 'function') {
          const entry = withEntry.webkitGetAsEntry();
          if (entry) rootEntries.push(entry);
        }
      }

      if (rootEntries.length > 0) {
        setLoading(true);
        setError(null);
        setProgressText(
          language === 'fa' ? 'در حال پیمایش پوشه‌ها...' : 'Scanning dropped folders...'
        );
        try {
          const { files, directories } = await collectDroppedEntries(rootEntries);
          await finalizeLocalCandidates(files, directories);
        } catch {
          setError(
            language === 'fa' ? 'خطا در خواندن پوشه رهاشده.' : 'Failed to read dropped folder.'
          );
        } finally {
          setLoading(false);
          setProgressText(null);
          setLocalProgressPercent(null);
        }
        return;
      }
    }

    if (e.dataTransfer.files?.length) {
      await ingestFileList(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseModal();
      }}
    >
      <div className="w-full max-w-xl bg-[#141B24] border border-[#2A3546] rounded-xl shadow-2xl overflow-hidden animate-fade-up">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#232C3A] flex items-center justify-between">
          <h2 id="import-modal-title" className="text-sm font-semibold text-[#E6EDF3]">
            {t.importModalTitle}
          </h2>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label={t.close}
            className="p-1.5 rounded-md text-[#8B98AB] hover:text-[#E6EDF3] hover:bg-[#1B2432] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-[#232C3A] flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTab('github');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              tab === 'github'
                ? 'border-emerald-500 text-[#E6EDF3]'
                : 'border-transparent text-[#8B98AB] hover:text-[#E6EDF3]'
            }`}
          >
            <Github className="w-3.5 h-3.5" />
            <span>{t.importGithubTab}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('local');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              tab === 'local'
                ? 'border-emerald-500 text-[#E6EDF3]'
                : 'border-transparent text-[#8B98AB] hover:text-[#E6EDF3]'
            }`}
          >
            <FolderInput className="w-3.5 h-3.5" />
            <span>{t.importLocalTab}</span>
          </button>

        </div>

        {/* Content */}
        <div className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/12 border border-rose-500/30 text-xs text-rose-200 leading-5">
              {error}
            </div>
          )}

          {tab === 'github' && (
            <form onSubmit={handleGitHubImport} className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="github-repo-url" className="block text-xs text-[#C4CEDB]">
                  {t.githubUrlHint}
                </label>
                <input
                  id="github-repo-url"
                  dir="ltr"
                  type="url"
                  value={githubUrl}
                  disabled={loading}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder={t.githubUrlPlaceholder}
                  className="w-full px-3 py-2.5 text-sm code-font bg-[#0D1117] border border-[#2B3749] rounded-lg text-[#E6EDF3] placeholder:text-[#5C6B80] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-70"
                />
              </div>

              {loading && githubProgress && (
                <div
                  data-testid="github-import-progress"
                  className="p-3 rounded-lg bg-[#0D1117] border border-[#232C3A] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#C4CEDB] font-medium truncate">
                      {getImportStageLabel(githubProgress.stage, language)}
                    </span>
                    {githubProgress.percentExact && githubProgress.percent !== null ? (
                      <span className="code-font text-emerald-400 font-semibold tabular-nums shrink-0">
                        {githubProgress.percent}%
                      </span>
                    ) : (
                      <span className="code-font text-[#8B98AB] tabular-nums shrink-0">
                        {githubProgress.receivedBytes && githubProgress.receivedBytes > 0
                          ? formatTransferSize(githubProgress.receivedBytes)
                          : `${(githubProgress.elapsedMs / 1000).toFixed(1)}s`}
                      </span>
                    )}
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-[#1B2432] overflow-hidden">
                    {githubProgress.percentExact && githubProgress.percent !== null ? (
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-[width] duration-150 ease-out"
                        style={{ width: `${Math.max(2, githubProgress.percent)}%` }}
                      />
                    ) : (
                      <div className="h-full w-1/3 rounded-full bg-emerald-500/85 animate-indeterminate-bar" />
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#6E7D91]">
                    <span className="truncate">
                      {githubProgress.stage === 'scanning_subtrees' &&
                      typeof githubProgress.completedItems === 'number'
                        ? language === 'fa'
                          ? `${githubProgress.completedItems.toLocaleString()} مسیر پیدا شده`
                          : `${githubProgress.completedItems.toLocaleString()} paths discovered`
                        : typeof githubProgress.completedItems === 'number' &&
                          typeof githubProgress.totalItems === 'number'
                        ? `${githubProgress.completedItems.toLocaleString()} / ${githubProgress.totalItems.toLocaleString()}`
                        : typeof githubProgress.receivedBytes === 'number' &&
                          typeof githubProgress.totalBytes === 'number'
                        ? `${formatTransferSize(githubProgress.receivedBytes)} / ${formatTransferSize(githubProgress.totalBytes)}`
                        : language === 'fa'
                        ? 'حجم نهایی توسط گیت‌هاب اعلام نشده؛ پیشرفت واقعی نمایش داده می‌شود'
                        : 'Total size not reported by GitHub; showing live transfer'}
                    </span>
                    <span className="code-font tabular-nums shrink-0">
                      {(githubProgress.elapsedMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-2 text-xs font-medium text-[#9AA7B8] hover:text-[#E6EDF3] rounded-lg cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#042117] rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {loading
                      ? githubProgress?.percentExact && githubProgress.percent !== null
                        ? `${t.importingBtn} ${githubProgress.percent}%`
                        : t.importingBtn
                      : t.importBtn}
                  </span>
                </button>
              </div>
            </form>
          )}

          {tab === 'local' && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
                  dragging
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-[#2A3546] bg-[#0D1117]'
                }`}
              >
                <Upload className="w-8 h-8 text-[#6E7D91] mx-auto mb-3" />
                <p className="text-sm font-medium text-[#E6EDF3] mb-1">{t.localDropTitle}</p>
                <p className="text-xs text-[#6E7D91] mb-5">{t.localDropHint}</p>

                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => folderInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#042117] rounded-lg cursor-pointer"
                  >
                    <FolderInput className="w-3.5 h-3.5" />
                    <span>{t.chooseFolderBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => filesInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B2432] hover:bg-[#243043] border border-[#2B3749] text-[#E6EDF3] rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{t.chooseFilesBtn}</span>
                  </button>
                </div>

                {progressText && (
                  <div className="mt-4 max-w-sm mx-auto text-start space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-emerald-300">
                      <span className="inline-flex items-center gap-2 truncate">
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span className="truncate">{progressText}</span>
                      </span>
                      {localProgressPercent !== null && (
                        <span className="code-font font-semibold tabular-nums shrink-0">
                          {localProgressPercent}%
                        </span>
                      )}
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#1B2432] overflow-hidden">
                      {localProgressPercent !== null ? (
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-[width] duration-150 ease-out"
                          style={{ width: `${Math.max(2, localProgressPercent)}%` }}
                        />
                      ) : (
                        <div className="h-full w-1/3 rounded-full bg-emerald-500/85 animate-indeterminate-bar" />
                      )}
                    </div>
                  </div>
                )}

                {/* Hidden file inputs */}
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  webkitdirectory="true"
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files ? Array.from(e.target.files) : [];
                    e.currentTarget.value = '';
                    if (selected.length > 0) void ingestFileList(selected);
                  }}
                />
                <input
                  ref={filesInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files ? Array.from(e.target.files) : [];
                    e.currentTarget.value = '';
                    if (selected.length > 0) void ingestFileList(selected);
                  }}
                />
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
