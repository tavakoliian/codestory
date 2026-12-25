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
  workspaceVersion?: number;
  isLazyRepo?: boolean;
  activeFilePath: string | null;
  highlightedFilePath?: string | null;
  functionsByFile: Map<string, DetectedFunction[]>;
  onSelectFile: (filePath: string) => void;
  onOpenImportTab: (tab: 'github' | 'local') => void;
}

const MAX_SEARCH_RESULTS = 200;
const FOLDER_PAGE_SIZE = 350;

export function FileExplorer({
  t,
  language,
  files,
  directories = [],
  workspaceVersion = 0,
  isLazyRepo = false,
  activeFilePath,
  highlightedFilePath,
  functionsByFile,
  onSelectFile,
  onOpenImportTab,
}: FileExplorerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [folderLimits, setFolderLimits] = useState<Map<string, number>>(() => new Map());

  // Collapse all directories in O(1) whenever a new folder or GitHub repository is loaded
  useEffect(() => {
    setExpandedFolders(new Set());
    setFolderLimits(new Map());
    setSearchQuery('');
  }, [workspaceVersion]);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const searchResultInfo = useMemo(() => {
    if (!trimmedQuery) {
      return { files, directories, totalMatches: files.length, capped: false };
    }
    const tokens = trimmedQuery.split(/\s+/).filter(Boolean);
    const exactNameMatches: CodeFile[] = [];
    const nameMatches: CodeFile[] = [];
    const pathMatches: CodeFile[] = [];
    let totalMatches = 0;

    for (const f of files) {
      const lowerPath = f.path.toLowerCase();
      let allHit = true;
      for (let i = 0; i < tokens.length; i++) {
        if (!lowerPath.includes(tokens[i])) {
          allHit = false;
          break;
        }
      }
      if (!allHit) continue;
      totalMatches++;

      const lowerName = f.name.toLowerCase();
      if (lowerName === trimmedQuery || (tokens.length === 1 && lowerName.startsWith(tokens[0]))) {
        if (exactNameMatches.length < MAX_SEARCH_RESULTS) exactNameMatches.push(f);
      } else if (tokens.every((t) => lowerName.includes(t))) {
        if (nameMatches.length < MAX_SEARCH_RESULTS) nameMatches.push(f);
      } else if (pathMatches.length < MAX_SEARCH_RESULTS) {
        pathMatches.push(f);
      }
    }

    const matchedFiles = [...exactNameMatches, ...nameMatches, ...pathMatches].slice(
      0,
      MAX_SEARCH_RESULTS
    );

    const matchedDirs: string[] = [];
    for (const d of directories) {
      const lowerDir = d.toLowerCase();
      if (tokens.every((t) => lowerDir.includes(t))) {
        if (matchedDirs.length < MAX_SEARCH_RESULTS) {
          matchedDirs.push(d);
        }
      }
    }
    return {
      files: matchedFiles,
      directories: matchedDirs,
      totalMatches,
      capped: totalMatches > MAX_SEARCH_RESULTS,
    };
  }, [files, directories, trimmedQuery]);

  const tree = useMemo(
    () => buildFileTree(searchResultInfo.files, searchResultInfo.directories),
    [searchResultInfo.files, searchResultInfo.directories]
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

  const showMoreInFolder = (folderPath: string) => {
    setFolderLimits((prev) => {
      const next = new Map(prev);
      next.set(folderPath, (next.get(folderPath) ?? FOLDER_PAGE_SIZE) + FOLDER_PAGE_SIZE);
      return next;
    });
  };

  const renderNode = (node: FileTreeNode, depth: number) => {
    const paddingLeft = 10 + depth * 14;

    if (node.type === 'folder') {
      const isExpanded = trimmedQuery.length > 0 || expandedFolders.has(node.path);
      const children = node.children || [];
      const limit = folderLimits.get(node.path) ?? FOLDER_PAGE_SIZE;
      const visibleChildren =
        isExpanded && children.length > limit ? children.slice(0, limit) : children;
      const remaining = isExpanded ? children.length - visibleChildren.length : 0;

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
          {isExpanded && (
            <>
              {visibleChildren.map((child) => renderNode(child, depth + 1))}
              {remaining > 0 && (
                <button
                  type="button"
                  onClick={() => showMoreInFolder(node.path)}
                  style={{ paddingLeft: paddingLeft + 22 }}
                  className="w-full py-1.5 pr-2 text-left text-[11px] text-sky-400 hover:text-sky-300 hover:bg-[#1B2432] transition-colors cursor-pointer"
                >
                  {language === 'fa'
                    ? `نمایش موارد بیشتر (+${remaining.toLocaleString()})`
                    : `Show more (+${remaining.toLocaleString()})`}
                </button>
              )}
            </>
          )}
        </div>
      );
    }

    const badge = getFileBadge(node.file?.language || 'plaintext');
    const isActive = node.path === activeFilePath;
    const isWalking = node.path === highlightedFilePath && !isActive;
    const fnCount = functionsByFile.get(node.path)?.length ?? 0;
    const isUnloaded = node.file?.isLoaded === false;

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
            : isUnloaded
            ? 'text-[#7F8EA3] hover:bg-[#1B2432] hover:text-[#E6EDF3]'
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
        <span
          className="text-[11px] text-[#6E7D91] tabular-nums shrink-0"
          title={
            isLazyRepo
              ? language === 'fa'
                ? 'حالت هوشمند بارگذاری در لحظه برای مخازن بزرگ'
                : 'On-demand lazy loading active for large repository'
              : undefined
          }
        >
          {files.length.toLocaleString()}
        </span>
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
          <>
            {tree.map((node) => renderNode(node, 0))}
            {searchResultInfo.capped && (
              <p
                dir={language === 'fa' ? 'rtl' : 'ltr'}
                className="px-3 py-2 text-[11px] text-[#6E7D91] border-t border-[#1E2735] mt-1"
              >
                {language === 'fa'
                  ? `نمایش ${MAX_SEARCH_RESULTS.toLocaleString()} نتیجه اول از ${searchResultInfo.totalMatches.toLocaleString()} مورد`
                  : `Showing first ${MAX_SEARCH_RESULTS.toLocaleString()} of ${searchResultInfo.totalMatches.toLocaleString()} matches`}
              </p>
            )}
          </>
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
