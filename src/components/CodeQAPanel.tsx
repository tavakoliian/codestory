import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  FileCode2,
  FolderInput,
  Loader2,
  MessageSquareCode,
  Mic,
  Play,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppAlert,
  CodeQAMessage,
  CodeReference,
  DetectedFunction,
  Language,
  QAProgressState,
} from '../types';
import type { Translations } from '../i18n/translations';

interface CodeQAPanelProps {
  t: Translations;
  language: Language;
  hasWorkspaceFiles: boolean;
  totalFilesCount: number;
  messages: CodeQAMessage[];
  loading: boolean;
  qaProgress?: QAProgressState | null;
  error: string | null;
  activeModel: string;
  allFunctions: DetectedFunction[];
  onAsk: (question: string) => void;
  onClear: () => void;
  onJumpToReference: (ref: CodeReference) => void;
  onPlayFunction: (fn: DetectedFunction) => void;
  onOpenImport: (tab: 'github' | 'local') => void;
  onAlert?: (alert: AppAlert) => void;
}

const MAX_RECORDING_SECONDS = 60;
const MIN_RECORDING_BYTES = 400;
const MIN_RECORDING_MS = 350;

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/mpeg',
  ];
  return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? '';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read recorded audio.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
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
  qaProgress,
  error,
  activeModel,
  allFunctions,
  onAsk,
  onClear,
  onJumpToReference,
  onPlayFunction,
  onOpenImport,
  onAlert,
}: CodeQAPanelProps) {
  const [draft, setDraft] = useState('');
  const [voiceState, setVoiceState] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activeFileTicker, setActiveFileTicker] = useState(0);

  const progressFiles = qaProgress?.files ?? [];
  const progressKey = `${qaProgress?.stage ?? 'idle'}:${progressFiles.join('|')}`;

  useEffect(() => {
    setActiveFileTicker(0);
    if (!loading || progressFiles.length <= 1) return;
    const id = window.setInterval(() => {
      setActiveFileTicker((prev) => (prev + 1) % progressFiles.length);
    }, 900);
    return () => window.clearInterval(id);
  }, [loading, progressKey, progressFiles.length]);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const requestIdRef = useRef(0);
  const startedAtRef = useRef(0);
  const mountedRef = useRef(true);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const releaseStream = () => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      requestIdRef.current += 1;
      clearTimer();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
      mediaRecorderRef.current = null;
      releaseStream();
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, loading]);

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  const transcribeBlob = async (blob: Blob, fallbackMime: string) => {
    const reqId = ++requestIdRef.current;
    if (mountedRef.current) {
      setVoiceState('transcribing');
      setVoiceError(null);
    }

    try {
      const dataUrl = await blobToDataUrl(blob);
      const mimeType = (blob.type || fallbackMime || 'audio/webm').split(';')[0].trim().toLowerCase();

      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audio: dataUrl,
          mimeType,
          language,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        text?: string;
        error?: string;
        code?: string;
        retryAfter?: string;
        model?: string;
        isQuotaExceeded?: boolean;
      };

      if (!mountedRef.current || reqId !== requestIdRef.current) return;

      if (!res.ok) {
        const message = payload.error || t.qaVoiceError;
        setVoiceError(message);
        if (onAlert && (res.status >= 500 || payload.isQuotaExceeded || payload.code === 'missing_api_key')) {
          onAlert({
            id: `qa-voice-${Date.now()}`,
            severity: payload.isQuotaExceeded ? 'warning' : 'error',
            source: 'qa',
            message,
            code: payload.code,
            retryAfter: payload.retryAfter,
            model: payload.model,
            isQuotaExceeded: payload.isQuotaExceeded,
          });
        }
        return;
      }

      const transcript = typeof payload.text === 'string' ? payload.text.trim() : '';
      if (!transcript) {
        setVoiceError(t.qaVoiceEmpty);
        return;
      }

      setDraft((prev) => (prev.trim().length === 0 ? transcript : `${prev.trimEnd()} ${transcript}`));
      setVoiceError(null);
      window.setTimeout(() => textareaRef.current?.focus(), 0);
    } catch {
      if (!mountedRef.current || reqId !== requestIdRef.current) return;
      setVoiceError(t.qaVoiceError);
    } finally {
      if (mountedRef.current && reqId === requestIdRef.current) {
        setVoiceState('idle');
      }
    }
  };

  const stopRecordingAndTranscribe = () => {
    clearTimer();
    cancelledRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        releaseStream();
        mediaRecorderRef.current = null;
        if (mountedRef.current) setVoiceState('idle');
      }
    } else {
      releaseStream();
      mediaRecorderRef.current = null;
      if (mountedRef.current) setVoiceState('idle');
    }
  };

  const cancelRecording = () => {
    clearTimer();
    cancelledRef.current = true;
    chunksRef.current = [];
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore cancel stop errors
      }
    }
    mediaRecorderRef.current = null;
    releaseStream();
    if (mountedRef.current) {
      setVoiceState('idle');
      setElapsedSeconds(0);
      setVoiceError(null);
    }
  };

  const startRecording = async () => {
    if (!hasWorkspaceFiles || loading || voiceState !== 'idle') return;
    setVoiceError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError(t.qaVoiceUnsupported);
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setVoiceError(t.qaVoicePermissionDenied);
      } else {
        setVoiceError(t.qaVoiceUnsupported);
      }
      return;
    }

    if (!mountedRef.current) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    mediaStreamRef.current = stream;
    chunksRef.current = [];
    cancelledRef.current = false;

    const preferredMime = pickSupportedAudioMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        releaseStream();
        setVoiceError(t.qaVoiceUnsupported);
        return;
      }
    }

    mediaRecorderRef.current = recorder;
    startedAtRef.current = Date.now();
    setElapsedSeconds(0);
    setVoiceState('recording');

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onerror = () => {
      clearTimer();
      releaseStream();
      mediaRecorderRef.current = null;
      chunksRef.current = [];
      if (mountedRef.current) {
        setVoiceState('idle');
        setVoiceError(t.qaVoiceError);
      }
    };

    recorder.onstop = () => {
      clearTimer();
      const wasCancelled = cancelledRef.current;
      const recordedChunks = chunksRef.current;
      const durationMs = Date.now() - startedAtRef.current;
      const fallbackMime = recorder.mimeType || preferredMime || 'audio/webm';

      chunksRef.current = [];
      mediaRecorderRef.current = null;
      releaseStream();

      if (!mountedRef.current || wasCancelled) {
        if (mountedRef.current) {
          setElapsedSeconds(0);
          setVoiceState('idle');
        }
        return;
      }

      const blob = new Blob(recordedChunks, { type: fallbackMime });
      setElapsedSeconds(0);
      if (durationMs < MIN_RECORDING_MS || blob.size < MIN_RECORDING_BYTES) {
        setVoiceState('idle');
        setVoiceError(t.qaVoiceEmpty);
        return;
      }

      void transcribeBlob(blob, fallbackMime);
    };

    recorder.start(250);

    timerRef.current = window.setInterval(() => {
      const secs = Math.floor((Date.now() - startedAtRef.current) / 1000);
      if (secs >= MAX_RECORDING_SECONDS) {
        stopRecordingAndTranscribe();
      } else if (mountedRef.current) {
        setElapsedSeconds(secs);
      }
    }, 250);
  };

  const submitDraft = () => {
    if (voiceState !== 'idle') return;
    const trimmed = draft.trim();
    if (!trimmed || loading || !hasWorkspaceFiles) return;
    setDraft('');
    setVoiceError(null);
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
    setVoiceError(null);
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
              <div
                data-testid="qa-loading-card"
                className="p-3.5 rounded-xl bg-[#0F141B] border border-[#232C3A] flex items-start gap-2.5 animate-fade-up"
              >
                <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#E6EDF3] truncate">
                      {qaProgress ? t.qaStages[qaProgress.stage] : t.qaThinking}
                    </p>
                    {progressFiles.length > 0 && (
                      <span
                        dir="ltr"
                        className="text-[10px] code-font tabular-nums text-sky-400/90 shrink-0"
                      >
                        {Math.min(activeFileTicker + 1, progressFiles.length)}/{progressFiles.length}
                      </span>
                    )}
                  </div>
                  {progressFiles.length > 0 && (
                    <p
                      key={`${progressFiles[activeFileTicker % progressFiles.length]}-${activeFileTicker}`}
                      dir="ltr"
                      title={progressFiles[activeFileTicker % progressFiles.length]}
                      data-testid="qa-loading-file"
                      className="text-[11px] text-sky-300 code-font truncate animate-fade-up"
                    >
                      {progressFiles[activeFileTicker % progressFiles.length]}
                    </p>
                  )}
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
        {voiceState === 'recording' ? (
          <div
            data-testid="qa-voice-recording-bar"
            className="flex items-center justify-between gap-2 rounded-lg bg-[#16121A] border border-rose-500/45 px-2.5 py-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
              <span className="text-xs text-rose-100 truncate">{t.qaVoiceRecording}</span>
              <span
                dir="ltr"
                className="text-[11px] code-font tabular-nums text-rose-300/90 shrink-0"
              >
                {formatDuration(elapsedSeconds)} / {formatDuration(MAX_RECORDING_SECONDS)}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={cancelRecording}
                aria-label={t.qaVoiceCancel}
                title={t.qaVoiceCancel}
                data-testid="qa-voice-cancel-btn"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[#232A36] hover:bg-[#313B4B] text-[#C4CEDB] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={stopRecordingAndTranscribe}
                aria-label={t.qaVoiceStop}
                title={t.qaVoiceStop}
                data-testid="qa-voice-stop-btn"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-rose-500 hover:bg-rose-400 text-[#1A050A] transition-colors cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
              </button>
            </div>
          </div>
        ) : (
          <div className="relative flex items-end gap-1.5 rounded-lg bg-[#0D1117] border border-[#273244] focus-within:border-sky-500/60 transition-colors p-2">
            <textarea
              ref={textareaRef}
              dir={draft.trim().length > 0 ? 'auto' : language === 'fa' ? 'rtl' : 'ltr'}
              rows={2}
              value={draft}
              disabled={!hasWorkspaceFiles || loading || voiceState === 'transcribing'}
              onChange={(e) => {
                setDraft(e.target.value);
                if (voiceError) setVoiceError(null);
              }}
              onKeyDown={handleKeyDown}
              placeholder={voiceState === 'transcribing' ? t.qaVoiceTranscribing : t.qaPlaceholder}
              aria-label={t.askCodeTab}
              data-testid="qa-input"
              className="flex-1 min-w-0 bg-transparent text-xs text-[#E6EDF3] placeholder:text-[#5F6F85] leading-5 resize-none focus:outline-none disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => void startRecording()}
              disabled={!hasWorkspaceFiles || loading || voiceState === 'transcribing'}
              aria-label={voiceState === 'transcribing' ? t.qaVoiceTranscribing : t.qaVoiceStart}
              title={voiceState === 'transcribing' ? t.qaVoiceTranscribing : t.qaVoiceStart}
              data-testid="qa-voice-btn"
              className="inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-md bg-[#1B2432] hover:bg-[#253143] border border-[#2E3C52] text-[#C4CEDB] hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              {voiceState === 'transcribing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="submit"
              disabled={!hasWorkspaceFiles || loading || voiceState === 'transcribing' || draft.trim().length === 0}
              aria-label={t.qaSend}
              title={t.qaSend}
              data-testid="qa-send-btn"
              className="inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-md bg-sky-500 hover:bg-sky-400 text-[#071926] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}

        {voiceState === 'transcribing' && (
          <p className="flex items-center gap-1.5 text-[11px] text-sky-300" data-testid="qa-voice-transcribing">
            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            <span>{t.qaVoiceTranscribing}</span>
          </p>
        )}

        {voiceError && voiceState === 'idle' && (
          <div
            data-testid="qa-voice-error"
            className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-md bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-200"
          >
            <span className="leading-4">{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              aria-label={t.close}
              className="text-rose-300/80 hover:text-rose-100 shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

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
