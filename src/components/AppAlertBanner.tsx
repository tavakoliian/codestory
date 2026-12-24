import { AlertTriangle, VolumeX, X } from 'lucide-react';
import type { AppAlert, Language } from '../types';

interface AppAlertBannerProps {
  alert: AppAlert;
  language: Language;
  onDismiss: () => void;
  onMuteAndContinue?: () => void;
}

export function AppAlertBanner({
  alert,
  language,
  onDismiss,
  onMuteAndContinue,
}: AppAlertBannerProps) {
  const isWarning = alert.severity === 'warning' || alert.isQuotaExceeded;

  return (
    <div
      role="alert"
      dir={language === 'fa' ? 'rtl' : 'ltr'}
      data-testid="app-alert-banner"
      className={`shrink-0 px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2.5 text-xs ${
        isWarning
          ? 'bg-amber-500/12 border-amber-500/35 text-amber-100'
          : 'bg-rose-500/12 border-rose-500/35 text-rose-100'
      }`}
    >
      <div className="flex items-start gap-2 min-w-0 flex-1">
        <AlertTriangle
          className={`w-4 h-4 shrink-0 mt-0.5 ${
            isWarning ? 'text-amber-400' : 'text-rose-400'
          }`}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="leading-5 break-words">{alert.message}</p>
          {(alert.code || alert.model || alert.retryAfter) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] code-font opacity-85">
              {alert.code && <span dir="ltr">{alert.code}</span>}
              {alert.model && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr">{alert.model}</span>
                </>
              )}
              {alert.retryAfter && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr">retry in {alert.retryAfter}</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {alert.source === 'tts' && onMuteAndContinue && (
          <button
            type="button"
            onClick={onMuteAndContinue}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <VolumeX className="w-3.5 h-3.5" />
            <span>{language === 'fa' ? 'ادامه بدون صدا (فقط متن)' : 'Continue muted (text only)'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onDismiss}
          aria-label={language === 'fa' ? 'بستن پیام' : 'Dismiss alert'}
          className="p-1 rounded hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
