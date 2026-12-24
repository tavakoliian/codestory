import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  FileCode2,
  FolderInput,
  Loader2,
  MessageSquareCode,
  Play,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  CodeQAMessage,
  CodeReference,
  DetectedFunction,
  Language,
} from '../types';
import type { Translations } from '../i18n/translations';

interface CodeQAPanelProps {
  t: Translations;
  language: Language;
  hasWorkspaceFiles: boolean;
  totalFilesCount: number;
  messages: CodeQAMessage[];
  loading: boolean;
  error: string | null;
  activeModel: string;
  allFunctions: DetectedFunction[];
  onAsk: (question: string) => void;
  onClear: () => void;
  onJumpToReference: (ref: CodeReference) => void;
  onPlayFunction: (fn: DetectedFunction) => void;
  onOpenImport: (tab: 'github' | 'local') => void;
}

function renderInlineCode(text: string) {
  const parts = text.split(/(`[^`\n]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          dir="ltr"
          className="code-font inline-block px-1 py-0 mx-0.5 rounded bg-[#1A2433] text-sky-300 text-[11px] border border-[#283548]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderAnswerParagraphs(content: string) {
  const blocks = content.split(/\n{2,}/).filter((b) => b.trim().length > 0);
  return blocks.map((block, bIdx) => {
    const lines = block.split('\n').filter((l) => l.trim().length > 0);
    return (
      <div key={bIdx} className="space-y-1">
        {lines.map((line, lIdx) => (
          <p key={lIdx} className="text-xs text-[#E6EDF3] leading-6 whitespace-pre-wrap break-words">
            {renderInlineCode(line)}
          </p>
        ))}
      </div>
    );
  });
}

function findMatchingFunction(
  ref: CodeReference,
  allFunctions: DetectedFunction[]
): DetectedFunction | null {
  if (ref.functionName) {
    const exact = allFunctions.find(
      (fn) =>
        fn.filePath === ref.filePath &&
        fn.name.toLowerCase() === ref.functionName?.toLowerCase()
    );
    if (exact) return exact;
  }
  const byLine = allFunctions.find(
    (fn) =>
      fn.filePath === ref.filePath &&
      ref.line >= fn.startLine &&
      ref.line <= fn.endLine
  );
  return byLine || null;
}

export function CodeQAPanel({
  t,
  language,
  hasWorkspaceFiles,
  totalFilesCount,
  messages,
  loading,
  error,
  activeModel,
  allFunctions,
  onAsk,
  onClear,
  onJumpToReference,
  onPlayFunction,
  onOpenImport,
}: CodeQAPanelProps) {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, loading]);

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  const submitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed || loading || !hasWorkspaceFiles) return;
    setDraft('');
    onAsk(trimmed);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitDraft();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitDraft();
    }
  };

  const applyHint = (hint: string) => {
    setDraft(hint);
    textareaRef.current?.focus();
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Scrollable conversation stream */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {!hasWorkspaceFiles ? (
          <div className="py-10 px-3 text-center space-y-3">
            <MessageSquareCode className="w-8 h-8 text-[#3E4C61] mx-auto" />
            <h3 className="text-sm font-semibold text-[#E6EDF3]">{t.qaNoProjectTitle}</h3>
            <p className="text-xs text-[#9AA7B8] leading-6 max-w-[270px] mx-auto">
              {t.qaNoProjectBody}
            </p>
            <div className="pt-2 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onOpenImport('github')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#042117] text-xs font-semibold transition-colors cursor-pointer"
              >
                <FolderInput className="w-3.5 h-3.5" />
                <span>{t.openProject}</span>
              </button>
            </div>
          </div>
        ) : messages.length === 0 && !loading ? (
          <div className="py-6 px-1 space-y-5">
            <div className="text-center space-y-2.5">
              <MessageSquareCode className="w-8 h-8 text-sky-400/80 mx-auto" />
              <h3 className="text-sm font-semibold text-[#E6EDF3]">{t.qaEmptyTitle}</h3>
              <p className="text-xs text-[#9AA7B8] leading-6 max-w-[290px] mx-auto">
                {t.qaEmptyBody}
              </p>
            </div>

            <div className="space-y-2 pt-1">
              {t.qaPromptHints.map((hint) => (
                <button
                  key={hint}
                  type="button"
                  onClick={() => applyHint(hint)}
                  className="w-full text-start px-3 py-2.5 rounded-lg bg-[#0F141B] hover:bg-[#17202D] border border-[#232C3A] hover:border-sky-500/40 text-xs text-[#C4CEDB] hover:text-[#E6EDF3] transition-colors cursor-pointer leading-5"
                >
                  {hint}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end animate-fade-up">
                  <div className="max-w-[90%] rounded-xl bg-sky-500/15 border border-sky-500/30 px-3.5 py-2.5 text-xs text-[#E6EDF3] leading-6 whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="space-y-3 animate-fade-up">
                  {/* Grounded answer body */}
                  <div className="p-3.5 rounded-xl bg-[#0F141B] border border-[#232C3A] space-y-3">
                    {msg.notFoundInSource && (
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.qaNotFoundBadge}</span>
                      </div>
                    )}

                    <div className="space-y-2.5">{renderAnswerParagraphs(msg.content)}</div>

                    {typeof msg.analyzedFilesCount === 'number' && msg.analyzedFilesCount > 0 && (
                      <div className="pt-2 border-t border-[#1D2634] flex items-center justify-between gap-2 text-[10px] text-[#6E7D91]">
                        <span>{t.qaCheckedFiles(msg.analyzedFilesCount, totalFilesCount)}</span>
                        {msg.model && (
                          <span className="code-font truncate" dir="ltr">
                            {msg.model}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Clickable source reference links */}
                  {msg.references && msg.references.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-[#8B98AB] px-0.5">
                        {t.qaSourcesTitle}
                      </p>
                      <div className="space-y-1.5">
                        {msg.references.map((ref, rIdx) => {
                          const matchedFn = findMatchingFunction(ref, allFunctions);
                          return (
                            <div
                              key={`${ref.filePath}:${ref.line}:${rIdx}`}
                              className="group flex items-stretch gap-1 rounded-lg bg-[#0F141B] border border-[#232C3A] hover:border-sky-500/45 transition-colors overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => onJumpToReference(ref)}
                                data-testid={`qa-ref-${rIdx}`}
                                className="flex-1 min-w-0 text-start px-3 py-2.5 hover:bg-[#161F2B] transition-colors cursor-pointer space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                    <span
                                      dir="ltr"
                                      className="text-[11px] code-font text-sky-300 group-hover:text-sky-200 truncate"
                                    >
                                      {ref.filePath}
                                    </span>
                                  </div>
                                  <ArrowUpRight className="w-3.5 h-3.5 text-[#6E7D91] group-hover:text-sky-300 shrink-0" />
                                </div>

                                <div
                                  dir="ltr"
                                  className="flex flex-wrap items-center gap-2 text-[10px] code-font"
                                >
                                  {ref.functionName && (
                                    <span className="text-emerald-300 font-medium">
                                      {ref.functionName}()
                                    </span>
                                  )}
                                  <span className="text-[#8B98AB] tabular-nums">
                                    {t.qaJumpToLine(ref.line)}
                                    {ref.endLine && ref.endLine > ref.line ? `–${ref.endLine}` : ''}
                                  </span>
                                </div>

                                {ref.reason && (
                                  <p className="text-[11px] text-[#9AA7B8] leading-5">
                                    {renderInlineCode(ref.reason)}
                                  </p>
                                )}
                              </button>

                              {matchedFn && (
                                <button
                                  type="button"
                                  onClick={() => onPlayFunction(matchedFn)}
                                  title={t.qaPlayFunctionTooltip(matchedFn.name)}
                                  aria-label={t.qaPlayFunctionTooltip(matchedFn.name)}
                                  className="w-9 shrink-0 flex items-center justify-center border-s border-[#1E2736] bg-[#0D1218] hover:bg-emerald-500/20 text-emerald-400 transition-colors cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Follow-up prompt suggestions */}
                  {msg.followUps && msg.followUps.length > 0 && (
                    <div className="space-y-1.5 pt-0.5">
                      <p className="text-[10px] font-medium text-[#6E7D91] px-0.5">
                        {t.qaFollowUpsTitle}
                      </p>
                      <div className="flex flex-col gap-1">
                        {msg.followUps.map((fq, fIdx) => (
                          <button
                            key={fIdx}
                            type="button"
                            disabled={loading}
                            onClick={() => onAsk(fq)}
                            className="text-start px-2.5 py-1.5 rounded-md border border-[#232C3A] hover:border-sky-500/40 bg-[#0D1117] hover:bg-[#161F2B] text-[11px] text-[#9AA7B8] hover:text-[#E6EDF3] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {fq}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            )}

            {loading && (
              <div className="p-3.5 rounded-xl bg-[#0F141B] border border-[#232C3A] flex items-center gap-2.5 animate-fade-up">
                <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs text-[#E6EDF3]">{t.qaThinking}</p>
                  <p className="text-[10px] text-[#6E7D91] code-font truncate" dir="ltr">
                    {activeModel}
                  </p>
                </div>
              </div>
            )}

            {error && !loading && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-200">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <p className="leading-5">{error}</p>
              </div>
            )}
          </>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Pinned prompt composer */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 p-3 border-t border-[#232C3A] bg-[#0F141B] space-y-2"
      >
        <div className="relative flex items-end gap-2 rounded-lg bg-[#0D1117] border border-[#273244] focus-within:border-sky-500/60 transition-colors p-2">
          <textarea
            ref={textareaRef}
            dir={language === 'fa' ? 'rtl' : 'ltr'}
            rows={2}
            value={draft}
            disabled={!hasWorkspaceFiles || loading}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t.qaPlaceholder}
            aria-label={t.askCodeTab}
            data-testid="qa-input"
            className="flex-1 min-w-0 bg-transparent text-xs text-[#E6EDF3] placeholder:text-[#5F6F85] leading-5 resize-none focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!hasWorkspaceFiles || loading || draft.trim().length === 0}
            aria-label={t.qaSend}
            title={t.qaSend}
            data-testid="qa-send-btn"
            className="inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-md bg-sky-500 hover:bg-sky-400 text-[#071926] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px] text-[#6E7D91]">
          <span className="truncate">
            {lastAssistantMsg?.analyzedFilesCount
              ? t.qaCheckedFiles(lastAssistantMsg.analyzedFilesCount, totalFilesCount)
              : hasWorkspaceFiles
              ? `${totalFilesCount} ${language === 'fa' ? 'فایل در پروژه' : 'files loaded'}`
              : ''}
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 text-[#8B98AB] hover:text-rose-300 transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="w-3 h-3" />
              <span>{t.qaClearChat}</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
