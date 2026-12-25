import type { CodeFile, FileTreeNode, UserPreferences } from '../types';

const PREFS_KEY = 'codestory_studio_prefs_v1';

export const DEFAULT_ANALYSIS_MODEL = 'gemini-helium';

export const DEFAULT_PREFS: UserPreferences = {
  language: 'fa',
  voice: 'Kore',
  speechRate: 1.0,
  autoAdvance: true,
  muted: false,
  analysisModel: DEFAULT_ANALYSIS_MODEL,
};

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const rawModel = typeof parsed.analysisModel === 'string' ? parsed.analysisModel.trim() : '';
    const validModel = /^gemini-[a-z0-9.-]+$/i.test(rawModel) ? rawModel : DEFAULT_ANALYSIS_MODEL;
    return {
      language: parsed.language === 'en' ? 'en' : 'fa',
      voice:
        parsed.voice && ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(parsed.voice)
          ? parsed.voice
          : 'Kore',
      speechRate:
        typeof parsed.speechRate === 'number' && parsed.speechRate >= 0.75 && parsed.speechRate <= 1.5
          ? parsed.speechRate
          : 1.0,
      autoAdvance: typeof parsed.autoAdvance === 'boolean' ? parsed.autoAdvance : true,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
      analysisModel: validModel,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function detectLanguage(filePath: string): string {
  const baseName = (filePath.split('/').pop() || '').toLowerCase();
  if (baseName === 'dockerfile' || baseName.startsWith('dockerfile.')) return 'dockerfile';
  if (baseName === 'makefile' || baseName === 'justfile') return 'makefile';
  if (baseName === 'gemfile' || baseName === 'rakefile') return 'ruby';
  if (baseName === 'procfile' || baseName.startsWith('.env')) return 'plaintext';
  const ext = baseName.includes('.') ? baseName.split('.').pop() || '' : '';
  switch (ext) {
    case 'ts':
    case 'mts':
    case 'cts':
      return 'typescript';
    case 'tsx':
      return 'tsx';
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'jsx':
      return 'jsx';
    case 'py':
      return 'python';
    case 'go':
      return 'go';
    case 'rs':
      return 'rust';
    case 'java':
      return 'java';
    case 'kt':
    case 'kts':
      return 'kotlin';
    case 'scala':
      return 'scala';
    case 'cs':
      return 'csharp';
    case 'c':
    case 'h':
      return 'c';
    case 'cpp':
    case 'cc':
    case 'cxx':
    case 'hpp':
      return 'cpp';
    case 'php':
      return 'php';
    case 'rb':
      return 'ruby';
    case 'swift':
      return 'swift';
    case 'dart':
      return 'dart';
    case 'lua':
      return 'lua';
    case 'zig':
      return 'rust';
    case 'sql':
    case 'prisma':
      return 'sql';
    case 'graphql':
    case 'gql':
      return 'graphql';
    case 'html':
    case 'htm':
    case 'vue':
    case 'svelte':
    case 'astro':
    case 'xml':
    case 'svg':
      return 'html';
    case 'css':
    case 'scss':
    case 'sass':
    case 'less':
      return 'css';
    case 'json':
    case 'jsonc':
      return 'json';
    case 'yaml':
    case 'yml':
      return 'yaml';
    case 'toml':
    case 'ini':
    case 'cfg':
    case 'conf':
    case 'tf':
    case 'hcl':
    case 'proto':
      return 'toml';
    case 'sh':
    case 'bash':
    case 'zsh':
    case 'fish':
    case 'ps1':
    case 'bat':
      return 'shell';
    case 'md':
    case 'mdx':
      return 'markdown';
    default:
      return 'plaintext';
  }
}

export function getFileBadge(language: string): { short: string; colorClass: string } {
  switch (language) {
    case 'typescript':
      return { short: 'TS', colorClass: 'text-sky-400' };
    case 'tsx':
      return { short: 'TX', colorClass: 'text-cyan-400' };
    case 'javascript':
      return { short: 'JS', colorClass: 'text-amber-400' };
    case 'jsx':
      return { short: 'JX', colorClass: 'text-amber-300' };
    case 'python':
      return { short: 'PY', colorClass: 'text-emerald-400' };
    case 'go':
      return { short: 'GO', colorClass: 'text-cyan-300' };
    case 'rust':
      return { short: 'RS', colorClass: 'text-orange-400' };
    case 'java':
    case 'kotlin':
    case 'scala':
      return { short: 'JV', colorClass: 'text-rose-400' };
    case 'csharp':
      return { short: 'C#', colorClass: 'text-indigo-400' };
    case 'c':
    case 'cpp':
      return { short: 'C+', colorClass: 'text-blue-400' };
    case 'dart':
      return { short: 'DT', colorClass: 'text-sky-300' };
    case 'lua':
      return { short: 'LU', colorClass: 'text-indigo-300' };
    case 'graphql':
      return { short: 'GQ', colorClass: 'text-pink-400' };
    case 'shell':
      return { short: 'SH', colorClass: 'text-emerald-300' };
    case 'dockerfile':
      return { short: 'DK', colorClass: 'text-sky-400' };
    case 'makefile':
      return { short: 'MK', colorClass: 'text-amber-300' };
    case 'json':
      return { short: '{}', colorClass: 'text-yellow-300' };
    case 'html':
      return { short: '<>', colorClass: 'text-orange-300' };
    case 'css':
      return { short: 'CS', colorClass: 'text-sky-300' };
    case 'sql':
      return { short: 'SQ', colorClass: 'text-teal-300' };
    case 'yaml':
    case 'toml':
      return { short: 'CF', colorClass: 'text-violet-300' };
    case 'markdown':
      return { short: 'MD', colorClass: 'text-slate-300' };
    default:
      return { short: 'TX', colorClass: 'text-slate-400' };
  }
}

export function buildFileTree(files: CodeFile[], directories: string[] = []): FileTreeNode[] {
  const root: FileTreeNode = { name: '', path: '', type: 'folder', children: [] };
  const folderChildrenMaps = new WeakMap<FileTreeNode, Map<string, FileTreeNode>>();

  const getChildMap = (node: FileTreeNode): Map<string, FileTreeNode> => {
    let map = folderChildrenMaps.get(node);
    if (!map) {
      map = new Map<string, FileTreeNode>();
      folderChildrenMaps.set(node, map);
    }
    return map;
  };

  const ensureFolder = (parent: FileTreeNode, part: string, builtPath: string): FileTreeNode => {
    const childMap = getChildMap(parent);
    let folder = childMap.get(part);
    if (!folder) {
      folder = {
        name: part,
        path: builtPath,
        type: 'folder',
        children: [],
      };
      childMap.set(part, folder);
      if (!parent.children) parent.children = [];
      parent.children.push(folder);
    }
    return folder;
  };

  const ensureFolderPath = (dirPath: string) => {
    const parts = dirPath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    let current = root;
    let builtPath = '';
    for (const part of parts) {
      builtPath = builtPath ? `${builtPath}/${part}` : part;
      current = ensureFolder(current, part, builtPath);
    }
  };

  for (const dir of directories) {
    ensureFolderPath(dir);
  }

  for (const file of files) {
    const parts = file.path.replace(/^\/+/, '').split('/').filter(Boolean);
    let current = root;
    let builtPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      builtPath = builtPath ? `${builtPath}/${part}` : part;
      const isLast = i === parts.length - 1;

      if (isLast) {
        if (!current.children) current.children = [];
        current.children.push({
          name: part,
          path: file.path,
          type: 'file',
          file,
        });
      } else {
        current = ensureFolder(current, part, builtPath);
      }
    }
  }

  const sortNodes = (nodes: FileTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.children && node.children.length > 0) {
        sortNodes(node.children);
      }
    }
  };

  if (root.children) sortNodes(root.children);
  return root.children || [];
}

