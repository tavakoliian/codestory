import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FilePlus2,
  FolderInput,
  Github,
  Search,
} from 'lucide-react';
import type { CodeFile, DetectedFunction, FileTreeNode, Language } from '../types';
import type { Translations } from '../i18n/translations';
import { buildFileTree, getFileBadge } from '../utils/languages';

interface FileExplorerProps {
  t: Translations;
  language: Language;
  files: CodeFile[];
  directories?: string[];
  activeFilePath: string | null;
  highlightedFilePath?: string | null;
  functionsByFile: Map<string, DetectedFunction[]>;
  onSelectFile: (filePath: string) => void;
  onOpenImportTab: (tab: 'github' | 'local') => void;
}

export function FileExplorer({
  t,
  language,
  files,
  directories = [],
  activeFilePath,
  highlightedFilePath,
  functionsByFile,
  onSelectFile,
  onOpenImportTab,
}: FileExplorerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());

  const workspaceKey = useMemo(
    () => `${files.map((f) => f.path).join('\0')}\x01${directories.join('\0')}`,
    [files, directories]
  );

  // Collapse all directories whenever a new folder or GitHub repository is loaded
  useEffect(() => {
    setExpandedFolders(new Set());
  }, [workspaceKey]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) => f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q)
    );
  }, [files, searchQuery]);

  const filteredDirectories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return directories;
    return directories.filter((d) => d.toLowerCase().includes(q));
  }, [directories, searchQuery]);

  const tree = useMemo(
    () => buildFileTree(filteredFiles, filteredDirectories),
    [filteredFiles, filteredDirectories]
  );

  const toggleFolder = (folderPath: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });
  };

  const renderNode = (node: FileTreeNode, depth: number) => {
    const paddingLeft = 10 + depth * 14;

    if (node.type === 'folder') {
      const isExpanded = searchQuery.trim().length > 0 || expandedFolders.has(node.path);
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => toggleFolder(node.path)}
            aria-expanded={isExpanded}
            style={{ paddingLeft }}
            className="w-full flex items-center gap-1.5 py-1.5 pr-2 text-xs text-[#C4CEDB] hover:bg-[#1B2432] transition-colors text-left code-font cursor-pointer"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-[#6E7D91] shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[#6E7D91] shrink-0" />
            )}
            {isExpanded ? (
              <FolderOpen className="w-3.5 h-3.5 text-sky-400/80 shrink-0" />
            ) : (
              <Folder className="w-3.5 h-3.5 text-sky-400/60 shrink-0" />
            )}
            <span className="truncate">{node.name}</span>
          </button>
          {isExpanded && node.children?.map((child) => renderNode(child, depth + 1))}
        </div>
      );
    }

    const badge = getFileBadge(node.file?.language || 'plaintext');
    const isActive = node.path === activeFilePath;
    const isWalking = node.path === highlightedFilePath && !isActive;
    const fnCount = functionsByFile.get(node.path)?.length ?? 0;

    return (
      <button
        key={node.path}
        type="button"
        onClick={() => onSelectFile(node.path)}
        style={{ paddingLeft: paddingLeft + 18 }}
        className={`w-full flex items-center justify-between gap-2 py-1.5 pr-2.5 text-xs transition-colors text-left code-font cursor-pointer ${
          isActive
            ? 'bg-emerald-500/12 text-[#E6EDF3]'
            : isWalking
            ? 'bg-sky-500/10 text-sky-200'
            : 'text-[#9AA7B8] hover:bg-[#1B2432] hover:text-[#E6EDF3]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className={`text-[10px] font-semibold w-5 shrink-0 ${badge.colorClass}`}>
            {badge.short}
          </span>
          <span className="truncate">{node.name}</span>
        </span>
        {fnCount > 0 && (
          <span className="text-[10px] text-[#6E7D91] tabular-nums shrink-0">{fnCount}</span>
        )}
      </button>
    );
  };

  return (
    <aside
      dir={language === 'fa' ? 'rtl' : 'ltr'}
      aria-label={t.explorer}
      className="h-full flex flex-col bg-[#141B24] border-r border-[#232C3A] select-none"
    >
      {/* Explorer Header */}
      <div className="px-3 py-2.5 border-b border-[#232C3A] flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#C4CEDB] truncate">{t.explorer}</span>
        <span className="text-[11px] text-[#6E7D91] tabular-nums shrink-0">{files.length}</span>
      </div>

      {/* Quick Import Actions */}
      <div className="grid grid-cols-2 gap-1.5 p-2 border-b border-[#232C3A]">
        <button
          type="button"
          onClick={() => onOpenImportTab('github')}
          className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-[11px] font-medium text-[#C4CEDB] bg-[#0D1117] hover:text-[#E6EDF3] hover:bg-[#1B2432] border border-[#232C3A] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Github className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>{t.githubImport}</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenImportTab('local')}
          className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-[11px] font-medium text-[#C4CEDB] bg-[#0D1117] hover:text-[#E6EDF3] hover:bg-[#1B2432] border border-[#232C3A] transition-colors whitespace-nowrap cursor-pointer"
        >
          <FolderInput className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>{t.uploadFolder}</span>
        </button>
      </div>

      {/* Search Filter */}
      <div className="p-2 border-b border-[#232C3A]">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-[#6E7D91] absolute start-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.searchFiles}
            aria-label={t.searchFiles}
            className="w-full ps-8 pe-2.5 py-1.5 text-xs bg-[#0D1117] border border-[#232C3A] rounded-md text-[#E6EDF3] placeholder:text-[#6E7D91] focus:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500"
          />
        </div>
      </div>

      {/* Tree View */}
      <div className="flex-1 overflow-y-auto py-1.5" dir="ltr">
        {tree.length > 0 ? (
          tree.map((node) => renderNode(node, 0))
        ) : (
          <div className="px-4 py-10 text-center text-xs text-[#6E7D91] space-y-2" dir="auto">
            <FilePlus2 className="w-5 h-5 mx-auto opacity-60" />
            <p className="leading-5">
              {files.length === 0 && directories.length === 0 ? t.noProjectOpen : t.noFilesFound}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
