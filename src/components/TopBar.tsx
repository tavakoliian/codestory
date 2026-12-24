import { FolderOpen, Globe, PanelLeft, PanelRight, Settings, Volume2 } from 'lucide-react';
import type { Language, VoiceName } from '../types';
import type { Translations } from '../i18n/translations';

interface TopBarProps {
  t: Translations;
  language: Language;
  projectName: string;
  voice: VoiceName;
  onToggleLanguage: (lang: Language) => void;
  onVoiceChange: (voice: VoiceName) => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onToggleSidebar: () => void;
  onToggleTeacher: () => void;
  sidebarOpen: boolean;
  teacherOpen: boolean;
}

const VOICES: VoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

export function TopBar({
  t,
  language,
  projectName,
  voice,
  onToggleLanguage,
  onVoiceChange,
  onOpenImport,
  onOpenSettings,
  onToggleSidebar,
  onToggleTeacher,
  sidebarOpen,
  teacherOpen,
}: TopBarProps) {
  return (
    <header
      dir="ltr"
      className="h-12 shrink-0 flex items-center justify-between gap-2 sm:gap-4 px-2 sm:px-4 bg-[#0F141B] border-b border-[#232C3A] select-none"
    >
      {/* Zone 1: Brand wordmark + sidebar toggle */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={t.explorer}
          aria-pressed={sidebarOpen}
          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
            sidebarOpen
              ? 'text-[#E6EDF3] bg-[#1B2432]'
              : 'text-[#8B98AB] hover:text-[#E6EDF3] hover:bg-[#1B2432]/70'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <span className="text-xs sm:text-sm font-semibold tracking-tight text-[#E6EDF3] whitespace-nowrap shrink-0">
          {t.appName}
        </span>
      </div>

      {/* Zone 2: Active project & open project button */}
      <div className="flex items-center gap-2 min-w-0">
        {projectName && (
          <span
            dir={language === 'fa' ? 'rtl' : 'ltr'}
            className="hidden md:inline-block text-xs text-[#9AA7B8] truncate max-w-[260px]"
            title={projectName}
          >
            {projectName}
          </span>
        )}
        <button
          type="button"
          dir={language === 'fa' ? 'rtl' : 'ltr'}
          onClick={onOpenImport}
          aria-label={t.openProject}
          title={t.openProject}
          className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-medium text-[#E6EDF3] bg-[#1B2432] hover:bg-[#243043] border border-[#2B3749] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
          <span className="hidden sm:inline">{t.openProject}</span>
        </button>
      </div>

      {/* Zone 3: Voice selector, language toggle & teacher drawer toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <label className="hidden lg:inline-flex items-center gap-1.5 text-xs text-[#8B98AB]">
          <Volume2 className="w-3.5 h-3.5 text-[#8B98AB]" />
          <span className="sr-only">{t.voiceLabel}</span>
          <select
            value={voice}
            onChange={(e) => onVoiceChange(e.target.value as VoiceName)}
            aria-label={t.voiceLabel}
            className="bg-[#141B24] border border-[#232C3A] text-[#E6EDF3] text-xs rounded-md px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
          >
            {VOICES.map((v) => (
              <option key={v} value={v}>
                {t.voiceDescriptions[v]}
              </option>
            ))}
          </select>
        </label>

        <div
          className="inline-flex items-center bg-[#141B24] border border-[#232C3A] rounded-md p-0.5"
          role="group"
          aria-label="Language"
        >
          <Globe className="w-3.5 h-3.5 text-[#6E7D91] mx-1.5 hidden sm:block" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onToggleLanguage('fa')}
            className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              language === 'fa'
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-[#8B98AB] hover:text-[#E6EDF3]'
            }`}
          >
            فارسی
          </button>
          <button
            type="button"
            onClick={() => onToggleLanguage('en')}
            className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              language === 'en'
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-[#8B98AB] hover:text-[#E6EDF3]'
            }`}
          >
            EN
          </button>
        </div>

        <button
          type="button"
          dir={language === 'fa' ? 'rtl' : 'ltr'}
          onClick={onOpenSettings}
          aria-label={t.settingsBtn}
          title={t.settingsBtn}
          className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-[#C4CEDB] bg-[#141B24] hover:text-[#E6EDF3] hover:bg-[#1B2432] border border-[#232C3A] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5 text-[#9AA7B8]" />
          <span className="hidden sm:inline">{t.settingsBtn}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTeacher}
          aria-label={t.teacherTitle}
          aria-pressed={teacherOpen}
          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
            teacherOpen
              ? 'text-[#E6EDF3] bg-[#1B2432]'
              : 'text-[#8B98AB] hover:text-[#E6EDF3] hover:bg-[#1B2432]/70'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
