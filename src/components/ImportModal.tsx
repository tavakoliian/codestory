import { useRef, useState, type DragEvent } from 'react';
import { FolderInput, Github, Loader2, Upload, X } from 'lucide-react';
import type { CodeFile, GitHubRepoMeta, Language } from '../types';
import type { Translations } from '../i18n/translations';
import { detectLanguage, isReadableTextExtension } from '../utils/languages';

type LazyFileTuple = [path: string, language: string, size: number];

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
    githubMeta?: GitHubRepoMeta | null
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
        setError(data.error || 'Import failed.');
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

  const ingestFileList = async (fileList: FileList | File[]) => {
    const MAX_LOCAL_FILES = 2500;
    const MAX_LOCAL_FILE_BYTES = 500 * 1024;
    const MAX_LOCAL_TOTAL_BYTES = 20 * 1024 * 1024;

    const arr = Array.from(fileList);
    const readable = arr.filter((file) => {
      const relPath =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      if (/(^|\/)(node_modules|\.git|__pycache__|\.venv|venv)(\/|$)/.test(relPath)) return false;
      if (file.size > MAX_LOCAL_FILE_BYTES) return false;
      return isReadableTextExtension(file.name);
    });

    if (readable.length === 0) {
      setError(
        language === 'fa'
          ? 'فایل کد متنی معتبری در انتخاب شما پیدا نشد.'
          : 'No readable source code files were found in your selection.'
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const loaded: CodeFile[] = [];
      const dirSet = new Set<string>();
      let totalBytes = 0;

      for (const file of readable.slice(0, MAX_LOCAL_FILES)) {
        if (totalBytes + file.size > MAX_LOCAL_TOTAL_BYTES) break;
        const rawPath =
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const cleanPath = rawPath.replace(/^\/+/, '');
        const parts = cleanPath.split('/');
        let built = '';
        for (let i = 0; i < parts.length - 1; i++) {
          built = built ? `${built}/${parts[i]}` : parts[i];
          dirSet.add(built);
        }
        const content = await file.text();
        totalBytes += file.size;
        loaded.push({
          id: cleanPath,
          path: cleanPath,
          name: file.name,
          language: detectLanguage(cleanPath),
          content,
          isLoaded: true,
          size: file.size,
        });
      }
      const rootFolder = loaded[0]?.path.includes('/')
        ? loaded[0].path.split('/')[0]
        : 'local-project';
      onProjectLoaded(
        rootFolder,
        loaded,
        undefined,
        undefined,
        Array.from(dirSet),
        null
      );
      onClose();
    } catch {
      setError(
        language === 'fa' ? 'خطا در خواندن فایل‌های محلی.' : 'Failed to read local files.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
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

                {/* Hidden file inputs */}
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  webkitdirectory="true"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void ingestFileList(e.target.files);
                  }}
                />
                <input
                  ref={filesInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void ingestFileList(e.target.files);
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
