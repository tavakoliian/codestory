import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  PlugZap,
  X,
} from 'lucide-react';
import type { Language, ModelOption } from '../types';
import type { Translations } from '../i18n/translations';

interface SettingsModalProps {
  t: Translations;
  language: Language;
  activeModel: string;
  onSaveModel: (modelId: string) => void;
  onClose: () => void;
}

type ConnectionState = 'idle' | 'testing' | 'connected' | 'error';

export function SettingsModal({
  t,
  language,
  activeModel,
  onSaveModel,
  onClose,
}: SettingsModalProps) {
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('idle');
  const [latencyMs, setLatencyMs] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>(activeModel);

  useEffect(() => {
    let active = true;
    fetch('/api/settings/status')
      .then((res) => res.json())
      .then((data: { keyConfigured?: boolean }) => {
        if (!active) return;
        setKeyConfigured(Boolean(data.keyConfigured));
      })
      .catch(() => {
        if (!active) return;
        setKeyConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleTestConnection = async () => {
    setConnectionState('testing');
    setErrorMessage(null);
    try {
      const resp = await fetch('/api/settings/test', {
        method: 'POST',
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        keyConfigured?: boolean;
        latencyMs?: number;
        models?: ModelOption[];
        error?: string;
      };

      if (typeof data.keyConfigured === 'boolean') {
        setKeyConfigured(data.keyConfigured);
      }

      if (!resp.ok || !data.ok) {
        setConnectionState('error');
        setErrorMessage(
          data.error ||
            (language === 'fa'
              ? 'برقراری اتصال به Gemini ناموفق بود.'
              : 'Failed to connect to Gemini.')
        );
        return;
      }

      const fetchedModels = Array.isArray(data.models) ? data.models : [];
      setModels(fetchedModels);
      setLatencyMs(typeof data.latencyMs === 'number' ? data.latencyMs : 0);
      setConnectionState('connected');

      if (
        fetchedModels.length > 0 &&
        !fetchedModels.some((m) => m.id === selectedModel)
      ) {
        setSelectedModel(fetchedModels[0].id);
      }
    } catch {
      setConnectionState('error');
      setErrorMessage(
        language === 'fa'
          ? 'ارتباط با سرور برای تست اتصال برقرار نشد.'
          : 'Unable to reach the server to test the connection.'
      );
    }
  };

  const handleSave = () => {
    onSaveModel(selectedModel);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        dir={language === 'fa' ? 'rtl' : 'ltr'}
        className="w-full max-w-lg bg-[#141B24] border border-[#2A3546] rounded-xl shadow-2xl overflow-hidden animate-fade-up"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#232C3A] flex items-center justify-between gap-2">
          <h2 id="settings-modal-title" className="text-sm font-semibold text-[#E6EDF3]">
            {t.settingsTitle}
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

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Server API key status (read-only) */}
          <div className="p-4 rounded-lg bg-[#0D1117] border border-[#232C3A] space-y-2.5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#E6EDF3]">
                <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t.settingsKeyLabel}</span>
              </div>

              {keyConfigured === true && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{t.settingsKeyConfigured}</span>
                </span>
              )}

              {keyConfigured === false && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>{t.settingsKeyMissing}</span>
                </span>
              )}
            </div>

            <p className="text-[11px] leading-5 text-[#8B98AB]">{t.settingsKeyNote}</p>
          </div>

          {/* Connection test trigger */}
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={connectionState === 'testing'}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#042117] rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
            >
              {connectionState === 'testing' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PlugZap className="w-4 h-4" />
              )}
              <span>
                {connectionState === 'testing' ? t.testingConnection : t.testConnectionBtn}
              </span>
            </button>

            {connectionState === 'connected' && (
              <div className="p-3 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-xs text-emerald-200 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                <span>{t.connectionSuccess(latencyMs, models.length)}</span>
              </div>
            )}

            {connectionState === 'error' && errorMessage && (
              <div className="p-3 rounded-lg bg-rose-500/12 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2 leading-5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          {/* Model selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="settings-model-select"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E6EDF3]"
              >
                <Cpu className="w-3.5 h-3.5 text-sky-400" />
                <span>{t.modelsListLabel}</span>
              </label>
              <span className="text-[11px] text-[#8B98AB] inline-flex items-center gap-1">
                <span>{t.activeModelLabel}:</span>
                <strong className="text-[#E6EDF3] code-font" dir="ltr">
                  {selectedModel}
                </strong>
              </span>
            </div>

            {models.length > 0 ? (
              <select
                id="settings-model-select"
                dir="ltr"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-full px-3 py-2.5 text-xs code-font bg-[#0D1117] border border-[#2B3749] rounded-lg text-[#E6EDF3] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.recommended ? `★ ${m.displayName} (${m.id})` : `${m.displayName} (${m.id})`}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2.5 rounded-lg bg-[#0D1117] border border-[#232C3A] text-xs text-[#6E7D91] leading-5">
                {t.modelsNotLoaded}
              </div>
            )}

            <p className="text-[11px] text-[#6E7D91] leading-5">{t.modelsListHint}</p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#232C3A] flex items-center justify-end gap-2 bg-[#0F141B]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-[#9AA7B8] hover:text-[#E6EDF3] rounded-lg cursor-pointer"
          >
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#042117] rounded-lg transition-colors cursor-pointer"
          >
            {t.saveSettings}
          </button>
        </div>
      </div>
    </div>
  );
}
