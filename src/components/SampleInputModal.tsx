import { useState } from 'react';
import { Play, X } from 'lucide-react';
import type { CollectedFunction } from '../types';
import type { Translations } from '../i18n/translations';

interface SampleInputModalProps {
  t: Translations;
  entryFnName: string;
  collectedFunctions: CollectedFunction[];
  initialInput: string;
  onClose: () => void;
  onStart: (sampleInput: string) => void;
}

export function SampleInputModal({
  t,
  entryFnName,
  collectedFunctions,
  initialInput,
  onClose,
  onStart,
}: SampleInputModalProps) {
  const [inputValue, setInputValue] = useState(initialInput);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart(inputValue.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sample-input-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-[#141B24] border border-[#2A3546] rounded-xl shadow-2xl overflow-hidden animate-fade-up"
      >
        <div className="px-5 py-4 border-b border-[#232C3A] flex items-center justify-between">
          <h2 id="sample-input-modal-title" className="text-sm font-semibold text-[#E6EDF3]">
            {t.sampleInputModalTitle(entryFnName)}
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

        <div className="p-5 space-y-4">
          <p className="text-xs text-[#9AA7B8] leading-6">{t.sampleInputModalDesc}</p>

          {/* Bundled call tree preview */}
          <div className="p-3 rounded-lg bg-[#0D1117] border border-[#232C3A] space-y-2">
            <div className="text-[11px] font-semibold text-[#8B98AB]">
              {t.collectedFunctionsLabel(collectedFunctions.length)}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 code-font text-[11px]" dir="ltr">
              {collectedFunctions.map((fn, idx) => (
                <span
                  key={`${fn.filePath}-${fn.name}-${idx}`}
                  className={idx === 0 ? 'text-emerald-400 font-semibold' : 'text-sky-300'}
                >
                  {fn.name}()
                  <span className="text-[#5C6B80]">:{fn.startLine}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="sample-input-field" className="block text-xs text-[#C4CEDB]">
              {t.sampleInputLabel}
            </label>
            <textarea
              id="sample-input-field"
              dir="ltr"
              rows={3}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={t.sampleInputPlaceholder}
              className="w-full p-3 text-xs code-font bg-[#0D1117] border border-[#2B3749] rounded-lg text-[#E6EDF3] placeholder:text-[#5C6B80] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 resize-none"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#232C3A] bg-[#0F141B] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-[#9AA7B8] hover:text-[#E6EDF3] rounded-lg cursor-pointer"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#042117] rounded-lg transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{t.startAnalysisBtn}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
