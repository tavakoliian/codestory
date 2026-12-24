import { useRef, useState, type DragEvent } from 'react';
import { FolderInput, Github, Loader2, Sparkles, Upload, X } from 'lucide-react';
import type { CodeFile, Language, SampleProject } from '../types';
import type { Translations } from '../i18n/translations';
import { SAMPLE_PROJECTS } from '../data/samples';
import { detectLanguage, isReadableTextExtension } from '../utils/languages';

interface ImportModalProps {
  t: Translations;
  language: Language;
  initialTab: 'github' | 'local' | 'samples';
  onClose: () => void;
  onProjectLoaded: (
    projectName: string,
    files: CodeFile[],
    entryFile?: string,
    defaultSampleInput?: string
  ) => void;
}

export function ImportModal({
  t,
  language,
  initialTab,
  onClose,
  onProjectLoaded,
}: ImportModalProps) {
  const [tab, setTab] = useState<'github' | 'local' | 'samples'>(initialTab);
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
      const data = (await resp.json()) as {
        error?: string;
        projectName?: string;
        files?: CodeFile[];
      };
      if (!resp.ok || !data.files?.length) {
        setError(data.error || 'Import failed.');
        return;
      }
      onProjectLoaded(data.projectName || 'github-repo', data.files);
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
    const arr = Array.from(fileList);
    const readable = arr.filter((file) => {
      const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      if (relPath.includes('node_modules/') || relPath.includes('.git/')) return false;
      if (file.size > 200000) return false;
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
      for (const file of readable.slice(0, 60)) {
        const rawPath =
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const cleanPath = rawPath.replace(/^\/+/, '');
        const content = await file.text();
        loaded.push({
          id: cleanPath,
          path: cleanPath,
          name: file.name,
          language: detectLanguage(cleanPath),
          content,
        });
      }
      const rootFolder = loaded[0]?.path.includes('/')
        ? loaded[0].path.split('/')[0]
        : 'local-project';
      onProjectLoaded(rootFolder, loaded);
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

  const handlePickSample = (sample: SampleProject) => {
    onProjectLoaded(
      sample.name[language],
      sample.files,
      sample.entryFile,
      sample.defaultSampleInput[language]
    );
    onClose();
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

          <button
            type="button"
            onClick={() => {
              setTab('samples');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              tab === 'samples'
                ? 'border-emerald-500 text-[#E6EDF3]'
                : 'border-transparent text-[#8B98AB] hover:text-[#E6EDF3]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t.importSamplesTab}</span>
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

          {tab === 'samples' && (
            <div className="space-y-2.5">
              {SAMPLE_PROJECTS.map((sample) => (
                <div
                  key={sample.id}
                  className="p-3.5 rounded-lg bg-[#0D1117] border border-[#232C3A] flex items-center justify-between gap-4 hover:border-[#3A4960] transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-[#E6EDF3]">{sample.name[language]}</span>
                      <span aria-hidden="true" className="text-[#4F5D70]">
                        ·
                      </span>
                      <span className="text-[#6E7D91] code-font">{sample.files.length} files</span>
                    </div>
                    <p className="text-xs text-[#8B98AB] leading-5">{sample.description[language]}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePickSample(sample)}
                    className="px-3.5 py-2 text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-[#042117] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t.loadSampleBtn}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
