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
  GitHubRepoMeta,
  Language,
  PlaybackStatus,
  QAProgressState,
  RightPanelMode,
  VoiceName,
  WalkthroughResult,
} from './types';
import { TRANSLATIONS } from './i18n/translations';
import { collectCallTree, detectAllFunctions } from './utils/codeAnalyzer';
import {
  buildGroundedContext,
  extractLocalImportCandidates,
  rankCandidateFilePaths,
} from './utils/sourceRetriever';
import { loadPreferences, savePreferences } from './utils/languages';
import { readLocalFileAsTextSafe } from './utils/localImporter';
import { TopBar } from './components/TopBar';
import { AppAlertBanner } from './components/AppAlertBanner';
import { FileExplorer } from './components/FileExplorer';
import { CodeEditor } from './components/CodeEditor';
import { PlaybackControls } from './components/PlaybackControls';
import { TeacherPanel } from './components/TeacherPanel';
import { BottomPanel } from './components/BottomPanel';
import { ImportModal, type LocalImportMeta } from './components/ImportModal';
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
  const [githubMeta, setGithubMeta] = useState<GitHubRepoMeta | null>(null);
  const [workspaceVersion, setWorkspaceVersion] = useState<number>(0);
  const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null);
  const [fileLoadError, setFileLoadError] = useState<string | null>(null);
  const [openTabPaths, setOpenTabPaths] = useState<string[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [defaultSampleInput, setDefaultSampleInput] = useState<string>('');

  const filesRef = useRef<CodeFile[]>([]);
  const githubMetaRef = useRef<GitHubRepoMeta | null>(null);
  const localFileHandlesRef = useRef<Map<string, File>>(new Map());
  const workspaceVersionRef = useRef<number>(0);
  const loadingFilePathsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    filesRef.current = files;
  }, [files]);
  useEffect(() => {
    githubMetaRef.current = githubMeta;
  }, [githubMeta]);
  useEffect(() => {
    workspaceVersionRef.current = workspaceVersion;
  }, [workspaceVersion]);

  // Layout panel state
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [teacherOpen, setTeacherOpen] = useState<boolean>(true);
  const [rightPanelMode, setRightPanelMode] = useState<RightPanelMode>('voice');
  const [bottomTab, setBottomTab] = useState<BottomTab>('stack');
  const [bottomCollapsed, setBottomCollapsed] = useState<boolean>(false);

  // Source-grounded Code Q&A state
  const [qaMessages, setQaMessages] = useState<CodeQAMessage[]>([]);
  const [qaLoading, setQaLoading] = useState<boolean>(false);
  const [qaProgress, setQaProgress] = useState<QAProgressState | null>(null);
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
  const [ttsNoticeDismissed, setTtsNoticeDismissed] = useState<boolean>(false);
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

  // Multi-file detected function index (skip unloaded lazy placeholders for O(loaded) performance)
  const allFunctions = useMemo(
    () => detectAllFunctions(files.filter((f) => f.isLoaded !== false && f.content.length > 0)),
    [files]
  );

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

  // Fetch 1..N lazy-indexed file contents from raw.githubusercontent.com via backend proxy
  const loadLazyFiles = useCallback(
    async (
      paths: string[],
      metaOverride?: GitHubRepoMeta | null
    ): Promise<{
      updatedFiles: CodeFile[];
      loadedCount: number;
      errors: Array<{ path: string; error: string }>;
    }> => {
      const meta = metaOverride ?? githubMetaRef.current;
      const localHandles = localFileHandlesRef.current;
      const reqVersion = workspaceVersionRef.current;
      const currentSnapshot = filesRef.current;
      if (paths.length === 0) {
        return { updatedFiles: currentSnapshot, loadedCount: 0, errors: [] };
      }

      const unique = Array.from(new Set(paths)).filter(Boolean).slice(0, 20);

      // Local lazy mode fast-path: read directly from in-browser File handles (0 server calls!)
      if (!meta && localHandles.size > 0) {
        for (const p of unique) loadingFilePathsRef.current.add(p);
        try {
          const loadedMap = new Map<string, { content: string; size: number }>();
          const errors: Array<{ path: string; error: string }> = [];

          await Promise.all(
            unique.map(async (filePath) => {
              const handle = localHandles.get(filePath);
              if (!handle) {
                errors.push({
                  path: filePath,
                  error:
                    language === 'fa'
                      ? 'مرجع فایل محلی در دسترس نیست.'
                      : 'Local file handle is unavailable.',
                });
                return;
              }
              try {
                const res = await readLocalFileAsTextSafe(handle);
                if (!res.ok) {
                  errors.push({
                    path: filePath,
                    error:
                      language === 'fa'
                        ? 'این فایل باینری است و قابل نمایش متنی نیست.'
                        : 'This file is binary and cannot be displayed as text.',
                  });
                  return;
                }
                loadedMap.set(filePath, { content: res.content, size: handle.size });
              } catch {
                errors.push({
                  path: filePath,
                  error:
                    language === 'fa'
                      ? 'خطا در خواندن فایل محلی.'
                      : 'Failed to read local file.',
                });
              }
            })
          );

          if (workspaceVersionRef.current !== reqVersion) {
            return { updatedFiles: filesRef.current, loadedCount: 0, errors: [] };
          }

          if (loadedMap.size === 0) {
            return { updatedFiles: filesRef.current, loadedCount: 0, errors };
          }

          const nextSnapshot = filesRef.current.map((file) => {
            const loaded = loadedMap.get(file.path);
            if (!loaded) return file;
            return {
              ...file,
              content: loaded.content,
              size: loaded.size,
              isLoaded: true,
            };
          });
          filesRef.current = nextSnapshot;
          setFiles((prev) =>
            prev.map((file) => {
              const loaded = loadedMap.get(file.path);
              if (!loaded) return file;
              return {
                ...file,
                content: loaded.content,
                size: loaded.size,
                isLoaded: true,
              };
            })
          );
          return {
            updatedFiles: nextSnapshot,
            loadedCount: loadedMap.size,
            errors,
          };
        } finally {
          for (const p of unique) loadingFilePathsRef.current.delete(p);
        }
      }

      if (!meta) {
        return { updatedFiles: currentSnapshot, loadedCount: 0, errors: [] };
      }

      for (const p of unique) loadingFilePathsRef.current.add(p);

      try {
        const resp = await fetch('/api/github/files', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner: meta.owner,
            repo: meta.repo,
            ref: meta.branch,
            subPath: meta.subPath || '',
            paths: unique,
          }),
        });

        let data: {
          files?: Array<{ path: string; language: string; content: string; size: number }>;
          errors?: Array<{ path: string; error: string }>;
          error?: string;
        } = {};
        try {
          data = (await resp.json()) as typeof data;
        } catch {
          // non-JSON fallback
        }

        // Ignore stale response if user switched repositories while fetching
        if (workspaceVersionRef.current !== reqVersion) {
          return { updatedFiles: filesRef.current, loadedCount: 0, errors: [] };
        }

        if (!resp.ok) {
          const errMsg =
            data.error ||
            (language === 'fa'
              ? 'خطا در دریافت محتوای فایل از گیت‌هاب.'
              : 'Failed to load file contents from GitHub.');
          return {
            updatedFiles: filesRef.current,
            loadedCount: 0,
            errors: unique.map((path) => ({ path, error: errMsg })),
          };
        }

        const fetchedMap = new Map<
          string,
          { content: string; language: string; size: number }
        >();
        for (const f of data.files || []) {
          fetchedMap.set(f.path, {
            content: f.content,
            language: f.language,
            size: f.size,
          });
        }

        if (fetchedMap.size === 0) {
          return {
            updatedFiles: filesRef.current,
            loadedCount: 0,
            errors: data.errors || [],
          };
        }

        const nextSnapshot = filesRef.current.map((file) => {
          const fetched = fetchedMap.get(file.path);
          if (!fetched) return file;
          return {
            ...file,
            content: fetched.content,
            language: fetched.language || file.language,
            size: fetched.size,
            isLoaded: true,
          };
        });
        filesRef.current = nextSnapshot;
        setFiles((prev) =>
          prev.map((file) => {
            const fetched = fetchedMap.get(file.path);
            if (!fetched) return file;
            return {
              ...file,
              content: fetched.content,
              language: fetched.language || file.language,
              size: fetched.size,
              isLoaded: true,
            };
          })
        );

        return {
          updatedFiles: nextSnapshot,
          loadedCount: fetchedMap.size,
          errors: data.errors || [],
        };
      } catch {
        const errMsg =
          language === 'fa'
            ? 'ارتباط با سرور برای دریافت فایل برقرار نشد.'
            : 'Unable to reach server to fetch file content.';
        return {
          updatedFiles: filesRef.current,
          loadedCount: 0,
          errors: unique.map((path) => ({ path, error: errMsg })),
        };
      } finally {
        for (const p of unique) loadingFilePathsRef.current.delete(p);
      }
    },
    [language]
  );

  // Trigger on-demand loading for a single lazy file in the editor
  const fetchSingleLazyFile = useCallback(
    async (filePath: string) => {
      if (!githubMetaRef.current && !localFileHandlesRef.current.has(filePath)) return;
      const reqVersion = workspaceVersionRef.current;
      setLoadingFilePath(filePath);
      setFileLoadError(null);
      const res = await loadLazyFiles([filePath]);
      if (workspaceVersionRef.current !== reqVersion) return;
      setLoadingFilePath((prev) => (prev === filePath ? null : prev));
      if (res.loadedCount === 0 && res.errors.length > 0) {
        const matchErr = res.errors.find((e) => e.path === filePath)?.error || res.errors[0].error;
        setFileLoadError(matchErr);
      }
    },
    [loadLazyFiles]
  );

  // Open a file tab safely (auto-loads content if indexed in lazy mode)
  const openFile = useCallback(
    (filePath: string) => {
      const target = filesByPath.get(filePath);
      if (!target) return;
      setOpenTabPaths((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
      setActiveFilePath(filePath);
      setFileLoadError(null);
      if (
        target.isLoaded === false &&
        (githubMetaRef.current || localFileHandlesRef.current.has(filePath))
      ) {
        void fetchSingleLazyFile(filePath);
      }
    },
    [filesByPath, fetchSingleLazyFile]
  );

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
      setTtsNoticeDismissed(false);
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
          let data: Partial<WalkthroughResult> & {
            error?: string;
            code?: string;
            retryAfter?: string;
            model?: string;
            isQuotaExceeded?: boolean;
          } = {};
          try {
            data = (await resp.json()) as typeof data;
          } catch {
            // Non-JSON upstream/proxy response
          }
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
          setWalkthrough(data as WalkthroughResult);
          setCurrentStepIndex(0);
          setStatus('playing');
          return;
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalWalkthrough: WalkthroughResult | null = null;
        let streamError: string | null = null;
        let streamErrorMeta: {
          code?: string;
          retryAfter?: string;
          model?: string;
          isQuotaExceeded?: boolean;
        } = {};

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
              code?: string;
              retryAfter?: string;
              isQuotaExceeded?: boolean;
            };
            try {
              event = JSON.parse(trimmed);
            } catch {
              continue;
            }

            if (event.type === 'error') {
              streamError = event.error || 'Failed to generate walkthrough steps.';
              streamErrorMeta = {
                code: event.code,
                retryAfter: event.retryAfter,
                model: event.model,
                isQuotaExceeded: event.isQuotaExceeded,
              };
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
            severity:
              streamErrorMeta.isQuotaExceeded ||
              streamError.includes('Free Tier') ||
              streamError.includes('سهمیه')
                ? 'warning'
                : 'error',
            source: 'explain',
            message: streamError,
            code: streamErrorMeta.code,
            retryAfter: streamErrorMeta.retryAfter,
            model: streamErrorMeta.model,
            isQuotaExceeded: streamErrorMeta.isQuotaExceeded,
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
    newDirectories: string[] = [],
    newGithubMeta?: GitHubRepoMeta | null,
    localMeta?: LocalImportMeta | null
  ) => {
    stopAudio();
    activeRunTokenRef.current += 1;
    qaRequestTokenRef.current += 1;
    loadingFilePathsRef.current.clear();

    const nextVersion = workspaceVersionRef.current + 1;
    workspaceVersionRef.current = nextVersion;
    githubMetaRef.current = newGithubMeta || null;
    localFileHandlesRef.current = localMeta?.handles ? new Map(localMeta.handles) : new Map();
    filesRef.current = newFiles;

    setWorkspaceVersion(nextVersion);
    setProjectName(name);
    setFiles(newFiles);
    setDirectories(newDirectories);
    setGithubMeta(newGithubMeta || null);
    setLoadingFilePath(null);
    setFileLoadError(null);
    setWalkthrough(null);
    setCurrentStepIndex(0);
    setStatus('idle');
    setErrorMessage(null);
    setTtsError(null);
    setQaMessages([]);
    setQaLoading(false);
    setQaProgress(null);
    setQaError(null);
    setFocusedLocation(null);
    setDefaultSampleInput(sampleInput || '');

    const isLazyLocal = localMeta?.mode === 'lazy';
    if (newGithubMeta?.mode === 'lazy' || isLazyLocal) {
      // Do not eagerly load an arbitrary file on giant repos; let users browse, search, or ask!
      setOpenTabPaths([]);
      setActiveFilePath(null);
      const countText = newFiles.length.toLocaleString();
      const isTruncated = Boolean(newGithubMeta?.truncated || localMeta?.truncated);
      setAppAlert({
        id: `lazy-info-${Date.now()}`,
        severity: 'warning',
        source: 'github',
        message: isLazyLocal
          ? language === 'fa'
            ? isTruncated
              ? `این پوشه محلی بسیار بزرگ است و ${countText} فایل در حالت هوشمند (Lazy) فهرست شد. هر فایلی را کلیک کنید یا در «پرسش از کد» سؤال بپرسید تا همان لحظه از سیستم خوانده شود.`
              : `این پوشه محلی با ${countText} فایل بدون از قلم افتادن در حالت هوشمند (Lazy) فهرست شد. برای سرعت بالا، محتوای هر فایل هنگام کلیک یا پرسش در لحظه خوانده می‌شود.`
            : isTruncated
            ? `This large local folder was indexed in Lazy mode (${countText} files, cap reached). Click any file or use Ask Code to read it on demand.`
            : `Indexed all ${countText} local files in Lazy mode. File contents are read on demand when you click them or ask a question.`
          : language === 'fa'
          ? isTruncated
            ? `این مخزن بسیار بزرگ است و ${countText} فایل در حالت هوشمند (Lazy) فهرست شد (سقف درختی گیت‌هاب). هر فایلی را کلیک کنید یا در بخش «پرسش از کد» سؤال بپرسید تا محتوای آن در لحظه دریافت شود.`
            : `این مخزن با ${countText} فایل در حالت هوشمند (Lazy) بارگذاری شد. برای سرعت بالا، محتوای هر فایل هنگام کلیک یا پرسش در لحظه دریافت می‌شود.`
          : isTruncated
          ? `This giant repository was indexed in Lazy mode (${countText} files, GitHub tree API cap reached). Click any file or use Ask Code to fetch files on demand.`
          : `Loaded ${countText} files in Lazy mode. File contents are fetched on demand when you click them or ask a question.`,
      });
    } else {
      setAppAlert((prev) => (prev?.source === 'github' ? null : prev));
      const firstFile =
        (preferredEntry && newFiles.find((f) => f.path === preferredEntry)?.path) ||
        newFiles[0]?.path ||
        null;
      setOpenTabPaths(firstFile ? [firstFile] : []);
      setActiveFilePath(firstFile);
    }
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
      setQaProgress({ stage: 'ranking', files: [] });
      setQaMessages((prev) => [...prev, userMsg]);

      try {
        let contextFilesSource = filesRef.current;
        let contextFunctions = allFunctions;
        const isLazyWorkspace =
          githubMetaRef.current?.mode === 'lazy' || localFileHandlesRef.current.size > 0;

        if (isLazyWorkspace) {
          // Pass 1: IDF + boundary-safe + CamelCase-aware path ranking across all 50k+ paths
          const candidates = rankCandidateFilePaths(trimmed, contextFilesSource, contextFunctions, {
            maxCandidates: 12,
            activeFilePath,
          });
          const unloaded = candidates.filter((p) => {
            const f = contextFilesSource.find((item) => item.path === p);
            return f && f.isLoaded === false;
          });
          if (unloaded.length > 0) {
            if (qaRequestTokenRef.current === reqToken) {
              setQaProgress({ stage: 'fetching', files: unloaded });
            }
            const fetchRes = await loadLazyFiles(unloaded);
            if (qaRequestTokenRef.current !== reqToken) return;
            contextFilesSource = fetchRes.updatedFiles;
          }

          // Pass 2: Lightweight 1-hop local import/module expansion (0 GitHub REST quota)
          const seedLookup = new Set(candidates.slice(0, 4));
          const seedFiles = contextFilesSource.filter(
            (f) => seedLookup.has(f.path) && f.isLoaded !== false && f.content.length > 0
          );
          const importedExtras = extractLocalImportCandidates(seedFiles, contextFilesSource, 6);
          if (importedExtras.length > 0) {
            if (qaRequestTokenRef.current === reqToken) {
              setQaProgress({ stage: 'expanding_imports', files: importedExtras });
            }
            const extraRes = await loadLazyFiles(importedExtras);
            if (qaRequestTokenRef.current !== reqToken) return;
            contextFilesSource = extraRes.updatedFiles;
          }

          contextFunctions = detectAllFunctions(
            contextFilesSource.filter((f) => f.isLoaded !== false && f.content.length > 0)
          );
        }

        const bundle = buildGroundedContext(trimmed, contextFilesSource, contextFunctions, {
          activeFilePath,
          maxFiles: 12,
          maxTotalChars: 52000,
          maxFileChars: 11000,
        });

        if (qaRequestTokenRef.current === reqToken) {
          setQaProgress({
            stage: 'analyzing',
            files: bundle.selectedFiles.map((f) => f.filePath),
          });
        }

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

        let data: {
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
        } = {};
        try {
          data = (await resp.json()) as typeof data;
        } catch {
          // Non-JSON upstream/proxy response
        }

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
          setQaProgress(null);
        }
      }
    },
    [files, allFunctions, activeFilePath, language, analysisModel, qaMessages, loadLazyFiles, t.qaErrorFallback]
  );

  const handleClearQA = useCallback(() => {
    qaRequestTokenRef.current += 1;
    setQaMessages([]);
    setQaLoading(false);
    setQaProgress(null);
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
    setTtsNoticeDismissed(false);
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
              workspaceVersion={workspaceVersion}
              isLazyRepo={githubMeta?.mode === 'lazy'}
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
            language={language}
            openTabs={openTabs}
            activeFile={activeFile}
            activeFileFunctions={activeFileFunctions}
            activeStep={activeStep}
            isAnalyzing={status === 'analyzing'}
            hasWorkspaceFiles={files.length > 0}
            loadingFilePath={loadingFilePath}
            fileLoadError={fileLoadError}
            focusedLocation={focusedLocation}
            onOpenImport={(tab) => setImportModalTab(tab)}
            onSelectTab={openFile}
            onCloseTab={handleCloseTab}
            onTriggerFunctionPlay={handleTriggerFunctionPlay}
            onUpdateFileContent={handleUpdateFileContent}
            onRetryLoadFile={(fp) => void fetchSingleLazyFile(fp)}
            ttsLoading={ttsLoading}
            ttsNoticeDismissed={ttsNoticeDismissed}
            onDismissTtsNotice={() => setTtsNoticeDismissed(true)}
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
              qaProgress={qaProgress}
              qaError={qaError}
              activeModel={analysisModel}
              allFunctions={allFunctions}
              onAskCode={(q) => void handleAskCode(q)}
              onClearQA={handleClearQA}
              onJumpToReference={handleJumpToReference}
              onPlayFunction={handleTriggerFunctionPlay}
              onOpenImport={(tab) => setImportModalTab(tab)}
              onAlert={setAppAlert}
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
