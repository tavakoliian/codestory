export type Language = 'fa' | 'en';

export type VoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type PlaybackStatus = 'idle' | 'analyzing' | 'playing' | 'paused' | 'finished' | 'error';

export type BottomTab = 'stack' | 'graph';

export type StepEventType =
  | 'enter_function'
  | 'statement'
  | 'assign'
  | 'branch'
  | 'loop'
  | 'call'
  | 'return';

export interface CodeFile {
  id: string;
  path: string;
  name: string;
  language: string;
  content: string;
  isLoaded?: boolean;
  size?: number;
}

export interface GitHubRepoMeta {
  owner: string;
  repo: string;
  branch: string;
  subPath: string;
  mode: 'full' | 'lazy';
  truncated: boolean;
}

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'folder' | 'file';
  file?: CodeFile;
  children?: FileTreeNode[];
}

export interface DetectedFunction {
  id: string;
  name: string;
  filePath: string;
  language: string;
  startLine: number; // 1-based
  endLine: number; // 1-based
  params: string;
  signature: string;
  code: string;
  calledIdentifiers: string[];
}

export interface CollectedFunction {
  name: string;
  filePath: string;
  startLine: number;
  endLine: number;
  depth: number;
  code: string;
}

export interface StackFrame {
  functionName: string;
  filePath: string;
  line: number;
  argsSummary: string;
}

export interface VariableState {
  name: string;
  type: string;
  value: string;
  previousValue?: string;
  changed: boolean;
  note?: string;
}

export interface CallGraphNode {
  id: string;
  functionName: string;
  filePath: string;
  line: number;
  depth: number;
  roleSummary: string;
}

export interface CallGraphEdge {
  from: string;
  to: string;
  label: string;
}

export interface WalkthroughStep {
  stepNumber: number;
  functionName: string;
  filePath: string;
  line: number;
  eventType: StepEventType;
  actionTitle: string;
  whatItDoes: string;
  whyItIsHere: string;
  whatItIsFor: string;
  spokenScript: string;
  callTarget?: string;
  returnValue?: string;
  callStack: StackFrame[];
  variables: VariableState[];
}

export interface WalkthroughResult {
  title: string;
  storyOverview: string;
  sampleInputSummary: string;
  finalReturnValue?: string;
  graphNodes: CallGraphNode[];
  graphEdges: CallGraphEdge[];
  steps: WalkthroughStep[];
}

export type AnalysisStage = 'preparing' | 'calling_model' | 'generating' | 'finalizing';

export interface AnalysisProgressState {
  percent: number;
  stage: AnalysisStage;
  model: string;
  elapsedSeconds: number;
  stepsGenerated: number;
  charsReceived: number;
  activeFunction: string | null;
  completedFunctions: string[];
  functions: Array<{ name: string; filePath: string; depth: number }>;
}

export interface ModelOption {
  id: string;
  displayName: string;
  recommended?: boolean;
}

export type RightPanelMode = 'voice' | 'qa';

export interface CodeReference {
  filePath: string;
  functionName?: string;
  line: number;
  endLine?: number;
  reason: string;
}

export interface CodeQAMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  references?: CodeReference[];
  followUps?: string[];
  notFoundInSource?: boolean;
  analyzedFilesCount?: number;
  analyzedFiles?: string[];
  model?: string;
  createdAt: number;
}

export interface QAProgressState {
  stage: 'ranking' | 'fetching' | 'expanding_imports' | 'analyzing';
  files: string[];
}

export interface AppAlert {
  id: string;
  severity: 'error' | 'warning';
  source: 'tts' | 'explain' | 'qa' | 'settings' | 'github';
  message: string;
  code?: string;
  retryAfter?: string;
  model?: string;
  isQuotaExceeded?: boolean;
}

export interface UserPreferences {
  language: Language;
  voice: VoiceName;
  speechRate: number;
  autoAdvance: boolean;
  muted: boolean;
  analysisModel: string;
}
