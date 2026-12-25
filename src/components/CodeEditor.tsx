import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  Eye,
  FileCode2,
  FolderInput,
  Github,
  Loader2,
  Pencil,
  Play,
  RotateCw,
  X,
} from 'lucide-react';
import type { CodeFile, DetectedFunction, Language, WalkthroughStep } from '../types';
import type { Translations } from '../i18n/translations';
import { getFileBadge } from '../utils/languages';
import { getTokenClassName, tokenizeLine } from '../utils/syntaxHighlighter';
import { computeFoldRanges, computeHiddenLines } from '../utils/codeFolding';

interface CodeEditorProps {
  t: Translations;
  language?: Language;
  openTabs: CodeFile[];
  activeFile: CodeFile | null;
  activeFileFunctions: DetectedFunction[];
  activeStep: WalkthroughStep | null;
  isAnalyzing: boolean;
  hasWorkspaceFiles: boolean;
  loadingFilePath?: string | null;
  fileLoadError?: string | null;
  focusedLocation?: { filePath: string; line: number; nonce: number } | null;
  onOpenImport: (tab: 'github' | 'local') => void;
  onSelectTab: (filePath: string) => void;
  onCloseTab: (filePath: string) => void;
  onTriggerFunctionPlay: (fn: DetectedFunction) => void;
  onUpdateFileContent: (filePath: string, content: string) => void;
  onRetryLoadFile?: (filePath: string) => void;
  ttsLoading?: boolean;
  ttsNoticeDismissed?: boolean;
  onDismissTtsNotice?: () => void;
}

