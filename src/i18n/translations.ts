import type { Language, StepEventType } from '../types';

export interface Translations {
  appName: string;
  openProject: string;
  explorer: string;
  searchFiles: string;
  uploadFolder: string;
  uploadFiles: string;
  githubImport: string;
  noProjectOpen: string;
  noFilesFound: string;
  emptyWorkspaceTitle: string;
  emptyWorkspaceHint: string;
  emptyEditorTitle: string;
  emptyEditorHint: string;
  playFunctionTooltip: (name: string) => string;
  editMode: string;
  viewMode: string;
  functionsCount: (n: number) => string;
  teacherTitle: string;
  teacherEmptyTitle: string;
  teacherEmptyBody: string;
  storyOverview: string;
  sampleInputLabel: string;
  whatItDoes: string;
  whyItIsHere: string;
  whatItIsFor: string;
  analyzingTitle: string;
  analyzingSubtitle: (fnName: string, count: number) => string;
  readyStep: (current: number, total: number) => string;
  finishedBanner: string;
  finalResult: string;
  timelineTitle: string;
  bottomStackTab: string;
  bottomGraphTab: string;
  callStackTitle: string;
  variablesTitle: string;
  noTraceYet: string;
  noVariablesYet: string;
  noGraphYet: string;
  changedLabel: string;
  returnValueLabel: string;
  play: string;
  pause: string;
  prevStep: string;
  nextStep: string;
  replayLine: string;
  autoAdvance: string;
  mute: string;
  unmute: string;
  speed: string;
  voiceLabel: string;
  ttsLoading: string;
  ttsGeneratingPopup: string;
  ttsSpeaking: string;
  ttsError: string;
  retryAudio: string;
  importModalTitle: string;
  importGithubTab: string;
  importLocalTab: string;
  githubUrlPlaceholder: string;
  githubUrlHint: string;
  importBtn: string;
  importingBtn: string;
  localDropTitle: string;
  localDropHint: string;
  chooseFolderBtn: string;
  chooseFilesBtn: string;
  close: string;
  sampleInputModalTitle: (fnName: string) => string;
  sampleInputModalDesc: string;
  sampleInputPlaceholder: string;
  collectedFunctionsLabel: (count: number) => string;
  startAnalysisBtn: string;
  cancel: string;
  editSampleInput: string;
  collapsePanel: string;
  eventLabels: Record<StepEventType, string>;
  voiceDescriptions: Record<string, string>;
  retry: string;
  settingsBtn: string;
  settingsTitle: string;
  settingsKeyLabel: string;
  settingsKeyConfigured: string;
  settingsKeyMissing: string;
  settingsKeyNote: string;
  testConnectionBtn: string;
  testingConnection: string;
  connectionSuccess: (latencyMs: number, count: number) => string;
  modelsListLabel: string;
  modelsListHint: string;
  modelsNotLoaded: string;
  activeModelLabel: string;
  recommendedBadge: string;
  saveSettings: string;
  analysisStages: {
    preparing: string;
    calling_model: string;
    generating: string;
    finalizing: string;
  };
  stepsGeneratedLabel: (n: number) => string;
  functionsQueueLabel: (done: number, total: number) => string;
  processingLabel: string;
  queuedLabel: string;
  doneLabel: string;
  elapsedLabel: string;
  askCodeTab: string;
  qaEmptyTitle: string;
  qaEmptyBody: string;
  qaNoProjectTitle: string;
  qaNoProjectBody: string;
  qaPlaceholder: string;
  qaSend: string;
  qaThinking: string;
  qaClearChat: string;
  qaSourcesTitle: string;
  qaNotFoundBadge: string;
  qaCheckedFiles: (shown: number, total: number) => string;
  qaJumpToLine: (line: number) => string;
  qaPlayFunctionTooltip: (name: string) => string;
  qaFollowUpsTitle: string;
  qaPromptHints: string[];
  qaErrorFallback: string;
  qaVoiceStart: string;
  qaVoiceStop: string;
  qaVoiceCancel: string;
  qaVoiceRecording: string;
  qaVoiceTranscribing: string;
  qaVoiceUnsupported: string;
  qaVoicePermissionDenied: string;
  qaVoiceEmpty: string;
  qaVoiceError: string;
  qaStages: {
    ranking: string;
    fetching: string;
    expanding_imports: string;
    analyzing: string;
  };
}

