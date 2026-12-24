import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Language, PlaybackStatus } from '../types';
import type { Translations } from '../i18n/translations';

interface PlaybackControlsProps {
  t: Translations;
  language: Language;
  status: PlaybackStatus;
  currentStepIndex: number;
  totalSteps: number;
  speechRate: number;
  autoAdvance: boolean;
  muted: boolean;
  ttsLoading: boolean;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReplay: () => void;
  onToggleAutoAdvance: () => void;
  onToggleMute: () => void;
  onRateChange: (rate: number) => void;
}

const RATES = [0.75, 1.0, 1.25, 1.5];

export function PlaybackControls({
  t,
  language,
  status,
  currentStepIndex,
  totalSteps,
  speechRate,
  autoAdvance,
  muted,
  ttsLoading,
  onPlayPause,
  onPrev,
  onNext,
  onReplay,
  onToggleAutoAdvance,
  onToggleMute,
  onRateChange,
}: PlaybackControlsProps) {
  const hasSteps = totalSteps > 0;
  const isPlaying = status === 'playing';
  const progressPct = hasSteps ? Math.round(((currentStepIndex + 1) / totalSteps) * 100) : 0;

  return (
    <div className="shrink-0 bg-[#0F141B] border-t border-[#232C3A] px-3 py-2 flex flex-col gap-1.5 select-none">
      {/* Slim progress rail */}
      {hasSteps && (
        <div className="w-full h-1 bg-[#1B2432] rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-transform duration-200 origin-left"
            style={{
              transform: `scaleX(${progressPct / 100})`,
            }}
          />
        </div>
      )}

      <div dir="ltr" className="flex flex-wrap items-center justify-between gap-2">
        {/* Transport buttons (always LTR order for universal media controls) */}
        <div className="flex items-center gap-1.5" dir="ltr">
          <button
            type="button"
            disabled={!hasSteps || currentStepIndex <= 0}
            onClick={onPrev}
            aria-label={t.prevStep}
            title={t.prevStep}
            className="p-1.5 rounded-md text-[#9AA7B8] hover:text-[#E6EDF3] hover:bg-[#1B2432] disabled:opacity-35 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={!hasSteps}
            onClick={onPlayPause}
            aria-label={isPlaying ? t.pause : t.play}
            title={isPlaying ? t.pause : t.play}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#042117] text-xs font-semibold disabled:opacity-35 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 fill-current" />
                <span>{t.pause}</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{t.play}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!hasSteps || currentStepIndex >= totalSteps - 1}
            onClick={onNext}
            aria-label={t.nextStep}
            title={t.nextStep}
            className="p-1.5 rounded-md text-[#9AA7B8] hover:text-[#E6EDF3] hover:bg-[#1B2432] disabled:opacity-35 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={!hasSteps}
            onClick={onReplay}
            aria-label={t.replayLine}
            title={t.replayLine}
            className="p-1.5 rounded-md text-[#9AA7B8] hover:text-[#E6EDF3] hover:bg-[#1B2432] disabled:opacity-35 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {hasSteps && (
            <span
              className="ms-2 text-xs text-[#9AA7B8] tabular-nums whitespace-nowrap"
              dir={language === 'fa' ? 'rtl' : 'ltr'}
            >
              {t.readyStep(currentStepIndex + 1, totalSteps)}
            </span>
          )}
        </div>

        {/* Right audio controls */}
        <div className="flex items-center gap-2">
          {ttsLoading && (
            <span className="text-[11px] text-sky-300 whitespace-nowrap">{t.ttsLoading}</span>
          )}

          <button
            type="button"
            onClick={onToggleAutoAdvance}
            aria-pressed={autoAdvance}
            className={`px-2 py-1 text-[11px] rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              autoAdvance
                ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                : 'border-[#232C3A] text-[#8B98AB] hover:text-[#E6EDF3]'
            }`}
          >
            {t.autoAdvance}
          </button>

          <select
            value={speechRate}
            onChange={(e) => onRateChange(Number(e.target.value))}
            aria-label={t.speed}
            className="bg-[#141B24] border border-[#232C3A] text-[#C4CEDB] text-[11px] rounded-md px-1.5 py-1 code-font cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500"
          >
            {RATES.map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? t.unmute : t.mute}
            title={muted ? t.unmute : t.mute}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              muted
                ? 'text-rose-400 bg-rose-500/12'
                : 'text-[#9AA7B8] hover:text-[#E6EDF3] hover:bg-[#1B2432]'
            }`}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