export function CodeEditor({
  t,
  language = 'fa',
  openTabs,
  activeFile,
  activeFileFunctions,
  activeStep,
  isAnalyzing,
  hasWorkspaceFiles,
  loadingFilePath = null,
  fileLoadError = null,
  focusedLocation,
  onOpenImport,
  onSelectTab,
  onCloseTab,
  onTriggerFunctionPlay,
  onUpdateFileContent,
  onRetryLoadFile,
  ttsLoading = false,
  ttsNoticeDismissed = false,
  onDismissTtsNotice,
}: CodeEditorProps) {
  const isActiveFileUnloaded = Boolean(activeFile && activeFile.isLoaded === false);
  const isLoadingActiveFile = Boolean(activeFile && loadingFilePath === activeFile.path);
  const [editMode, setEditMode] = useState(false);
  const [hoveredLine, setHoveredLine] = useState<number | null>(null);
  const [foldedByFile, setFoldedByFile] = useState<Map<string, Set<number>>>(() => new Map());
  const activeLineRef = useRef<HTMLDivElement | null>(null);
  const focusedLineRef = useRef<HTMLDivElement | null>(null);

  const lines = useMemo(
    () => (activeFile ? activeFile.content.split('\n') : []),
    [activeFile]
  );

  const functionByStartLine = useMemo(() => {
    const map = new Map<number, DetectedFunction>();
    for (const fn of activeFileFunctions) {
      map.set(fn.startLine, fn);
    }
    return map;
  }, [activeFileFunctions]);

  const foldRanges = useMemo(
    () =>
      activeFile
        ? computeFoldRanges(activeFile.content, activeFile.language, activeFileFunctions)
        : new Map<number, number>(),
    [activeFile, activeFileFunctions]
  );

  const activeFoldedStarts = useMemo(() => {
    if (!activeFile) return new Set<number>();
    const raw = foldedByFile.get(activeFile.path);
    if (!raw || raw.size === 0) return new Set<number>();
    const valid = new Set<number>();
    for (const start of raw) {
      if (foldRanges.has(start)) valid.add(start);
    }
    return valid;
  }, [activeFile, foldedByFile, foldRanges]);

  const hiddenLines = useMemo(
    () => computeHiddenLines(foldRanges, activeFoldedStarts),
    [foldRanges, activeFoldedStarts]
  );

  const toggleFold = (startLine: number) => {
    if (!activeFile) return;
    setFoldedByFile((prev) => {
      const next = new Map(prev);
      const current = new Set(next.get(activeFile.path) || []);
      if (current.has(startLine)) {
        current.delete(startLine);
      } else {
        current.add(startLine);
      }
      next.set(activeFile.path, current);
      return next;
    });
  };

  const activeLineNumber =
    activeStep && activeFile && activeStep.filePath === activeFile.path
      ? activeStep.line
      : null;

  const focusedLineNumber =
    focusedLocation && activeFile && focusedLocation.filePath === activeFile.path
      ? focusedLocation.line
      : null;

  // Auto-unfold any block containing the active walkthrough line or Q&A focused line
  useEffect(() => {
    if (!activeFile) return;
    const targets = [activeLineNumber, focusedLineNumber].filter((n): n is number => n !== null);
    if (targets.length === 0) return;

    const raw = foldedByFile.get(activeFile.path);
    if (!raw || raw.size === 0) return;

    const toOpen: number[] = [];
    for (const start of raw) {
      const end = foldRanges.get(start);
      if (end && targets.some((ln) => ln > start && ln <= end)) {
        toOpen.push(start);
      }
    }
    if (toOpen.length === 0) return;

    setFoldedByFile((prev) => {
      const next = new Map(prev);
      const updated = new Set(next.get(activeFile.path) || []);
      for (const s of toOpen) updated.delete(s);
      next.set(activeFile.path, updated);
      return next;
    });
  }, [activeFile, activeLineNumber, focusedLineNumber, foldRanges, foldedByFile]);

  const activeFnRange = useMemo(() => {
    if (!activeStep || !activeFile || activeStep.filePath !== activeFile.path) return null;
    const match = activeFileFunctions.find((fn) => fn.name === activeStep.functionName);
    if (!match) return null;
    return { start: match.startLine, end: match.endLine };
  }, [activeStep, activeFile, activeFileFunctions]);

  // Smoothly switch back to interactive view when AI walks or Q&A jumps to a line
  useEffect(() => {
    if ((activeLineNumber !== null || focusedLineNumber !== null) && editMode) {
      setEditMode(false);
    }
  }, [activeLineNumber, focusedLineNumber, editMode]);

  // Auto-scroll smoothly to active execution line
  useEffect(() => {
    if (activeLineNumber !== null && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeLineNumber, activeFile?.path]);

  // Auto-scroll smoothly to line referenced by Ask Code answer
  useEffect(() => {
    if (focusedLineNumber !== null && focusedLineRef.current) {
      focusedLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [focusedLineNumber, focusedLocation?.nonce, activeFile?.path, activeFile?.isLoaded]);

  return (
    <section
      aria-label="Code editor"
      className="flex-1 min-h-0 flex flex-col bg-[#0D1117] overflow-hidden"
    >
      {/* Editor Tab Bar */}
      <div
        dir="ltr"
        className="h-9 shrink-0 flex items-center justify-between bg-[#0F141B] border-b border-[#232C3A] overflow-x-auto"
      >
        <div className="flex items-center h-full min-w-0" dir="ltr">
          {openTabs.map((tab) => {
            const isActive = activeFile?.path === tab.path;
            const badge = getFileBadge(tab.language);
            const isWalkingTab = activeStep?.filePath === tab.path;
            return (
              <div
                key={tab.path}
                className={`group h-full flex items-center gap-2 px-3 border-r border-[#232C3A] text-xs transition-colors shrink-0 ${
                  isActive
                    ? 'bg-[#0D1117] text-[#E6EDF3] border-b-2 border-b-emerald-500'
                    : 'bg-[#0F141B] text-[#8B98AB] hover:bg-[#141B24] hover:text-[#C4CEDB]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.path)}
                  className="flex items-center gap-1.5 code-font cursor-pointer whitespace-nowrap"
                >
                  <span className={`text-[10px] font-semibold ${badge.colorClass}`}>
                    {badge.short}
                  </span>
                  <span>{tab.name}</span>
                  {isWalkingTab && (
                    <span className="text-[10px] text-emerald-400" aria-label="Active trace">
                      ▶
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.path)}
                  aria-label={`Close ${tab.name}`}
                  className="p-0.5 rounded hover:bg-[#232C3A] text-[#6E7D91] hover:text-[#E6EDF3] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Toggle View / Edit */}
        {activeFile && (
          <div className="flex items-center gap-2 px-2.5 shrink-0">
            {activeFileFunctions.length > 0 && (
              <span className="hidden md:inline text-[11px] text-[#6E7D91] tabular-nums whitespace-nowrap">
                {t.functionsCount(activeFileFunctions.length)}
              </span>
            )}
            <button
              type="button"
              disabled={isActiveFileUnloaded}
              onClick={() => setEditMode((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                editMode && !isActiveFileUnloaded
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-[#8B98AB] hover:text-[#E6EDF3] hover:bg-[#1B2432]'
              }`}
            >
              {editMode && !isActiveFileUnloaded ? (
                <Eye className="w-3 h-3" />
              ) : (
                <Pencil className="w-3 h-3" />
              )}
              <span>{editMode && !isActiveFileUnloaded ? t.viewMode : t.editMode}</span>
            </button>
          </div>
        )}
      </div>

      {/* Breadcrumb bar */}
      {activeFile && (
        <div
          dir="ltr"
          className="h-7 shrink-0 px-3 flex items-center justify-between gap-2 bg-[#0D1117] border-b border-[#1A222E] text-[11px] text-[#6E7D91] code-font"
        >
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[#6E7D91]" />
            <span className="truncate">{activeFile.path}</span>
            {activeStep && activeStep.filePath === activeFile.path && (
              <>
                <span aria-hidden="true">/</span>
                <span className="text-emerald-400 truncate">{activeStep.functionName}()</span>
              </>
            )}
          </div>
          {!editMode && activeFileFunctions.length > 0 && (
            <div className="hidden sm:flex items-center gap-2 shrink-0">
              {activeFileFunctions.slice(0, 3).map((fn) => (
                <button
                  key={fn.id}
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => onTriggerFunctionPlay(fn)}
                  title={t.playFunctionTooltip(fn.name)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/12 hover:bg-emerald-500/25 text-emerald-300 text-[10px] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-2.5 h-2.5 fill-emerald-400 text-emerald-400" />
                  <span>{fn.name}()</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Code Viewport */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {ttsLoading && !ttsNoticeDismissed && (
          <div
            role="status"
            aria-live="polite"
            dir={language === 'fa' ? 'rtl' : 'ltr'}
            data-testid="tts-generating-popup"
            className="absolute top-8 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1.5rem)] flex items-center gap-3 px-4 py-2.5 rounded-lg bg-red-700/95 border border-red-400/75 text-white shadow-xl shadow-red-950/60 backdrop-blur-sm"
          >
            <Loader2 className="w-4 h-4 shrink-0 animate-spin text-red-100" />
            <span className="text-[13px] font-medium leading-5">
              {t.ttsGeneratingPopup}
            </span>
            <button
              type="button"
              onClick={() => onDismissTtsNotice?.()}
              aria-label={t.close}
              data-testid="tts-generating-popup-close"
              className="p-1 -me-1 rounded-md text-red-100 hover:text-white hover:bg-red-900/70 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

      {!activeFile ? (
        <div
          dir="auto"
          className="flex-1 flex flex-col items-center justify-center p-8 text-center"
        >
          <Code2 className="w-10 h-10 text-[#334155] mb-3" />
          <h2 className="text-sm font-medium text-[#C4CEDB] mb-1.5">
            {hasWorkspaceFiles ? t.emptyEditorTitle : t.emptyWorkspaceTitle}
          </h2>
          <p className="text-xs text-[#6E7D91] max-w-md leading-6">
            {hasWorkspaceFiles ? t.emptyEditorHint : t.emptyWorkspaceHint}
          </p>
          {!hasWorkspaceFiles && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenImport('github')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#042117] rounded-lg transition-colors cursor-pointer"
              >
                <Github className="w-3.5 h-3.5" />
                <span>{t.githubImport}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenImport('local')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B2432] hover:bg-[#243043] border border-[#2B3749] text-[#E6EDF3] rounded-lg transition-colors cursor-pointer"
              >
                <FolderInput className="w-3.5 h-3.5 text-sky-400" />
                <span>{t.uploadFolder}</span>
              </button>
            </div>
          )}
        </div>
      ) : isActiveFileUnloaded ? (
        <div
          dir={language === 'fa' ? 'rtl' : 'ltr'}
          className="flex-1 flex flex-col items-center justify-center p-8 text-center"
        >
          {isLoadingActiveFile ? (
            <>
              <Loader2 className="w-8 h-8 text-sky-400 animate-spin mb-3" />
              <p className="text-sm font-medium text-[#E6EDF3] mb-1">
                {language === 'fa'
                  ? 'در حال دریافت محتوای فایل از گیت‌هاب...'
                  : 'Loading file content from GitHub...'}
              </p>
              <p dir="ltr" className="text-xs text-[#6E7D91] code-font max-w-md truncate">
                {activeFile.path}
              </p>
            </>
          ) : fileLoadError ? (
            <>
              <AlertCircle className="w-8 h-8 text-amber-400 mb-3" />
              <p className="text-sm font-medium text-[#E6EDF3] mb-1.5">
                {language === 'fa'
                  ? 'دریافت این فایل ناموفق بود'
                  : 'Could not load this file'}
              </p>
              <p className="text-xs text-[#9AA7B8] max-w-md leading-6 mb-4">{fileLoadError}</p>
              {onRetryLoadFile && (
                <button
                  type="button"
                  onClick={() => onRetryLoadFile(activeFile.path)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B2432] hover:bg-[#243043] border border-[#2B3749] text-[#E6EDF3] rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 text-sky-400" />
                  <span>{language === 'fa' ? 'تلاش مجدد' : 'Retry'}</span>
                </button>
              )}
            </>
          ) : (
            <>
              <Download className="w-8 h-8 text-[#556478] mb-3" />
              <p className="text-sm font-medium text-[#C4CEDB] mb-1.5">
                {language === 'fa'
                  ? 'این فایل در حالت بارگذاری هوشمند است'
                  : 'This file is indexed in lazy mode'}
              </p>
              <p className="text-xs text-[#6E7D91] max-w-md leading-6 mb-4">
                {language === 'fa'
                  ? 'برای صرفه‌جویی در حافظه مخازن بزرگ، محتوای فایل‌ها فقط هنگام نیاز دریافت می‌شود.'
                  : 'File content is fetched on demand so giant repositories load instantly.'}
              </p>
              {onRetryLoadFile && (
                <button
                  type="button"
                  onClick={() => onRetryLoadFile(activeFile.path)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#042117] rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{language === 'fa' ? 'دریافت فایل' : 'Load file'}</span>
                </button>
              )}
            </>
          )}
        </div>
      ) : editMode ? (
        <textarea
          dir="ltr"
          value={activeFile.content}
          onChange={(e) => onUpdateFileContent(activeFile.path, e.target.value)}
          spellCheck={false}
          aria-label={`Edit ${activeFile.name}`}
          className="flex-1 w-full p-4 bg-[#0D1117] text-[#E6EDF3] text-[13px] leading-6 code-font resize-none focus:outline-none"
        />
      ) : (
        <div
          dir="ltr"
          className="group/editor flex-1 overflow-auto py-3 code-font text-[13px] leading-[1.68]"
          data-testid="code-editor-lines"
        >
          <div className="min-w-max">
            {lines.map((lineText, idx) => {
              const lineNum = idx + 1;
              if (hiddenLines.has(lineNum)) return null;

              const fn = functionByStartLine.get(lineNum);
              const foldEndLine = foldRanges.get(lineNum);
              const canFold = foldEndLine !== undefined;
              const isFolded = canFold && activeFoldedStarts.has(lineNum);
              const foldedCount = isFolded ? foldEndLine - lineNum : 0;

              const isActiveLine = activeLineNumber === lineNum;
              const isFocusedLine = !isActiveLine && focusedLineNumber === lineNum;
              const isInsideActiveFn =
                activeFnRange !== null &&
                lineNum >= activeFnRange.start &&
                lineNum <= activeFnRange.end;
              const isHovered = hoveredLine === lineNum;
              const isCallLine = isActiveLine && activeStep?.eventType === 'call';
              const isReturnLine = isActiveLine && activeStep?.eventType === 'return';

              const tokens = tokenizeLine(lineText, activeFile.language);

              return (
                <div
                  key={lineNum}
                  ref={isActiveLine ? activeLineRef : isFocusedLine ? focusedLineRef : null}
                  onMouseEnter={() => setHoveredLine(lineNum)}
                  onMouseLeave={() => setHoveredLine((prev) => (prev === lineNum ? null : prev))}
                  data-line-number={lineNum}
                  data-active-line={isActiveLine ? 'true' : undefined}
                  data-focused-line={isFocusedLine ? 'true' : undefined}
                  className={`group relative flex items-stretch px-2 transition-colors duration-150 ${
                    isActiveLine
                      ? isCallLine
                        ? 'bg-sky-500/18 animate-line-enter'
                        : isReturnLine
                        ? 'bg-amber-500/15 animate-line-enter'
                        : 'bg-emerald-500/16 animate-line-enter'
                      : isFocusedLine
                      ? 'bg-sky-500/20 ring-1 ring-inset ring-sky-400/40 animate-line-enter'
                      : isInsideActiveFn
                      ? 'bg-[#131B26]/65'
                      : fn && isHovered
                      ? 'bg-emerald-500/8'
                      : 'hover:bg-[#161E29]/60'
                  }`}
                >
                  {/* Gutter: Green Play button + line number + compact IDE fold chevron */}
                  <div
                    dir="ltr"
                    className="w-[92px] shrink-0 flex items-center justify-end gap-1.5 pr-2 pl-1 select-none"
                  >
                    {fn ? (
                      <button
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() => onTriggerFunctionPlay(fn)}
                        aria-label={t.playFunctionTooltip(fn.name)}
                        title={t.playFunctionTooltip(fn.name)}
                        data-testid={`play-fn-${fn.name}`}
                        className={`inline-flex items-center justify-center w-6 h-5 shrink-0 rounded transition-all duration-150 cursor-pointer disabled:opacity-40 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                          isHovered || isActiveLine
                            ? 'opacity-100 scale-100 bg-emerald-500 text-[#042117] shadow-sm shadow-emerald-500/30 hover:bg-emerald-400'
                            : 'opacity-70 group-hover:opacity-100 scale-95 group-hover:scale-100 bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500 hover:text-[#042117]'
                        }`}
                      >
                        <Play className="w-3 h-3 fill-current ml-0.5" />
                      </button>
                    ) : isActiveLine ? (
                      <span
                        className={`w-2 h-2 shrink-0 rounded-full ${
                          isCallLine
                            ? 'bg-sky-400'
                            : isReturnLine
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                        }`}
                        aria-hidden="true"
                      />
                    ) : (
                      <span className="w-6 shrink-0" aria-hidden="true" />
                    )}

                    <span
                      className={`text-[11px] tabular-nums w-7 shrink-0 text-right leading-none ${
                        isActiveLine
                          ? 'text-emerald-300 font-semibold'
                          : fn
                          ? 'text-[#8B98AB] group-hover:text-emerald-300'
                          : 'text-[#556478] group-hover:text-[#8B98AB]'
                      }`}
                    >
                      {lineNum}
                    </span>

                    {canFold ? (
                      <button
                        type="button"
                        onClick={() => toggleFold(lineNum)}
                        aria-label={isFolded ? `Expand lines ${lineNum}-${foldEndLine}` : `Collapse lines ${lineNum}-${foldEndLine}`}
                        aria-expanded={!isFolded}
                        data-testid={`fold-line-${lineNum}`}
                        className={`inline-flex items-center justify-center w-4 h-4 shrink-0 rounded transition-opacity duration-150 cursor-pointer focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400 ${
                          isFolded
                            ? 'opacity-100 text-sky-300 hover:bg-[#1E2A3A]'
                            : 'opacity-0 group-hover/editor:opacity-65 group-hover:opacity-100 text-[#8B98AB] hover:text-[#E6EDF3] hover:bg-[#1E2A3A]'
                        }`}
                      >
                        {isFolded ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    ) : (
                      <span className="w-4 shrink-0" aria-hidden="true" />
                    )}
                  </div>

                  {/* Syntax-highlighted code tokens */}
                  <div className="flex-1 whitespace-pre pe-6">
                    {tokens.length === 0 ? (
                      <span>{' '}</span>
                    ) : (
                      tokens.map((tok, tIdx) => (
                        <span key={tIdx} className={getTokenClassName(tok.type)}>
                          {tok.value}
                        </span>
                      ))
                    )}
                    {isFolded && (
                      <button
                        type="button"
                        onClick={() => toggleFold(lineNum)}
                        title={`Show ${foldedCount} hidden lines`}
                        className="ms-1.5 inline-flex items-center px-1.5 py-0 rounded bg-[#1B2432] hover:bg-[#263448] border border-[#2D3B4F] text-[10px] text-[#9AA7B8] hover:text-[#E6EDF3] leading-4 align-middle cursor-pointer"
                      >
                        ⋯ {foldedCount}
                      </button>
                    )}
                    {isActiveLine && activeStep && (
                      <span
                        className={`ms-4 text-[11px] font-sans inline-block ${
                          isCallLine
                            ? 'text-sky-300'
                            : isReturnLine
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {isCallLine && activeStep.callTarget
                          ? `↳ ${activeStep.callTarget}()`
                          : isReturnLine && activeStep.returnValue
                          ? `← ${activeStep.returnValue}`
                          : ''}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      </div>
    </section>
  );
}
