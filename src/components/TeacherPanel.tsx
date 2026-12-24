import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Compass,
  HelpCircle,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  Wrench,
} from 'lucide-react';
import type { Language, PlaybackStatus, WalkthroughResult, WalkthroughStep } from '../types';
import type { Translations } from '../i18n/translations';

interface TeacherPanelProps {
  t: Translations;
  language: Language;
  status: PlaybackStatus;
  walkthrough: WalkthroughResult | null;
  currentStepIndex: number;
  activeStep: WalkthroughStep | null;
  analyzingFnName: string;
  analyzingCount: number;
  errorMessage: string | null;
  ttsLoading: boolean;
  ttsSpeaking: boolean;
  ttsError: string | null;
  onJumpToStep: (index: number) => void;
  onRetryAudio: () => void;
  onRetryAnalysis: () => void;
  onOpenSampleInputEdit: () => void;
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
  errorMessage,
  ttsLoading,
  ttsSpeaking,
  ttsError,
  onJumpToStep,
  onRetryAudio,
  onRetryAnalysis,
  onOpenSampleInputEdit,
}: TeacherPanelProps) {
  return (
    <aside
      dir={language === 'fa' ? 'rtl' : 'ltr'}
      aria-label={t.teacherTitle}
      className="h-full flex flex-col bg-[#141B24] border-l border-[#232C3A] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-[#232C3A] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="text-xs font-semibold text-[#E6EDF3] truncate">{t.teacherTitle}</h2>
        </div>

        {/* Live Voice Equalizer when Gemini TTS is actively speaking */}
        {ttsSpeaking && (
          <div className="flex items-center gap-0.5 h-4" aria-label={t.ttsSpeaking}>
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
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Analyzing State */}
        {status === 'analyzing' && (
          <div className="py-10 px-3 text-center space-y-3 animate-fade-up">
            <Loader2 className="w-7 h-7 text-emerald-400 animate-spin mx-auto" />
            <p className="text-sm font-medium text-[#E6EDF3]">{t.analyzingTitle}</p>
            <p className="text-xs text-[#9AA7B8] leading-6">
              {t.analyzingSubtitle(analyzingFnName, analyzingCount)}
            </p>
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
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
                    <span className="truncate">{ttsError}</span>
                    <button
                      type="button"
                      onClick={onRetryAudio}
                      className="text-amber-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {t.retryAudio}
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
    </aside>
  );
}
