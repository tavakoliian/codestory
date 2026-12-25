import { useRef, useState, type DragEvent } from 'react';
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
  const [progressText, setProgressText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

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

    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/github/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      let data: {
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
      } = {};
      try {
        data = (await resp.json()) as typeof data;
      } catch {
        // non-JSON proxy error
      }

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

      if (!resp.ok || (loadedFiles.length === 0 && !data.directories?.length)) {
        setError(
          data.error ||
            (language === 'fa'
              ? 'دریافت مخزن گیت‌هاب ناموفق بود.'
              : 'GitHub import failed.')
        );
        return;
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
    } catch {
      setError(
        language === 'fa'
          ? 'ارتباط با سرور برای دریافت مخزن برقرار نشد.'
          : 'Failed to reach the server to import the repository.'
      );
    } finally {
      setLoading(false);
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

      if (total > 80) {
        const done = Math.min(total, i + batch.length);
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
        if (e.target === e.currentTarget) onClose();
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
            onClick={onClose}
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
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder={t.githubUrlPlaceholder}
                  className="w-full px-3 py-2.5 text-sm code-font bg-[#0D1117] border border-[#2B3749] rounded-lg text-[#E6EDF3] placeholder:text-[#5C6B80] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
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
                  <span>{loading ? t.importingBtn : t.importBtn}</span>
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
                  <p className="mt-4 inline-flex items-center gap-2 text-xs text-emerald-300">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{progressText}</span>
                  </p>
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
