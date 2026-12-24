import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnalysisProgressState,
  AppAlert,
  BottomTab,
  CodeFile,
  CodeQAMessage,
  CodeReference,
  CollectedFunction,
  DetectedFunction,
  Language,
  PlaybackStatus,
  RightPanelMode,
  VoiceName,
  WalkthroughResult,
} from './types';
import { TRANSLATIONS } from './i18n/translations';
import { collectCallTree, detectAllFunctions } from './utils/codeAnalyzer';
import { buildGroundedContext } from './utils/sourceRetriever';
import { loadPreferences, savePreferences } from './utils/languages';
import { TopBar } from './components/TopBar';
import { AppAlertBanner } from './components/AppAlertBanner';
import { FileExplorer } from './components/FileExplorer';
import { CodeEditor } from './components/CodeEditor';
import { PlaybackControls } from './components/PlaybackControls';
import { TeacherPanel } from './components/TeacherPanel';
import { BottomPanel } from './components/BottomPanel';
import { ImportModal } from './components/ImportModal';
import { SampleInputModal } from './components/SampleInputModal';
import { SettingsModal } from './components/SettingsModal';

interface PendingAnalysis {
  entryFn: DetectedFunction;
  collected: CollectedFunction[];
}

export default function App() {
  const initialPrefs = useMemo(() => loadPreferences(), []);

  // Preferences
  const [language, setLanguage] = useState<Language>(initialPrefs.language);
  const [voice, setVoice] = useState<VoiceName>(initialPrefs.voice);
  const [speechRate, setSpeechRate] = useState<number>(initialPrefs.speechRate);
  const [autoAdvance, setAutoAdvance] = useState<boolean>(initialPrefs.autoAdvance);
  const [muted, setMuted] = useState<boolean>(initialPrefs.muted);
  const [analysisModel, setAnalysisModel] = useState<string>(initialPrefs.analysisModel);

  const t = TRANSLATIONS[language];

  // Workspace state (starts completely empty)
  const [projectName, setProjectName] = useState<string>('');
  const [files, setFiles] = useState<CodeFile[]>([]);
  const [directories, setDirectories] = useState<string[]>([]);
  const [openTabPaths, setOpenTabPaths] = useState<string[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [defaultSampleInput, setDefaultSampleInput] = useState<string>('');

  // Layout panel state
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [teacherOpen, setTeacherOpen] = useState<boolean>(true);
  const [rightPanelMode, setRightPanelMode] = useState<RightPanelMode>('voice');
  const [bottomTab, setBottomTab] = useState<BottomTab>('stack');
  const [bottomCollapsed, setBottomCollapsed] = useState<boolean>(false);

  // Source-grounded Code Q&A state
  const [qaMessages, setQaMessages] = useState<CodeQAMessage[]>([]);
  const [qaLoading, setQaLoading] = useState<boolean>(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [focusedLocation, setFocusedLocation] = useState<{
    filePath: string;
    line: number;
    nonce: number;
  } | null>(null);
  const qaRequestTokenRef = useRef<number>(0);

  // Modals
  const [importModalTab, setImportModalTab] = useState<'github' | 'local' | null>(null);
  const [pendingAnalysis, setPendingAnalysis] = useState<PendingAnalysis | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  // Walkthrough & Playback state
  const [status, setStatus] = useState<PlaybackStatus>('idle');
  const [walkthrough, setWalkthrough] = useState<WalkthroughResult | null>(null);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [analyzingMeta, setAnalyzingMeta] = useState<{ fnName: string; count: number }>({
    fnName: '',
    count: 0,
  });
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgressState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastRequest, setLastRequest] = useState<{
    entryFn: DetectedFunction;
    collected: CollectedFunction[];
    sampleInput: string;
  } | null>(null);

  // Audio / Gemini TTS state
  const [ttsLoading, setTtsLoading] = useState<boolean>(false);
  const [ttsSpeaking, setTtsSpeaking] = useState<boolean>(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [appAlert, setAppAlert] = useState<AppAlert | null>(null);
  const [audioReplayNonce, setAudioReplayNonce] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const inFlightTtsRef = useRef<
    Map<
      string,
      Promise<{
        blobUrl: string | null;
        error: string | null;
        code?: string;
        retryAfter?: string;
        model?: string;
        isQuotaExceeded?: boolean;
      }>
    >
  >(new Map());
  const ttsQuotaBlockedRef = useRef<boolean>(false);
  const mutedAdvanceTimerRef = useRef<number | null>(null);
  const activeRunTokenRef = useRef<number>(0);

  // Persist user preferences
  useEffect(() => {
    savePreferences({ language, voice, speechRate, autoAdvance, muted, analysisModel });
  }, [language, voice, speechRate, autoAdvance, muted, analysisModel]);

  // Sync document lang & dir with active language
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'fa' ? 'rtl' : 'ltr';
  }, [language]);

  // Keep mobile layout clean on narrow screens on mount and resize
  useEffect(() => {
    const syncPanels = () => {
      if (window.innerWidth < 1024) {
        setSidebarOpen(false);
      }
      if (window.innerWidth < 768) {
        setTeacherOpen(false);
      }
    };
    syncPanels();
    window.addEventListener('resize', syncPanels);
    return () => window.removeEventListener('resize', syncPanels);
  }, []);

  // Multi-file detected function index
  const allFunctions = useMemo(() => detectAllFunctions(files), [files]);

  const functionsByFile = useMemo(() => {
    const map = new Map<string, DetectedFunction[]>();
    for (const fn of allFunctions) {
      const arr = map.get(fn.filePath) || [];
      arr.push(fn);
      map.set(fn.filePath, arr);
    }
    return map;
  }, [allFunctions]);

  const filesByPath = useMemo(() => {
    const map = new Map<string, CodeFile>();
    for (const file of files) {
      map.set(file.path, file);
    }
    return map;
  }, [files]);

  const openTabs = useMemo(
    () => openTabPaths.map((p) => filesByPath.get(p)).filter((f): f is CodeFile => Boolean(f)),
    [openTabPaths, filesByPath]
  );

  const activeFile = activeFilePath ? filesByPath.get(activeFilePath) || null : null;
  const activeFileFunctions = activeFile ? functionsByFile.get(activeFile.path) || [] : [];
  const activeStep =
    walkthrough && walkthrough.steps[currentStepIndex]
      ? walkthrough.steps[currentStepIndex]
      : null;

  // Stop any playing audio safely
  const stopAudio = useCallback(() => {
    if (mutedAdvanceTimerRef.current !== null) {
      window.clearTimeout(mutedAdvanceTimerRef.current);
      mutedAdvanceTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setTtsSpeaking(false);
    setTtsLoading(false);
  }, []);

  // Fetch & cache WAV audio from Gemini TTS, preserving structured API / quota errors for the UI
  const fetchStepAudio = useCallback(
    async (
      text: string,
      lang: Language,
      voiceName: VoiceName,
      bypassQuotaBlock = false
    ): Promise<{
      blobUrl: string | null;
      error: string | null;
      code?: string;
      retryAfter?: string;
      model?: string;
      isQuotaExceeded?: boolean;
    }> => {
      const trimmed = text.trim();
      if (!trimmed) return { blobUrl: null, error: null };

      const cacheKey = `${lang}:${voiceName}:${trimmed}`;
      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) return { blobUrl: cached, error: null };

      if (ttsQuotaBlockedRef.current && !bypassQuotaBlock) {
        return {
          blobUrl: null,
          error:
            appAlert?.source === 'tts'
              ? appAlert.message
              : lang === 'fa'
              ? 'سهمیه روزانه سرویس صوتی پر شده است.'
              : 'TTS quota limit reached.',
          code: 'too_many_requests',
          isQuotaExceeded: true,
        };
      }

      const existingPromise = inFlightTtsRef.current.get(cacheKey);
      if (existingPromise) return existingPromise;

      const promise = (async () => {
        try {
          const resp = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: trimmed, language: lang, voice: voiceName }),
          });
          if (!resp.ok) {
            let errBody: {
              error?: string;
              code?: string;
              retryAfter?: string;
              model?: string;
              isQuotaExceeded?: boolean;
            } = {};
            try {
              errBody = (await resp.json()) as typeof errBody;
            } catch {
              // ignore non-JSON fallback
            }
            const isQuota =
              resp.status === 429 ||
              errBody.code === 'too_many_requests' ||
              errBody.isQuotaExceeded === true;
            if (isQuota) {
              ttsQuotaBlockedRef.current = true;
            }
            return {
              blobUrl: null,
              error: errBody.error || t.ttsError,
              code: errBody.code,
              retryAfter: errBody.retryAfter,
              model: errBody.model,
              isQuotaExceeded: isQuota,
            };
          }
          const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
          if (!data.audioBase64) {
            return { blobUrl: null, error: t.ttsError };
          }
          ttsQuotaBlockedRef.current = false;
          const mime = data.mimeType || 'audio/wav';
          const binary = atob(data.audioBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
          audioCacheRef.current.set(cacheKey, blobUrl);
          return { blobUrl, error: null };
        } catch {
          return { blobUrl: null, error: t.ttsError };
        } finally {
          inFlightTtsRef.current.delete(cacheKey);
        }
      })();

      inFlightTtsRef.current.set(cacheKey, promise);
      return promise;
    },
    [appAlert, t.ttsError]
  );

  // Clean up object URLs on unmount
  useEffect(() => {
    const cache = audioCacheRef.current;
    return () => {
      stopAudio();
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, [stopAudio]);

  // Open a file tab safely
  const openFile = useCallback((filePath: string) => {
    if (!filesByPath.has(filePath)) return;
    setOpenTabPaths((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
    setActiveFilePath(filePath);
  }, [filesByPath]);

  // Auto-dive editor tab whenever active step jumps to another file
  useEffect(() => {
    if (!activeStep) return;
    if (filesByPath.has(activeStep.filePath)) {
      setOpenTabPaths((prev) =>
        prev.includes(activeStep.filePath) ? prev : [...prev, activeStep.filePath]
      );
      setActiveFilePath(activeStep.filePath);
    }
  }, [activeStep, filesByPath]);

  // Update playbackRate dynamically when changed
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speechRate;
    }
  }, [speechRate]);

  // Drive TTS playback + prefetch next step + auto-advance
  useEffect(() => {
    if (mutedAdvanceTimerRef.current !== null) {
      window.clearTimeout(mutedAdvanceTimerRef.current);
      mutedAdvanceTimerRef.current = null;
    }

    if (status !== 'playing' || !walkthrough || !activeStep) {
      if (status !== 'playing' && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setTtsSpeaking(false);
      }
      return;
    }

    const total = walkthrough.steps.length;
    const stepToken = ++activeRunTokenRef.current;
    setTtsError(null);

    const advanceOrFinish = () => {
      if (activeRunTokenRef.current !== stepToken) return;
      if (currentStepIndex < total - 1) {
        if (autoAdvance) {
          setCurrentStepIndex((prev) => Math.min(prev + 1, total - 1));
        } else {
          setStatus('paused');
        }
      } else {
        setStatus('finished');
      }
    };

    // Prefetch next step's voice only when TTS quota is healthy
    if (!muted && !ttsQuotaBlockedRef.current && currentStepIndex + 1 < total) {
      const nextStep = walkthrough.steps[currentStepIndex + 1];
      void fetchStepAudio(nextStep.spokenScript, language, voice);
    }

    if (muted) {
      setTtsLoading(false);
      setTtsSpeaking(false);
      const readingMs = Math.max(
        2600,
        Math.min(7500, Math.round((activeStep.spokenScript.length * 48) / speechRate))
      );
      mutedAdvanceTimerRef.current = window.setTimeout(advanceOrFinish, readingMs);
      return;
    }

    setTtsLoading(true);
    setTtsSpeaking(false);

    void fetchStepAudio(activeStep.spokenScript, language, voice).then((ttsRes) => {
      if (activeRunTokenRef.current !== stepToken) return;
      setTtsLoading(false);

      if (!ttsRes.blobUrl) {
        const displayMsg = ttsRes.error || t.ttsError;
        setTtsError(displayMsg);
        setAppAlert({
          id: `tts-${Date.now()}`,
          severity: ttsRes.isQuotaExceeded ? 'warning' : 'error',
          source: 'tts',
          message: displayMsg,
          code: ttsRes.code,
          retryAfter: ttsRes.retryAfter,
          model: ttsRes.model,
          isQuotaExceeded: ttsRes.isQuotaExceeded,
        });
        // Keep the walkthrough flowing gently on reading timer if TTS fails or hits quota
        mutedAdvanceTimerRef.current = window.setTimeout(advanceOrFinish, 4500);
        return;
      }

      if (!audioRef.current) {
        audioRef.current = new Audio();
      }
      const audio = audioRef.current;
      audio.src = ttsRes.blobUrl;
      audio.playbackRate = speechRate;
      audio.onended = () => {
        if (activeRunTokenRef.current !== stepToken) return;
        setTtsSpeaking(false);
        advanceOrFinish();
      };
      audio.onerror = () => {
        if (activeRunTokenRef.current !== stepToken) return;
        setTtsSpeaking(false);
        setTtsError(t.ttsError);
      };

      void audio
        .play()
        .then(() => {
          if (activeRunTokenRef.current === stepToken) {
            setTtsSpeaking(true);
          }
        })
        .catch(() => {
          if (activeRunTokenRef.current === stepToken) {
            setTtsSpeaking(false);
            setTtsError(t.ttsError);
          }
        });
    });

    return () => {
      if (mutedAdvanceTimerRef.current !== null) {
        window.clearTimeout(mutedAdvanceTimerRef.current);
        mutedAdvanceTimerRef.current = null;
      }
    };
  }, [
    status,
    currentStepIndex,
    walkthrough,
    activeStep,
    language,
    voice,
    muted,
    autoAdvance,
    speechRate,
    audioReplayNonce,
    fetchStepAudio,
    t.ttsError,
  ]);

  // Tick elapsed timer and smooth asymptotic wait curve while model performs initial reasoning
  useEffect(() => {
    if (status !== 'analyzing') return;
    const timer = window.setInterval(() => {
      setAnalysisProgress((prev) => {
        if (!prev) return prev;
        const nextElapsed = prev.elapsedSeconds + 1;
        // Smooth asymptotic curve while waiting for the first streamed token (never freezes at 29%)
        const easedWaitPercent = Math.min(
          68,
          Math.max(prev.percent, Math.round(18 + 50 * (1 - Math.exp(-nextElapsed / 18))))
        );
        const nextPercent =
          prev.stage === 'calling_model' ? easedWaitPercent : prev.percent;
        return {
          ...prev,
          elapsedSeconds: nextElapsed,
          percent: nextPercent,
        };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  // Execute Gemini analysis for a function + its recursively gathered callees with live progress
  const runExplain = useCallback(
    async (entryFn: DetectedFunction, collected: CollectedFunction[], sampleInput: string) => {
      stopAudio();
      const runToken = ++activeRunTokenRef.current;
      setTeacherOpen(true);
      setRightPanelMode('voice');
      setBottomCollapsed(false);
      setFocusedLocation(null);
      setErrorMessage(null);
      setTtsError(null);
      setWalkthrough(null);
      setCurrentStepIndex(0);
      setAnalyzingMeta({ fnName: entryFn.name, count: Math.max(0, collected.length - 1) });
      setLastRequest({ entryFn, collected, sampleInput });
      setAnalysisProgress({
        percent: 8,
        stage: 'preparing',
        model: analysisModel,
        elapsedSeconds: 0,
        stepsGenerated: 0,
        charsReceived: 0,
        activeFunction: entryFn.name,
        completedFunctions: [],
        functions: collected.map((fn) => ({
          name: fn.name,
          filePath: fn.filePath,
          depth: fn.depth,
        })),
      });
      setStatus('analyzing');

      try {
        const resp = await fetch('/api/explain', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/x-ndjson',
          },
          body: JSON.stringify({
            entryFunction: entryFn.name,
            entryFile: entryFn.filePath,
            language,
            model: analysisModel,
            streamProgress: true,
            sampleInput,
            functions: collected,
          }),
        });

        const contentType = resp.headers.get('content-type') || '';
        if (!resp.ok || !contentType.includes('application/x-ndjson') || !resp.body) {
          const data = (await resp.json()) as WalkthroughResult & {
            error?: string;
            code?: string;
            retryAfter?: string;
            model?: string;
            isQuotaExceeded?: boolean;
          };
          if (activeRunTokenRef.current !== runToken) return;
          if (!resp.ok || !Array.isArray(data.steps) || data.steps.length === 0) {
            const msg = data.error || 'Failed to generate walkthrough steps.';
            setErrorMessage(msg);
            setAppAlert({
              id: `explain-${Date.now()}`,
              severity: data.isQuotaExceeded ? 'warning' : 'error',
              source: 'explain',
              message: msg,
              code: data.code,
              retryAfter: data.retryAfter,
              model: data.model,
              isQuotaExceeded: data.isQuotaExceeded,
            });
            setStatus('error');
            return;
          }
          setAnalysisProgress((prev) => (prev ? { ...prev, percent: 100 } : prev));
          setWalkthrough(data);
          setCurrentStepIndex(0);
          setStatus('playing');
          return;
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalWalkthrough: WalkthroughResult | null = null;
        let streamError: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (activeRunTokenRef.current !== runToken) {
            await reader.cancel().catch(() => {});
            return;
          }
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            let event: {
              type?: string;
              stage?: AnalysisProgressState['stage'];
              progress?: number;
              model?: string;
              elapsedSeconds?: number;
              charsReceived?: number;
              stepsGenerated?: number;
              activeFunction?: string;
              completedFunctions?: string[];
              data?: WalkthroughResult;
              error?: string;
            };
            try {
              event = JSON.parse(trimmed);
            } catch {
              continue;
            }

            if (event.type === 'error') {
              streamError = event.error || 'Failed to generate walkthrough steps.';
            } else if (event.type === 'result' && event.data) {
              finalWalkthrough = event.data;
              setAnalysisProgress((prev) => (prev ? { ...prev, percent: 100, stage: 'finalizing' } : prev));
            } else if (event.type === 'heartbeat') {
              setAnalysisProgress((prev) => {
                if (!prev) return prev;
                const nextElapsed =
                  typeof event.elapsedSeconds === 'number'
                    ? Math.max(prev.elapsedSeconds, event.elapsedSeconds)
                    : prev.elapsedSeconds;
                return {
                  ...prev,
                  elapsedSeconds: nextElapsed,
                  stage: prev.stage === 'preparing' ? 'calling_model' : prev.stage,
                };
              });
            } else if (event.type === 'stage' || event.type === 'progress') {
              setAnalysisProgress((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  percent:
                    typeof event.progress === 'number'
                      ? Math.max(prev.percent, Math.min(99, event.progress))
                      : prev.percent,
                  stage: event.stage || prev.stage,
                  model: event.model || prev.model,
                  elapsedSeconds:
                    typeof event.elapsedSeconds === 'number'
                      ? Math.max(prev.elapsedSeconds, event.elapsedSeconds)
                      : prev.elapsedSeconds,
                  charsReceived:
                    typeof event.charsReceived === 'number'
                      ? event.charsReceived
                      : prev.charsReceived,
                  stepsGenerated:
                    typeof event.stepsGenerated === 'number'
                      ? event.stepsGenerated
                      : prev.stepsGenerated,
                  activeFunction: event.activeFunction ?? prev.activeFunction,
                  completedFunctions: Array.isArray(event.completedFunctions)
                    ? event.completedFunctions
                    : prev.completedFunctions,
                };
              });
            }
          }
        }

        if (activeRunTokenRef.current !== runToken) return;

        if (streamError) {
          setErrorMessage(streamError);
          setAppAlert({
            id: `explain-stream-${Date.now()}`,
            severity: streamError.includes('Free Tier') || streamError.includes('سهمیه') ? 'warning' : 'error',
            source: 'explain',
            message: streamError,
          });
          setStatus('error');
          return;
        }
        if (!finalWalkthrough || !Array.isArray(finalWalkthrough.steps) || finalWalkthrough.steps.length === 0) {
          setErrorMessage('Failed to generate walkthrough steps.');
          setStatus('error');
          return;
        }

        setWalkthrough(finalWalkthrough);
        setCurrentStepIndex(0);
        setStatus('playing');
      } catch {
        if (activeRunTokenRef.current !== runToken) return;
        setErrorMessage(
          language === 'fa'
            ? 'ارتباط با سرور برای تحلیل کد برقرار نشد. لطفاً دوباره تلاش کنید.'
            : 'Unable to reach the server to analyze this function.'
        );
        setStatus('error');
      }
    },
    [language, analysisModel, stopAudio]
  );

  // Clicking the green Play button on a function in the editor gutter
  const handleTriggerFunctionPlay = useCallback(
    (fn: DetectedFunction) => {
      const collected = collectCallTree(fn, allFunctions, { maxDepth: 4, maxFunctions: 14 });
      setPendingAnalysis({ entryFn: fn, collected });
    },
    [allFunctions]
  );

  const handleCloseTab = (filePath: string) => {
    setOpenTabPaths((prev) => {
      const next = prev.filter((p) => p !== filePath);
      if (activeFilePath === filePath) {
        setActiveFilePath(next.length > 0 ? next[next.length - 1] : null);
      }
      return next;
    });
  };

  const handleUpdateFileContent = (filePath: string, content: string) => {
    setFiles((prev) => prev.map((f) => (f.path === filePath ? { ...f, content } : f)));
  };

  const handleProjectLoaded = (
    name: string,
    newFiles: CodeFile[],
    preferredEntry?: string,
    sampleInput?: string,
    newDirectories: string[] = []
  ) => {
    stopAudio();
    activeRunTokenRef.current += 1;
    qaRequestTokenRef.current += 1;
    setProjectName(name);
    setFiles(newFiles);
    setDirectories(newDirectories);
    setWalkthrough(null);
    setCurrentStepIndex(0);
    setStatus('idle');
    setErrorMessage(null);
    setTtsError(null);
    setQaMessages([]);
    setQaLoading(false);
    setQaError(null);
    setFocusedLocation(null);
    setDefaultSampleInput(sampleInput || '');

    const firstFile =
      (preferredEntry && newFiles.find((f) => f.path === preferredEntry)?.path) ||
      newFiles[0]?.path ||
      null;
    setOpenTabPaths(firstFile ? [firstFile] : []);
    setActiveFilePath(firstFile);
  };

  const handleAskCode = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || files.length === 0) return;

      const reqToken = ++qaRequestTokenRef.current;
      const userMsg: CodeQAMessage = {
        id: `u-${Date.now()}-${reqToken}`,
        role: 'user',
        content: trimmed,
        createdAt: Date.now(),
      };

      const historySnapshot = qaMessages.slice(-4).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 600),
      }));

      setTeacherOpen(true);
      setRightPanelMode('qa');
      setQaError(null);
      setQaLoading(true);
      setQaMessages((prev) => [...prev, userMsg]);

      try {
        const bundle = buildGroundedContext(trimmed, files, allFunctions, {
          activeFilePath,
          maxFiles: 12,
          maxTotalChars: 52000,
          maxFileChars: 11000,
        });

        const resp = await fetch('/api/ask-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: trimmed,
            language,
            model: analysisModel,
            repoMap: bundle.repoMapText,
            contextFiles: bundle.selectedFiles,
            fileLineCounts: bundle.fileLineCounts,
            history: historySnapshot,
          }),
        });

        const data = (await resp.json()) as {
          answer?: string;
          notFoundInSource?: boolean;
          references?: CodeReference[];
          followUps?: string[];
          analyzedFilesCount?: number;
          analyzedFiles?: string[];
          model?: string;
          error?: string;
          code?: string;
          retryAfter?: string;
          isQuotaExceeded?: boolean;
        };

        if (qaRequestTokenRef.current !== reqToken) return;

        if (!resp.ok || !data.answer) {
          const msg = data.error || t.qaErrorFallback;
          setQaError(msg);
          setAppAlert({
            id: `qa-${Date.now()}`,
            severity: data.isQuotaExceeded ? 'warning' : 'error',
            source: 'qa',
            message: msg,
            code: data.code,
            retryAfter: data.retryAfter,
            model: data.model,
            isQuotaExceeded: data.isQuotaExceeded,
          });
          return;
        }

        const assistantMsg: CodeQAMessage = {
          id: `a-${Date.now()}-${reqToken}`,
          role: 'assistant',
          content: data.answer,
          references: Array.isArray(data.references) ? data.references : [],
          followUps: Array.isArray(data.followUps) ? data.followUps : [],
          notFoundInSource: data.notFoundInSource === true,
          analyzedFilesCount: data.analyzedFilesCount,
          analyzedFiles: data.analyzedFiles,
          model: data.model || analysisModel,
          createdAt: Date.now(),
        };
        setQaMessages((prev) => [...prev, assistantMsg]);
      } catch {
        if (qaRequestTokenRef.current !== reqToken) return;
        setQaError(t.qaErrorFallback);
      } finally {
        if (qaRequestTokenRef.current === reqToken) {
          setQaLoading(false);
        }
      }
    },
    [files, allFunctions, activeFilePath, language, analysisModel, qaMessages, t.qaErrorFallback]
  );

  const handleClearQA = useCallback(() => {
    qaRequestTokenRef.current += 1;
    setQaMessages([]);
    setQaLoading(false);
    setQaError(null);
    setFocusedLocation(null);
  }, []);

  const handleJumpToReference = useCallback(
    (ref: CodeReference) => {
      if (!filesByPath.has(ref.filePath)) return;
      openFile(ref.filePath);
      setFocusedLocation({
        filePath: ref.filePath,
        line: ref.line,
        nonce: Date.now(),
      });
      if (window.innerWidth < 768) {
        setTeacherOpen(false);
      }
    },
    [filesByPath, openFile]
  );

  const handlePlayPause = useCallback(() => {
    if (!walkthrough) return;
    if (status === 'playing') {
      setStatus('paused');
    } else if (status === 'finished') {
      setCurrentStepIndex(0);
      setStatus('playing');
    } else {
      setStatus('playing');
    }
  }, [status, walkthrough]);

  const handlePrev = useCallback(() => {
    if (!walkthrough) return;
    setCurrentStepIndex((prev) => Math.max(0, prev - 1));
    setStatus((prev) => (prev === 'finished' ? 'paused' : prev));
  }, [walkthrough]);

  const handleNext = useCallback(() => {
    if (!walkthrough) return;
    setCurrentStepIndex((prev) => Math.min(walkthrough.steps.length - 1, prev + 1));
  }, [walkthrough]);

  const handleReplay = useCallback(() => {
    if (!walkthrough) return;
    ttsQuotaBlockedRef.current = false;
    setTtsError(null);
    setAppAlert((prev) => (prev?.source === 'tts' ? null : prev));
    setStatus('playing');
    setAudioReplayNonce((n) => n + 1);
  }, [walkthrough]);

  const handleJumpToStep = useCallback((idx: number) => {
    setCurrentStepIndex(idx);
    setStatus('playing');
  }, []);

  const handleJumpToFunction = useCallback(
    (functionName: string) => {
      if (!walkthrough) return;
      const idx = walkthrough.steps.findIndex((s) => s.functionName === functionName);
      if (idx !== -1) {
        setCurrentStepIndex(idx);
        setStatus('paused');
      }
    },
    [walkthrough]
  );

  const handleJumpToFileLine = useCallback(
    (filePath: string, line: number) => {
      openFile(filePath);
      if (!walkthrough) return;
      const idx = walkthrough.steps.findIndex(
        (s) => s.filePath === filePath && s.line === line
      );
      if (idx !== -1) {
        setCurrentStepIndex(idx);
        setStatus('paused');
      }
    },
    [openFile, walkthrough]
  );

  // Global keyboard shortcuts (Space play/pause, Left/Right step, Esc close modal)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setImportModalTab(null);
        setPendingAnalysis(null);
        setSettingsOpen(false);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (!walkthrough) return;
      if (e.key === ' ') {
        e.preventDefault();
        handlePlayPause();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [walkthrough, handlePlayPause, handleNext, handlePrev]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0D1117] text-[#E6EDF3] overflow-hidden">
      <TopBar
        t={t}
        language={language}
        projectName={projectName}
        voice={voice}
        onToggleLanguage={(lang) => setLanguage(lang)}
        onVoiceChange={(v) => setVoice(v)}
        onOpenImport={() => setImportModalTab('github')}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleSidebar={() => setSidebarOpen((p) => !p)}
        onToggleTeacher={() => setTeacherOpen((p) => !p)}
        sidebarOpen={sidebarOpen}
        teacherOpen={teacherOpen}
      />

      {appAlert && (
        <AppAlertBanner
          alert={appAlert}
          language={language}
          onDismiss={() => setAppAlert(null)}
          onMuteAndContinue={() => {
            setMuted(true);
            setTtsError(null);
            setAppAlert(null);
          }}
        />
      )}

      {/* Main 3-column IDE workspace (strictly LTR like VS Code: Explorer left, Editor center, Teacher right) */}
      <div dir="ltr" className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Left Explorer Panel */}
        {sidebarOpen && (
          <div className="w-[248px] shrink-0 h-full absolute lg:static inset-y-0 left-0 z-30 lg:z-auto shadow-2xl lg:shadow-none">
            <FileExplorer
              t={t}
              language={language}
              files={files}
              directories={directories}
              activeFilePath={activeFilePath}
              highlightedFilePath={activeStep?.filePath || null}
              functionsByFile={functionsByFile}
              onSelectFile={(path) => {
                openFile(path);
                if (window.innerWidth < 1024) setSidebarOpen(false);
              }}
              onOpenImportTab={(tab) => setImportModalTab(tab)}
            />
          </div>
        )}

        {/* Center Editor + Controls + Bottom Stack/Graph Panel */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <CodeEditor
            t={t}
            openTabs={openTabs}
            activeFile={activeFile}
            activeFileFunctions={activeFileFunctions}
            activeStep={activeStep}
            isAnalyzing={status === 'analyzing'}
            hasWorkspaceFiles={files.length > 0}
            focusedLocation={focusedLocation}
            onOpenImport={(tab) => setImportModalTab(tab)}
            onSelectTab={openFile}
            onCloseTab={handleCloseTab}
            onTriggerFunctionPlay={handleTriggerFunctionPlay}
            onUpdateFileContent={handleUpdateFileContent}
          />

          <PlaybackControls
            t={t}
            language={language}
            status={status}
            currentStepIndex={currentStepIndex}
            totalSteps={walkthrough?.steps.length || 0}
            speechRate={speechRate}
            autoAdvance={autoAdvance}
            muted={muted}
            ttsLoading={ttsLoading}
            onPlayPause={handlePlayPause}
            onPrev={handlePrev}
            onNext={handleNext}
            onReplay={handleReplay}
            onToggleAutoAdvance={() => setAutoAdvance((p) => !p)}
            onToggleMute={() => setMuted((p) => !p)}
            onRateChange={setSpeechRate}
          />

          <BottomPanel
            t={t}
            language={language}
            activeTab={bottomTab}
            collapsed={bottomCollapsed}
            walkthrough={walkthrough}
            activeStep={activeStep}
            currentStepIndex={currentStepIndex}
            onTabChange={setBottomTab}
            onToggleCollapse={() => setBottomCollapsed((p) => !p)}
            onJumpToFunction={handleJumpToFunction}
            onJumpToFileLine={handleJumpToFileLine}
          />
        </main>

        {/* Right Patient Teacher Voice Panel */}
        {teacherOpen && (
          <div className="w-[340px] xl:w-[376px] max-w-[92vw] shrink-0 h-full absolute md:static inset-y-0 right-0 z-30 md:z-auto shadow-2xl md:shadow-none">
            <TeacherPanel
              t={t}
              language={language}
              status={status}
              walkthrough={walkthrough}
              currentStepIndex={currentStepIndex}
              activeStep={activeStep}
              analyzingFnName={analyzingMeta.fnName}
              analyzingCount={analyzingMeta.count}
              analysisProgress={analysisProgress}
              errorMessage={errorMessage}
              ttsLoading={ttsLoading}
              ttsSpeaking={ttsSpeaking}
              ttsError={ttsError}
              onJumpToStep={handleJumpToStep}
              onRetryAudio={handleReplay}
              onRetryAnalysis={() => {
                if (lastRequest) {
                  void runExplain(
                    lastRequest.entryFn,
                    lastRequest.collected,
                    lastRequest.sampleInput
                  );
                }
              }}
              onOpenSampleInputEdit={() => {
                if (lastRequest) {
                  setPendingAnalysis({
                    entryFn: lastRequest.entryFn,
                    collected: lastRequest.collected,
                  });
                }
              }}
              panelMode={rightPanelMode}
              onPanelModeChange={setRightPanelMode}
              hasWorkspaceFiles={files.length > 0}
              totalFilesCount={files.length}
              qaMessages={qaMessages}
              qaLoading={qaLoading}
              qaError={qaError}
              activeModel={analysisModel}
              allFunctions={allFunctions}
              onAskCode={(q) => void handleAskCode(q)}
              onClearQA={handleClearQA}
              onJumpToReference={handleJumpToReference}
              onPlayFunction={handleTriggerFunctionPlay}
              onOpenImport={(tab) => setImportModalTab(tab)}
            />
          </div>
        )}
      </div>

      {/* Import Repository / Local / Sample Modal */}
      {importModalTab && (
        <ImportModal
          t={t}
          language={language}
          initialTab={importModalTab}
          onClose={() => setImportModalTab(null)}
          onProjectLoaded={handleProjectLoaded}
        />
      )}

      {/* Optional Sample Input Modal before launching Gemini analysis */}
      {pendingAnalysis && (
        <SampleInputModal
          t={t}
          entryFnName={pendingAnalysis.entryFn.name}
          collectedFunctions={pendingAnalysis.collected}
          initialInput={lastRequest?.sampleInput || defaultSampleInput}
          onClose={() => setPendingAnalysis(null)}
          onStart={(input) => {
            const { entryFn, collected } = pendingAnalysis;
            setPendingAnalysis(null);
            setDefaultSampleInput(input);
            void runExplain(entryFn, collected, input);
          }}
        />
      )}

      {/* Server Connection & Model Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          t={t}
          language={language}
          activeModel={analysisModel}
          onSaveModel={(modelId) => setAnalysisModel(modelId)}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