export function isReadableTextExtension(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  const baseName = lower.split('/').pop() || lower;
  if (
    baseName === 'dockerfile' ||
    baseName.startsWith('dockerfile.') ||
    baseName === 'makefile' ||
    baseName === 'justfile' ||
    baseName === 'gemfile' ||
    baseName === 'rakefile' ||
    baseName === 'procfile' ||
    baseName.startsWith('.env') ||
    baseName === 'readme' ||
    baseName === 'license'
  ) {
    return true;
  }
  const ext = baseName.includes('.') ? baseName.split('.').pop() || '' : '';
  const allowed = new Set([
    'ts',
    'tsx',
    'mts',
    'cts',
    'js',
    'jsx',
    'mjs',
    'cjs',
    'py',
    'go',
    'rs',
    'java',
    'kt',
    'kts',
    'scala',
    'cs',
    'c',
    'h',
    'cpp',
    'cc',
    'cxx',
    'hpp',
    'php',
    'rb',
    'swift',
    'dart',
    'lua',
    'zig',
    'sql',
    'prisma',
    'graphql',
    'gql',
    'html',
    'htm',
    'vue',
    'svelte',
    'astro',
    'xml',
    'svg',
    'css',
    'scss',
    'sass',
    'less',
    'json',
    'jsonc',
    'yaml',
    'yml',
    'toml',
    'ini',
    'cfg',
    'conf',
    'tf',
    'hcl',
    'proto',
    'sh',
    'bash',
    'zsh',
    'fish',
    'ps1',
    'bat',
    'md',
    'mdx',
    'txt',
  ]);
  return allowed.has(ext);
}
