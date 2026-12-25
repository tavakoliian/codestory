import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Circle,
  Compass,
  HelpCircle,
  Loader2,
  MessageSquareCode,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  Wrench,
} from 'lucide-react';
import type {
  AnalysisProgressState,
  AppAlert,
  CodeQAMessage,
  CodeReference,
  DetectedFunction,
  Language,
  PlaybackStatus,
  QAProgressState,
  RightPanelMode,
  WalkthroughResult,
  WalkthroughStep,
} from '../types';
import type { Translations } from '../i18n/translations';
import { CodeQAPanel } from './CodeQAPanel';

interface TeacherPanelProps {
  t: Translations;
  language: Language;
  status: PlaybackStatus;
  walkthrough: WalkthroughResult | null;
  currentStepIndex: number;
  activeStep: WalkthroughStep | null;
  analyzingFnName: string;
  analyzingCount: number;
  analysisProgress: AnalysisProgressState | null;
  errorMessage: string | null;
  ttsLoading: boolean;
  ttsSpeaking: boolean;
  ttsError: string | null;
  onJumpToStep: (index: number) => void;
  onRetryAudio: () => void;
  onRetryAnalysis: () => void;
  onOpenSampleInputEdit: () => void;
  panelMode: RightPanelMode;
  onPanelModeChange: (mode: RightPanelMode) => void;
  hasWorkspaceFiles: boolean;
  totalFilesCount: number;
  qaMessages: CodeQAMessage[];
  qaLoading: boolean;
  qaProgress?: QAProgressState | null;
  qaError: string | null;
  activeModel: string;
  allFunctions: DetectedFunction[];
  onAskCode: (question: string) => void;
  onClearQA: () => void;
  onJumpToReference: (ref: CodeReference) => void;
  onPlayFunction: (fn: DetectedFunction) => void;
  onOpenImport: (tab: 'github' | 'local') => void;
  onAlert?: (alert: AppAlert) => void;
}

