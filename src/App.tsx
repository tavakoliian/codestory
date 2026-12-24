import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnalysisProgressState,
  BottomTab,
  CodeFile,
  CollectedFunction,
  DetectedFunction,
  Language,
  PlaybackStatus,
  VoiceName,
  WalkthroughResult,
} from './types';
import { TRANSLATIONS } from './i18n/translations';
import { collectCallTree, detectAllFunctions } from './utils/codeAnalyzer';
import { loadPreferences, savePreferences } from './utils/languages';
import { TopBar } from './components/TopBar';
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
  const [bottomTab, setBottomTab] = useState<BottomTab>('stack');
  const [bottomCollapsed, setBottomCollapsed] = useState<boolean>(false);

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
  const [audioReplayNonce, setAudioReplayNonce] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const inFlightTtsRef = useRef<Map<string, Promise<string | null>>>(new Map());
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

  // Fetch & cache WAV audio from Gemini TTS
  const fetchStepAudio = useCallback(
    async (text: string, lang: Language, voiceName: VoiceName): Promise<string | null> => {
      const trimmed = text.trim();
      if (!trimmed) return null;

      const cacheKey = `${lang}:${voiceName}:${trimmed}`;
      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) return cached;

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
            return null;
          }
          const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
          if (!data.audioBase64) return null;
          const mime = data.mimeType || 'audio/wav';
          const binary = atob(data.audioBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
          audioCacheRef.current.set(cacheKey, blobUrl);
          return blobUrl;
        } catch {
          return null;
        } finally {
          inFlightTtsRef.current.delete(cacheKey);
        }
      })();

      inFlightTtsRef.current.set(cacheKey, promise);
      return promise;
    },
    []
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

    // Prefetch next step's voice in background so transitions feel seamless
    if (!muted && currentStepIndex + 1 < total) {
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

    void fetchStepAudio(activeStep.spokenScript, language, voice).then((blobUrl) => {
      if (activeRunTokenRef.current !== stepToken) return;
      setTtsLoading(false);

      if (!blobUrl) {
        setTtsError(t.ttsError);
        // Keep the walkthrough flowing gently on reading timer if TTS fails transiently
        mutedAdvanceTimerRef.current = window.setTimeout(advanceOrFinish, 4500);
        return;
      }

      if (!audioRef.current) {
        audioRef.current = new Audio();
      }
      const audio = audioRef.current;
      audio.src = blobUrl;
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
      setBottomCollapsed(false);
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
          const data = (await resp.json()) as WalkthroughResult & { error?: string };
          if (activeRunTokenRef.current !== runToken) return;
          if (!resp.ok || !Array.isArray(data.steps) || data.steps.length === 0) {
            setErrorMessage(data.error || 'Failed to generate walkthrough steps.');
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
    setProjectName(name);
    setFiles(newFiles);
    setDirectories(newDirectories);
    setWalkthrough(null);
    setCurrentStepIndex(0);
    setStatus('idle');
    setErrorMessage(null);
    setTtsError(null);
    setDefaultSampleInput(sampleInput || '');

    const firstFile =
      (preferredEntry && newFiles.find((f) => f.path === preferredEntry)?.path) ||
      newFiles[0]?.path ||
      null;
    setOpenTabPaths(firstFile ? [firstFile] : []);
    setActiveFilePath(firstFile);
  };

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
    setTtsError(null);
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