export const TRANSLATIONS: Record<Language, Translations> = {
  fa: {
    appName: 'CodeStory Studio',
    openProject: 'ورود پروژه',
    explorer: 'فایل‌ها و پوشه‌ها',
    searchFiles: 'جست‌وجوی فایل...',
    uploadFolder: 'پوشه',
    uploadFiles: 'فایل',
    githubImport: 'گیت‌هاب',
    noProjectOpen: 'هنوز پروژه‌ای باز نشده است.',
    noFilesFound: 'فایلی با این نام پیدا نشد.',
    emptyWorkspaceTitle: 'محیط کاری خالی است',
    emptyWorkspaceHint:
      'برای شروع، لینک یک مخزن عمومی گیت‌هاب را وارد کنید یا یک پوشه/فایل کد از کامپیوتر خود آپلود کنید.',
    emptyEditorTitle: 'یک فایل را از پنل چپ باز کنید',
    emptyEditorHint: 'روی هر تابع یا متد که موس ببرید، دکمه Play سبز ظاهر می‌شود.',
    playFunctionTooltip: (name) => `اجرای توضیح صوتی تابع ${name}`,
    editMode: 'ویرایش',
    viewMode: 'نمایش تعاملی',
    functionsCount: (n) => `${n} تابع`,
    teacherTitle: 'دستیار صوتی',
    teacherEmptyTitle: 'آماده توضیح خط‌به‌خط کد هستم',
    teacherEmptyBody:
      'روی یکی از توابع در ویرایشگر موس ببرید و روی دکمه Play سبز کلیک کنید. تمام توابع مرتبط را جمع‌آوری می‌کنم و مثل یک معلم صبور، خط‌به‌خط با صدا و انیمیشن برایتان توضیح می‌دهم.',
    storyOverview: 'داستان کلی این کد',
    sampleInputLabel: 'ورودی نمونه',
    whatItDoes: 'این خط دقیقاً چیکار می‌کنه؟',
    whyItIsHere: 'چرا این خط اینجاست؟',
    whatItIsFor: 'برای چی استفاده می‌شه؟',
    analyzingTitle: 'در حال تحلیل و ساخت داستان آموزشی...',
    analyzingSubtitle: (fnName, count) => `تابع ${fnName} و ${count} تابع مرتبط در حال بررسی خط‌به‌خط هستند.`,
    readyStep: (current, total) => `گام ${current} از ${total}`,
    finishedBanner: 'توضیح کامل این زنجیره به پایان رسید.',
    finalResult: 'خروجی نهایی',
    timelineTitle: 'مسیر گام‌به‌گام اجرا',
    bottomStackTab: 'Stack Trace و متغیرها',
    bottomGraphTab: 'نمودار انیمیشنی فراخوانی',
    callStackTitle: 'پشته فراخوانی (Call Stack)',
    variablesTitle: 'متغیرها و مقادیر زنده',
    noTraceYet: 'با زدن دکمه Play سبز روی هر تابع، پشته فراخوانی و متغیرها اینجا زنده نمایش داده می‌شوند.',
    noVariablesYet: 'در این گام هنوز متغیری ثبت نشده است.',
    noGraphYet: 'پس از تحلیل یک تابع، نقشه انیمیشنی فراخوانی توابع اینجا ترسیم می‌شود.',
    changedLabel: 'تغییر یافت',
    returnValueLabel: 'مقدار برگشتی',
    play: 'پخش',
    pause: 'مکث',
    prevStep: 'گام قبلی',
    nextStep: 'گام بعدی',
    replayLine: 'تکرار صدا',
    autoAdvance: 'ادامه خودکار',
    mute: 'قطع صدا',
    unmute: 'وصل صدا',
    speed: 'سرعت',
    voiceLabel: 'گوینده',
    ttsLoading: 'در حال ساخت توضیح صوتی...',
    ttsGeneratingPopup: 'در حال ساخت توضیح صوتی...',
    ttsSpeaking: 'در حال توضیح...',
    ttsError: 'پخش صوتی این خط ناموفق بود.',
    retryAudio: 'تلاش مجدد صدا',
    importModalTitle: 'ورود پروژه یا مخزن کد',
    importGithubTab: 'لینک گیت‌هاب',
    importLocalTab: 'آپلود محلی',
    githubUrlPlaceholder: 'https://github.com/owner/repository',
    githubUrlHint: 'لینک یک مخزن عمومی گیت‌هاب (یا یک پوشه داخل آن) را وارد کنید. تمام پوشه‌ها، زیرپوشه‌ها و فایل‌های کد متنی به‌صورت کامل و بازگشتی دریافت می‌شوند.',
    importBtn: 'دریافت مخزن',
    importingBtn: 'در حال دریافت...',
    localDropTitle: 'پوشه یا فایل‌های کد را اینجا رها کنید',
    localDropHint: 'پشتیبانی از TS, JS, Python, Go, Rust, Java, C/C++, HTML, CSS, JSON',
    chooseFolderBtn: 'انتخاب پوشه',
    chooseFilesBtn: 'انتخاب فایل‌ها',
    close: 'بستن',
    sampleInputModalTitle: (fnName) => `شروع توضیح تابع ${fnName}`,
    sampleInputModalDesc:
      'اگر می‌خواهید اجرای کد را با ورودی دلخواه خودتان ببینید آن را بنویسید، یا با مقدار پیش‌فرض شروع کنید.',
    sampleInputPlaceholder: 'مثلاً: cart = [{ name: "کتاب", price: 120000 }], coupon = "SAVE10"',
    collectedFunctionsLabel: (count) => `توابع شناسایی‌شده در این زنجیره (${count})`,
    startAnalysisBtn: 'شروع توضیح صوتی',
    cancel: 'انصراف',
    editSampleInput: 'تغییر ورودی',
    collapsePanel: 'بستن پنل',
    eventLabels: {
      enter_function: 'ورود به تابع',
      statement: 'اجرای دستور',
      assign: 'تخصیص متغیر',
      branch: 'بررسی شرط',
      loop: 'تکرار حلقه',
      call: 'فراخوانی تابع',
      return: 'بازگشت مقدار',
    },
    voiceDescriptions: {
      Kore: 'Kore — گرم و آرام',
      Puck: 'Puck — روشن و پویا',
      Charon: 'Charon — عمیق و دقیق',
      Fenrir: 'Fenrir — استوار',
      Zephyr: 'Zephyr — نرم و روان',
    },
    retry: 'تلاش مجدد',
    settingsBtn: 'تنظیمات',
    settingsTitle: 'تنظیمات اتصال و مدل Gemini',
    settingsKeyLabel: 'کلید API سرور (GEMINI_API_KEY)',
    settingsKeyConfigured: 'تنظیم‌شده روی سرور',
    settingsKeyMissing: 'تنظیم‌نشده روی سرور',
    settingsKeyNote:
      'برای حفظ ایمنی برنامه، کلید API فقط سمت سرور (در پنل Settings > Secrets یا فایل .env پروژه با نام GEMINI_API_KEY) نگهداری می‌شود و در مرورگر قابل ویرایش یا نمایش نیست.',
    testConnectionBtn: 'تست اتصال و دریافت مدل‌ها',
    testingConnection: 'در حال بررسی اتصال...',
    connectionSuccess: (latencyMs, count) =>
      `اتصال برقرار شد (${latencyMs}ms) — ${count} مدل در دسترس دریافت شد.`,
    modelsListLabel: 'مدل تحلیل کد',
    modelsListHint: 'پس از تست موفق اتصال، می‌توانید مدل دلخواهتان را از لیست واقعی حساب انتخاب کنید.',
    modelsNotLoaded: 'برای مشاهده لیست مدل‌های فعال، روی «تست اتصال و دریافت مدل‌ها» کلیک کنید.',
    activeModelLabel: 'مدل فعلی',
    recommendedBadge: 'پیشنهادی',
    saveSettings: 'ذخیره تنظیمات',
    analysisStages: {
      preparing: 'آماده‌سازی و بسته‌بندی زنجیره توابع...',
      calling_model: 'ارسال به مدل و تفکر اولیه روی ساختار کد...',
      generating: 'در حال نوشتن سناریو خط‌به‌خط...',
      finalizing: 'در حال ساخت نمودار فراخوانی و نهایی‌سازی...',
    },
    stepsGeneratedLabel: (n) => `${n} گام تولید شده`,
    functionsQueueLabel: (done, total) => `توابع در حال بررسی (${done}/${total})`,
    processingLabel: 'در حال پردازش',
    queuedLabel: 'در صف',
    doneLabel: 'بررسی شد',
    elapsedLabel: 'زمان سپری‌شده',
    askCodeTab: 'پرسش از کد',
    qaEmptyTitle: 'سؤال خود را مستقیماً از سورس‌کد بپرسید',
    qaEmptyBody:
      'پاسخ‌ها فقط بر اساس فایل‌های واقعی پروژه بارگذاری‌شده داده می‌شوند و همراه با لینک مستقیم به فایل، نام تابع و شماره خط هستند.',
    qaNoProjectTitle: 'هنوز پروژه‌ای بارگذاری نشده است',
    qaNoProjectBody:
      'برای پرسش از سورس‌کد، ابتدا یک مخزن گیت‌هاب یا پوشه محلی را باز کنید.',
    qaPlaceholder: 'مثلاً: نقطه شروع ساخت container کجاست و کدام تابع آن را اجرا می‌کند؟',
    qaSend: 'ارسال',
    qaThinking: 'در حال جست‌وجو و بررسی سورس‌کد پروژه...',
    qaClearChat: 'پاک کردن گفتگو',
    qaSourcesTitle: 'ارجاع‌های مستقیم در سورس‌کد',
    qaNotFoundBadge: 'در فایل‌های بررسی‌شده پیدا نشد',
    qaCheckedFiles: (shown, total) => `${shown} فایل از ${total} فایل پروژه بررسی شد`,
    qaJumpToLine: (line) => `خط ${line}`,
    qaPlayFunctionTooltip: (name) => `اجرای توضیح صوتی تابع ${name}`,
    qaFollowUpsTitle: 'سؤال‌های پیشنهادی بعدی',
    qaPromptHints: [
      'نقطه شروع اجرای این پروژه کجاست؟',
      'ساختار پوشه‌ها و مسئولیت فایل‌های اصلی چیست؟',
      'مهم‌ترین تابع‌های پروژه کدام‌اند و چطور به هم وصل می‌شوند؟',
    ],
    qaErrorFallback: 'خطا در دریافت پاسخ از سورس‌کد. لطفاً دوباره تلاش کنید.',
    qaVoiceStart: 'تبدیل صدا به متن',
    qaVoiceStop: 'توقف و تبدیل به متن',
    qaVoiceCancel: 'لغو ضبط',
    qaVoiceRecording: 'در حال ضبط صدا...',
    qaVoiceTranscribing: 'در حال تبدیل صدا به متن...',
    qaVoiceUnsupported: 'مرورگر شما از ضبط صدا پشتیبانی نمی‌کند.',
    qaVoicePermissionDenied: 'دسترسی به میکروفون رد شد. لطفاً اجازه میکروفون را در مرورگر فعال کنید.',
    qaVoiceEmpty: 'صدای واضحی تشخیص داده نشد. لطفاً دوباره صحبت کنید.',
    qaVoiceError: 'تبدیل صدا به متن ناموفق بود. لطفاً دوباره تلاش کنید.',
    qaStages: {
      ranking: 'در حال یافتن فایل‌های مرتبط در پروژه...',
      fetching: 'در حال دریافت فایل‌های انتخاب‌شده...',
      expanding_imports: 'در حال دنبال‌کردن importهای مرتبط...',
      analyzing: 'در حال بررسی و تحلیل فایل‌ها...',
    },
  },
  en: {
    appName: 'CodeStory Studio',
    openProject: 'Open Project',
    explorer: 'Explorer',
    searchFiles: 'Search files...',
    uploadFolder: 'Folder',
    uploadFiles: 'Files',
    githubImport: 'GitHub',
    noProjectOpen: 'No project opened yet.',
    noFilesFound: 'No matching files found.',
    emptyWorkspaceTitle: 'Workspace is empty',
    emptyWorkspaceHint:
      'Import a public GitHub repository URL or upload a local folder/files to start exploring your code.',
    emptyEditorTitle: 'Open a file from the explorer',
    emptyEditorHint: 'Hover over any function or method to reveal the green Play button.',
    playFunctionTooltip: (name) => `Explain function ${name} with voice`,
    editMode: 'Edit',
    viewMode: 'Interactive View',
    functionsCount: (n) => `${n} fn`,
    teacherTitle: 'Voice Assistant',
    teacherEmptyTitle: 'Ready to explain your code line by line',
    teacherEmptyBody:
      'Hover over any function in the editor and click the green Play button. I will gather every connected helper function and explain each line patiently with voice and animation.',
    storyOverview: 'Big Picture Story',
    sampleInputLabel: 'Sample Input',
    whatItDoes: 'What does this line do?',
    whyItIsHere: 'Why is it here?',
    whatItIsFor: 'What is it for?',
    analyzingTitle: 'Analyzing code and building your lesson...',
    analyzingSubtitle: (fnName, count) => `Tracing ${fnName} and ${count} connected functions line by line.`,
    readyStep: (current, total) => `Step ${current} of ${total}`,
    finishedBanner: 'Completed the full walkthrough for this call chain.',
    finalResult: 'Final Return',
    timelineTitle: 'Execution Timeline',
    bottomStackTab: 'Stack Trace & Variables',
    bottomGraphTab: 'Animated Call Graph',
    callStackTitle: 'Call Stack',
    variablesTitle: 'Live Variables',
    noTraceYet: 'Click the green Play button on any function to watch frames and variables update live.',
    noVariablesYet: 'No active variables recorded at this step yet.',
    noGraphYet: 'Analyze a function to draw its animated call flow diagram here.',
    changedLabel: 'Updated',
    returnValueLabel: 'Returns',
    play: 'Play',
    pause: 'Pause',
    prevStep: 'Previous',
    nextStep: 'Next',
    replayLine: 'Replay voice',
    autoAdvance: 'Auto-advance',
    mute: 'Mute',
    unmute: 'Unmute',
    speed: 'Speed',
    voiceLabel: 'Voice',
    ttsLoading: 'Generating voice explanation...',
    ttsGeneratingPopup: 'Generating voice explanation...',
    ttsSpeaking: 'Speaking...',
    ttsError: 'Voice playback failed for this step.',
    retryAudio: 'Retry audio',
    importModalTitle: 'Open Project or Repository',
    importGithubTab: 'GitHub URL',
    importLocalTab: 'Local Upload',
    githubUrlPlaceholder: 'https://github.com/owner/repository',
    githubUrlHint: 'Enter a public GitHub repository URL (or subfolder link). All nested directories and readable source files are imported recursively.',
    importBtn: 'Import Repository',
    importingBtn: 'Importing...',
    localDropTitle: 'Drop a folder or code files here',
    localDropHint: 'Supports TS, JS, Python, Go, Rust, Java, C/C++, HTML, CSS, JSON',
    chooseFolderBtn: 'Select Folder',
    chooseFilesBtn: 'Select Files',
    close: 'Close',
    sampleInputModalTitle: (fnName) => `Start walkthrough for ${fnName}`,
    sampleInputModalDesc:
      'Optionally customize the example input values to see how variables evolve, or start with a friendly default.',
    sampleInputPlaceholder: 'e.g. cart = [{ name: "Book", price: 24 }], coupon = "SAVE10"',
    collectedFunctionsLabel: (count) => `Connected functions bundled (${count})`,
    startAnalysisBtn: 'Start Voice Walkthrough',
    cancel: 'Cancel',
    editSampleInput: 'Change input',
    collapsePanel: 'Collapse panel',
    eventLabels: {
      enter_function: 'Enter Function',
      statement: 'Statement',
      assign: 'Assign Variable',
      branch: 'Condition',
      loop: 'Loop',
      call: 'Function Call',
      return: 'Return',
    },
    voiceDescriptions: {
      Kore: 'Kore — Warm & Calm',
      Puck: 'Puck — Bright & Clear',
      Charon: 'Charon — Deep & Steady',
      Fenrir: 'Fenrir — Grounded',
      Zephyr: 'Zephyr — Soft & Smooth',
    },
    retry: 'Retry',
    settingsBtn: 'Settings',
    settingsTitle: 'Gemini Connection & Model Settings',
    settingsKeyLabel: 'Server API Key (GEMINI_API_KEY)',
    settingsKeyConfigured: 'Configured on server',
    settingsKeyMissing: 'Not configured on server',
    settingsKeyNote:
      'The API key is managed strictly on the server (via Settings > Secrets or GEMINI_API_KEY in your local .env file) and is not shown or edited in the browser.',
    testConnectionBtn: 'Test Connection & Load Models',
    testingConnection: 'Testing connection...',
    connectionSuccess: (latencyMs, count) =>
      `Connected (${latencyMs}ms) — ${count} available models loaded.`,
    modelsListLabel: 'Code Analysis Model',
    modelsListHint: 'After a successful connection test, pick any available model from the live list.',
    modelsNotLoaded: 'Click "Test Connection & Load Models" to fetch live models from your account.',
    activeModelLabel: 'Active model',
    recommendedBadge: 'Recommended',
    saveSettings: 'Save Settings',
    analysisStages: {
      preparing: 'Preparing and bundling call-chain functions...',
      calling_model: 'Sending code bundle and reasoning through structure...',
      generating: 'Generating line-by-line walkthrough steps...',
      finalizing: 'Building call graph and finalizing lesson...',
    },
    stepsGeneratedLabel: (n) => `${n} steps generated`,
    functionsQueueLabel: (done, total) => `Functions being analyzed (${done}/${total})`,
    processingLabel: 'Processing',
    queuedLabel: 'Queued',
    doneLabel: 'Done',
    elapsedLabel: 'Elapsed',
    askCodeTab: 'Ask Code',
    qaEmptyTitle: 'Ask questions grounded in your source code',
    qaEmptyBody:
      'Answers rely strictly on the loaded repository files and include clickable links to exact files, functions, and line numbers.',
    qaNoProjectTitle: 'No project loaded yet',
    qaNoProjectBody:
      'Import a GitHub repository or local folder first to ask questions grounded in its source code.',
    qaPlaceholder: 'e.g. Where does container creation start and which function drives it?',
    qaSend: 'Send',
    qaThinking: 'Searching and analyzing project source files...',
    qaClearChat: 'Clear chat',
    qaSourcesTitle: 'Direct Source References',
    qaNotFoundBadge: 'Not found in inspected source files',
    qaCheckedFiles: (shown, total) => `Checked ${shown} of ${total} project files`,
    qaJumpToLine: (line) => `Line ${line}`,
    qaPlayFunctionTooltip: (name) => `Start voice walkthrough for ${name}`,
    qaFollowUpsTitle: 'Suggested follow-ups',
    qaPromptHints: [
      'Where is the main entry point of this project?',
      'What is the folder structure and role of the core files?',
      'Which key functions handle the main workflow?',
    ],
    qaErrorFallback: 'Failed to answer from the source code. Please try again.',
    qaVoiceStart: 'Voice to text',
    qaVoiceStop: 'Stop and transcribe',
    qaVoiceCancel: 'Cancel recording',
    qaVoiceRecording: 'Recording audio...',
    qaVoiceTranscribing: 'Transcribing audio...',
    qaVoiceUnsupported: 'Audio recording is not supported in this browser.',
    qaVoicePermissionDenied: 'Microphone permission was denied. Please allow microphone access in your browser.',
    qaVoiceEmpty: 'No clear speech was detected. Please try again.',
    qaVoiceError: 'Failed to transcribe audio. Please try again.',
    qaStages: {
      ranking: 'Finding relevant files in the project...',
      fetching: 'Fetching selected files on demand...',
      expanding_imports: 'Following related local imports...',
      analyzing: 'Inspecting and analyzing source files...',
    },
  },
};