export function TeacherPanel({
  t,
  language,
  status,
  walkthrough,
  currentStepIndex,
  activeStep,
  analyzingFnName,
  analyzingCount,
  analysisProgress,
  errorMessage,
  ttsLoading,
  ttsSpeaking,
  ttsError,
  onJumpToStep,
  onRetryAudio,
  onRetryAnalysis,
  onOpenSampleInputEdit,
  panelMode,
  onPanelModeChange,
  hasWorkspaceFiles,
  totalFilesCount,
  qaMessages,
  qaLoading,
  qaProgress,
  qaError,
  activeModel,
  allFunctions,
  onAskCode,
  onClearQA,
  onJumpToReference,
  onPlayFunction,
  onOpenImport,
  onAlert,
}: TeacherPanelProps) {
  const formatElapsed = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };
  return (
    <aside
      dir={language === 'fa' ? 'rtl' : 'ltr'}
      aria-label={t.teacherTitle}
      className="h-full flex flex-col bg-[#141B24] border-l border-[#232C3A] overflow-hidden"
    >
      {/* Header with clickable tabs: دستیار صوتی | پرسش از کد */}
      <div className="px-3 border-b border-[#232C3A] flex items-center justify-between gap-2 shrink-0 min-h-[42px]">
        <nav
          aria-label={panelMode === 'voice' ? t.teacherTitle : t.askCodeTab}
          className="flex items-center gap-2 min-w-0"
        >
          <button
            type="button"
            onClick={() => onPanelModeChange('voice')}
            aria-pressed={panelMode === 'voice'}
            data-testid="tab-voice-assistant"
            className={`relative py-2.5 px-1 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              panelMode === 'voice'
                ? 'text-[#E6EDF3]'
                : 'text-[#8B98AB] hover:text-[#C4CEDB]'
            }`}
          >
            <Volume2
              className={`w-3.5 h-3.5 shrink-0 ${
                panelMode === 'voice' ? 'text-emerald-400' : 'text-[#6E7D91]'
              }`}
            />
            <span>{t.teacherTitle}</span>
            {panelMode === 'voice' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-emerald-400" />
            )}
          </button>

          <span className="w-px h-4 bg-[#2A3546] shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => onPanelModeChange('qa')}
            aria-pressed={panelMode === 'qa'}
            data-testid="tab-ask-code"
            className={`relative py-2.5 px-1 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              panelMode === 'qa'
                ? 'text-[#E6EDF3]'
                : 'text-[#8B98AB] hover:text-[#C4CEDB]'
            }`}
          >
            <MessageSquareCode
              className={`w-3.5 h-3.5 shrink-0 ${
                panelMode === 'qa' ? 'text-sky-400' : 'text-[#6E7D91]'
              }`}
            />
            <span>{t.askCodeTab}</span>
            {panelMode === 'qa' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-sky-400" />
            )}
          </button>
        </nav>

        {/* Live Voice Equalizer when Gemini TTS is actively speaking */}
        {ttsSpeaking && (
          <div className="flex items-center gap-0.5 h-4 shrink-0" aria-label={t.ttsSpeaking}>
            <span className="w-0.5 h-3.5 bg-emerald-400 rounded-full animate-voice-bar" />
            <span
              className="w-0.5 h-3.5 bg-emerald-400 rounded-full animate-voice-bar"
              style={{ animationDelay: '160ms' }}
            />
            <span
              className="w-0.5 h-3.5 bg-emerald-400 rounded-full animate-voice-bar"
              style={{ animationDelay: '320ms' }}
            />
            <span
              className="w-0.5 h-3.5 bg-emerald-400 rounded-full animate-voice-bar"
              style={{ animationDelay: '480ms' }}
            />
          </div>
        )}
      </div>

      {/* Body */}
      {panelMode === 'qa' ? (
        <CodeQAPanel
          t={t}
          language={language}
          hasWorkspaceFiles={hasWorkspaceFiles}
          totalFilesCount={totalFilesCount}
          messages={qaMessages}
          loading={qaLoading}
          qaProgress={qaProgress}
          error={qaError}
          activeModel={activeModel}
          allFunctions={allFunctions}
          onAsk={onAskCode}
          onClear={onClearQA}
          onJumpToReference={onJumpToReference}
          onPlayFunction={onPlayFunction}
          onOpenImport={onOpenImport}
          onAlert={onAlert}
        />
      ) : (
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Analyzing State with live progress report */}
        {status === 'analyzing' && (
          <div className="space-y-4 animate-fade-up">
            <div className="p-3.5 rounded-xl bg-[#0F141B] border border-[#232C3A] space-y-3">
              {/* Title + Percentage */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
                  <p className="text-xs font-semibold text-[#E6EDF3] truncate">
                    {t.analyzingTitle}
                  </p>
                </div>
                <span className="text-sm font-bold text-emerald-400 tabular-nums shrink-0" dir="ltr">
                  {analysisProgress?.percent ?? 8}%
                </span>
              </div>

              {/* Progress bar */}
              <div
                dir="ltr"
                className="w-full h-2 rounded-full bg-[#1B2432] overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={analysisProgress?.percent ?? 8}
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-400 transition-[width] duration-300 ease-out"
                  style={{ width: `${Math.max(4, Math.min(100, analysisProgress?.percent ?? 8))}%` }}
                />
              </div>

              {/* Active stage description */}
              <p className="text-xs text-[#C4CEDB] leading-5">
                {analysisProgress
                  ? t.analysisStages[analysisProgress.stage]
                  : t.analyzingSubtitle(analyzingFnName, analyzingCount)}
              </p>

              {/* Compact telemetry row: steps generated / KB / elapsed / model */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E2736] text-[11px] text-[#8B98AB]">
                <div className="flex items-center gap-2 flex-wrap">
                  {analysisProgress && analysisProgress.stepsGenerated > 0 && (
                    <span className="text-emerald-300 font-medium tabular-nums">
                      {t.stepsGeneratedLabel(analysisProgress.stepsGenerated)}
                    </span>
                  )}
                  {analysisProgress && analysisProgress.charsReceived > 0 && (
                    <span className="tabular-nums code-font" dir="ltr">
                      {(analysisProgress.charsReceived / 1024).toFixed(1)} KB
                    </span>
                  )}
                  {analysisProgress && (
                    <span className="code-font text-[#6E7D91]" dir="ltr">
                      {analysisProgress.model}
                    </span>
                  )}
                </div>
                <span className="tabular-nums code-font text-[#9AA7B8]" dir="ltr">
                  {formatElapsed(analysisProgress?.elapsedSeconds ?? 0)}
                </span>
              </div>
            </div>

            {/* Live checklist of functions in the call chain */}
            {analysisProgress && analysisProgress.functions.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#8B98AB]">
                  <span className="font-semibold">
                    {t.functionsQueueLabel(
                      analysisProgress.completedFunctions.length,
                      analysisProgress.functions.length
                    )}
                  </span>
                </div>

                <div className="space-y-1 max-h-[340px] overflow-y-auto pe-0.5">
                  {analysisProgress.functions.map((fn, idx) => {
                    const isDone = analysisProgress.completedFunctions.includes(fn.name);
                    const isActive =
                      !isDone &&
                      (analysisProgress.activeFunction === fn.name ||
                        (!analysisProgress.activeFunction && idx === 0));
                    return (
                      <div
                        key={`${fn.filePath}:${fn.name}:${idx}`}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border transition-colors ${
                          isActive
                            ? 'bg-emerald-500/10 border-emerald-500/35 text-[#E6EDF3]'
                            : isDone
                            ? 'bg-[#0F141B] border-[#232C3A] text-[#C4CEDB]'
                            : 'bg-[#0D1117]/60 border-[#1C2533] text-[#6E7D91]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isDone ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : isActive ? (
                            <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-[#3E4C61] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs code-font truncate" dir="ltr">
                              {fn.name}()
                            </p>
                            <p className="text-[10px] text-[#6E7D91] code-font truncate" dir="ltr">
                              {fn.filePath}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`text-[10px] shrink-0 ${
                            isDone
                              ? 'text-emerald-400'
                              : isActive
                              ? 'text-emerald-300 font-medium'
                              : 'text-[#5C6B80]'
                          }`}
                        >
                          {isDone ? t.doneLabel : isActive ? t.processingLabel : t.queuedLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Error State */}
        {status === 'error' && errorMessage && (
          <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 space-y-3 animate-fade-up">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs text-rose-200 leading-6">{errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={onRetryAnalysis}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-medium transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.retry}</span>
            </button>
          </div>
        )}

        {/* Empty / Ready State */}
        {!walkthrough && status === 'idle' && (
          <div className="py-8 px-2 text-center space-y-3">
            <BookOpen className="w-8 h-8 text-[#3E4C61] mx-auto" />
            <h3 className="text-sm font-semibold text-[#E6EDF3]">{t.teacherEmptyTitle}</h3>
            <p className="text-xs text-[#9AA7B8] leading-6 max-w-[280px] mx-auto">
              {t.teacherEmptyBody}
            </p>
          </div>
        )}

        {/* Walkthrough Active Content */}
        {walkthrough && status !== 'analyzing' && (
          <>
            {/* Overview Story */}
            <div className="space-y-2 pb-3 border-b border-[#232C3A]">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#E6EDF3] leading-snug">
                  {walkthrough.title}
                </h3>
                <button
                  type="button"
                  onClick={onOpenSampleInputEdit}
                  title={t.editSampleInput}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[#9AA7B8] hover:text-[#E6EDF3] hover:bg-[#1B2432] transition-colors shrink-0 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span className="hidden xl:inline">{t.editSampleInput}</span>
                </button>
              </div>
              <p className="text-[11px] text-emerald-300 font-medium">{t.storyOverview}</p>
              <p className="text-xs text-[#C4CEDB] leading-6">{walkthrough.storyOverview}</p>
              {walkthrough.sampleInputSummary && (
                <div className="pt-1.5">
                  <span className="text-[11px] text-[#6E7D91]">{t.sampleInputLabel}: </span>
                  <span className="text-[11px] text-[#9AA7B8] code-font">
                    {walkthrough.sampleInputSummary}
                  </span>
                </div>
              )}
            </div>

            {/* Active Step Explanation Card */}
            {activeStep && (
              <div className="space-y-3 animate-fade-up" key={currentStepIndex}>
                {/* Step header metadata (unboxed clean text with separator) */}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#8B98AB]">
                    <span className="text-emerald-300 font-medium">
                      {t.eventLabels[activeStep.eventType]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="code-font text-[#C4CEDB]">
                      {activeStep.functionName}():{activeStep.line}
                    </span>
                  </div>
                  <h4 className="text-sm font-semibold text-[#E6EDF3] leading-6">
                    {activeStep.actionTitle}
                  </h4>
                </div>

                {/* Audio error / retry helper */}
                {ttsError && (
                  <div className="px-3 py-2.5 rounded-lg bg-amber-500/12 border border-amber-500/30 text-[11px] text-amber-100 space-y-2">
                    <p className="leading-5 break-words">{ttsError}</p>
                    <button
                      type="button"
                      onClick={onRetryAudio}
                      className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 hover:underline whitespace-nowrap cursor-pointer font-medium"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{t.retryAudio}</span>
                    </button>
                  </div>
                )}

                {ttsLoading && !ttsError && (
                  <p className="text-[11px] text-sky-300 flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>{t.ttsLoading}</span>
                  </p>
                )}

                {/* Patient Teacher 3-Part Breakdown */}
                <div className="space-y-2.5">
                  <div className="p-3 rounded-lg bg-[#0F141B] border border-[#232C3A] space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                      <Wrench className="w-3.5 h-3.5" />
                      <span>{t.whatItDoes}</span>
                    </div>
                    <p className="text-xs text-[#E6EDF3] leading-6">{activeStep.whatItDoes}</p>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0F141B] border border-[#232C3A] space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-400">
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>{t.whyItIsHere}</span>
                    </div>
                    <p className="text-xs text-[#C4CEDB] leading-6">{activeStep.whyItIsHere}</p>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0F141B] border border-[#232C3A] space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-400">
                      <Compass className="w-3.5 h-3.5" />
                      <span>{t.whatItIsFor}</span>
                    </div>
                    <p className="text-xs text-[#C4CEDB] leading-6">{activeStep.whatItIsFor}</p>
                  </div>
                </div>

                {/* Finished Banner */}
                {status === 'finished' && (
                  <div className="p-3 rounded-lg bg-emerald-500/12 border border-emerald-500/30 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{t.finishedBanner}</span>
                    </div>
                    {walkthrough.finalReturnValue && (
                      <p className="text-[11px] text-[#C4CEDB]">
                        <span>{t.finalResult}: </span>
                        <span className="code-font text-emerald-200">
                          {walkthrough.finalReturnValue}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Interactive Execution Timeline */}
            <div className="pt-3 border-t border-[#232C3A] space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-[11px] font-semibold text-[#8B98AB]">{t.timelineTitle}</h4>
                <span className="text-[11px] text-[#6E7D91] tabular-nums">
                  {walkthrough.steps.length}
                </span>
              </div>
              <div className="space-y-1">
                {walkthrough.steps.map((step, idx) => {
                  const isCurrent = idx === currentStepIndex;
                  const isVisited = idx < currentStepIndex;
                  return (
                    <button
                      key={`${step.stepNumber}-${idx}`}
                      type="button"
                      onClick={() => onJumpToStep(idx)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-start transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-emerald-500/15 text-[#E6EDF3]'
                          : isVisited
                          ? 'text-[#9AA7B8] hover:bg-[#1B2432]'
                          : 'text-[#6E7D91] hover:bg-[#1B2432] hover:text-[#C4CEDB]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-[10px] tabular-nums w-5 shrink-0 ${
                            isCurrent ? 'text-emerald-400 font-semibold' : 'text-[#6E7D91]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="text-xs truncate">{step.actionTitle}</span>
                      </div>
                      <span className="text-[10px] code-font text-[#6E7D91] shrink-0">
                        :{step.line}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
      )}
    </aside>
  );
}
