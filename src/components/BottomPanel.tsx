import { useMemo } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Layers,
  Variable,
} from 'lucide-react';
import type { BottomTab, Language, WalkthroughResult, WalkthroughStep } from '../types';
import type { Translations } from '../i18n/translations';

interface BottomPanelProps {
  t: Translations;
  language: Language;
  activeTab: BottomTab;
  collapsed: boolean;
  walkthrough: WalkthroughResult | null;
  activeStep: WalkthroughStep | null;
  currentStepIndex: number;
  onTabChange: (tab: BottomTab) => void;
  onToggleCollapse: () => void;
  onJumpToFunction: (functionName: string) => void;
  onJumpToFileLine: (filePath: string, line: number) => void;
}

interface PositionedNode {
  id: string;
  functionName: string;
  filePath: string;
  roleSummary: string;
  depth: number;
  x: number;
  y: number;
}

export function BottomPanel({
  t,
  language,
  activeTab,
  collapsed,
  walkthrough,
  activeStep,
  currentStepIndex,
  onTabChange,
  onToggleCollapse,
  onJumpToFunction,
  onJumpToFileLine,
}: BottomPanelProps) {
  // Compute clean layered SVG layout for the animated call graph
  const graphLayout = useMemo(() => {
    if (!walkthrough || walkthrough.graphNodes.length === 0) {
      return { nodes: [] as PositionedNode[], edges: [], width: 720, height: 180 };
    }

    const byDepth = new Map<number, typeof walkthrough.graphNodes>();
    for (const node of walkthrough.graphNodes) {
      const list = byDepth.get(node.depth) || [];
      list.push(node);
      byDepth.set(node.depth, list);
    }

    const depths = Array.from(byDepth.keys()).sort((a, b) => a - b);
    const colGap = 210;
    const rowGap = 72;
    const nodeW = 160;
    const nodeH = 48;
    const maxRows = Math.max(...depths.map((d) => (byDepth.get(d) || []).length), 1);
    const width = Math.max(720, depths.length * colGap + 80);
    const height = Math.max(176, maxRows * rowGap + 56);

    const positioned: PositionedNode[] = [];
    const nodeMap = new Map<string, PositionedNode>();

    depths.forEach((depth, colIdx) => {
      const colNodes = byDepth.get(depth) || [];
      const totalColH = (colNodes.length - 1) * rowGap;
      const startY = (height - totalColH) / 2;

      colNodes.forEach((node, rowIdx) => {
        const p: PositionedNode = {
          id: node.id,
          functionName: node.functionName,
          filePath: node.filePath,
          roleSummary: node.roleSummary,
          depth: node.depth,
          x: 40 + colIdx * colGap,
          y: startY + rowIdx * rowGap - nodeH / 2,
        };
        positioned.push(p);
        nodeMap.set(node.id, p);
        nodeMap.set(node.functionName, p);
      });
    });

    const edges = walkthrough.graphEdges
      .map((edge, idx) => {
        const from = nodeMap.get(edge.from);
        const to = nodeMap.get(edge.to);
        if (!from || !to) return null;
        return {
          key: `${edge.from}-${edge.to}-${idx}`,
          from,
          to,
          label: edge.label,
          x1: from.x + nodeW,
          y1: from.y + nodeH / 2,
          x2: to.x,
          y2: to.y + nodeH / 2,
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);

    return { nodes: positioned, edges, width, height };
  }, [walkthrough]);

  const activeStackNames = useMemo(() => {
    const set = new Set<string>();
    for (const frame of activeStep?.callStack || []) {
      set.add(frame.functionName);
    }
    return set;
  }, [activeStep]);

  const visitedFnNames = useMemo(() => {
    const set = new Set<string>();
    if (!walkthrough) return set;
    for (let i = 0; i <= currentStepIndex && i < walkthrough.steps.length; i++) {
      set.add(walkthrough.steps[i].functionName);
    }
    return set;
  }, [walkthrough, currentStepIndex]);

  const callStackReversed = useMemo(
    () => (activeStep ? [...activeStep.callStack].reverse() : []),
    [activeStep]
  );

  return (
    <section
      aria-label={t.bottomStackTab}
      className={`shrink-0 bg-[#111720] border-t border-[#232C3A] flex flex-col transition-all duration-150 ${
        collapsed ? 'h-9' : 'h-[230px]'
      }`}
    >
      {/* Tab Bar */}
      <div
        dir={language === 'fa' ? 'rtl' : 'ltr'}
        className="h-9 shrink-0 px-3 flex items-center justify-between border-b border-[#232C3A] bg-[#0F141B] select-none"
      >
        <div className="flex items-center gap-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stack'}
            onClick={() => {
              onTabChange('stack');
              if (collapsed) onToggleCollapse();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-t transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'stack' && !collapsed
                ? 'text-[#E6EDF3] bg-[#111720] border-t-2 border-t-emerald-500'
                : 'text-[#8B98AB] hover:text-[#E6EDF3]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{t.bottomStackTab}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'graph'}
            onClick={() => {
              onTabChange('graph');
              if (collapsed) onToggleCollapse();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-t transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'graph' && !collapsed
                ? 'text-[#E6EDF3] bg-[#111720] border-t-2 border-t-sky-400'
                : 'text-[#8B98AB] hover:text-[#E6EDF3]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>{t.bottomGraphTab}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={t.collapsePanel}
          aria-expanded={!collapsed}
          className="p-1 rounded text-[#8B98AB] hover:text-[#E6EDF3] hover:bg-[#1B2432] cursor-pointer"
        >
          {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </div>

      {/* Tab Content */}
      {!collapsed && (
        <div className="flex-1 min-h-0 overflow-hidden">
          {activeTab === 'stack' ? (
            !activeStep ? (
              <div
                dir={language === 'fa' ? 'rtl' : 'ltr'}
                className="h-full flex items-center justify-center p-4 text-xs text-[#6E7D91] text-center"
              >
                {t.noTraceYet}
              </div>
            ) : (
              <div
                dir="ltr"
                className="h-full grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[#232C3A]"
              >
                {/* Call Stack Column */}
                <div className="md:col-span-5 flex flex-col min-h-0 overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-[#1E2633] flex items-center justify-between text-[11px] font-semibold text-[#8B98AB]">
                    <span>{t.callStackTitle}</span>
                    <span className="tabular-nums text-[#6E7D91]">{callStackReversed.length}</span>
                  </div>
                  <div className="flex-1 overflow-y-auto p-2 space-y-1" dir="ltr">
                    {callStackReversed.map((frame, idx) => {
                      const isTop = idx === 0;
                      return (
                        <button
                          key={`${frame.functionName}-${frame.line}-${idx}`}
                          type="button"
                          onClick={() => onJumpToFileLine(frame.filePath, frame.line)}
                          className={`w-full text-left px-2.5 py-2 rounded-md border transition-colors cursor-pointer ${
                            isTop
                              ? 'bg-emerald-500/12 border-emerald-500/35 text-[#E6EDF3]'
                              : 'bg-[#0D1117] border-[#232C3A] text-[#9AA7B8] hover:border-[#344256]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 code-font text-xs">
                            <span className="font-semibold truncate">
                              {frame.functionName}({frame.argsSummary})
                            </span>
                            <span className="text-[10px] text-[#6E7D91] shrink-0">
                              :{frame.line}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#6E7D91] code-font truncate mt-0.5">
                            {frame.filePath}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Variables Column */}
                <div className="md:col-span-7 flex flex-col min-h-0 overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-[#1E2633] flex items-center justify-between text-[11px] font-semibold text-[#8B98AB]">
                    <span className="inline-flex items-center gap-1.5">
                      <Variable className="w-3.5 h-3.5 text-amber-400" />
                      <span>{t.variablesTitle}</span>
                    </span>
                    <span className="tabular-nums text-[#6E7D91]">
                      {activeStep.variables.length}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto p-2">
                    {activeStep.returnValue && (
                      <div className="mb-2 px-2.5 py-1.5 rounded-md bg-amber-500/12 border border-amber-500/30 flex items-center justify-between gap-2 text-xs">
                        <span className="text-amber-300 font-medium">{t.returnValueLabel}</span>
                        <span className="code-font text-amber-100 truncate">
                          {activeStep.returnValue}
                        </span>
                      </div>
                    )}

                    {activeStep.variables.length === 0 ? (
                      <p className="text-xs text-[#6E7D91] px-2 py-4 text-center">
                        {t.noVariablesYet}
                      </p>
                    ) : (
                      <div className="overflow-x-auto" dir="ltr">
                        <table className="w-full text-xs border-collapse">
                          <tbody className="divide-y divide-[#1E2633]">
                            {activeStep.variables.map((v) => (
                              <tr
                                key={v.name}
                                className={
                                  v.changed ? 'bg-amber-500/10' : 'hover:bg-[#161D28]'
                                }
                              >
                                <td className="py-1.5 px-2 code-font font-semibold text-[#E6EDF3] whitespace-nowrap">
                                  {v.name}
                                  {v.changed && (
                                    <span className="ms-1.5 text-[10px] font-sans text-amber-300">
                                      ({t.changedLabel})
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 code-font text-[11px] text-[#6E7D91] whitespace-nowrap">
                                  {v.type}
                                </td>
                                <td className="py-1.5 px-2 code-font text-[#A5D6FF]">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {v.previousValue && v.changed && (
                                      <>
                                        <span className="line-through text-[#6E7D91]">
                                          {v.previousValue}
                                        </span>
                                        <ArrowRight className="w-3 h-3 text-amber-400 shrink-0" />
                                      </>
                                    )}
                                    <span className={v.changed ? 'text-amber-200 font-medium' : ''}>
                                      {v.value}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          ) : (
            /* Animated Call Graph SVG Tab */
            <div className="h-full overflow-auto bg-[#0D1117]" dir="ltr" data-testid="call-graph-view">
              {graphLayout.nodes.length === 0 ? (
                <div
                  className="h-full flex items-center justify-center p-4 text-xs text-[#6E7D91] text-center"
                  dir="auto"
                >
                  {t.noGraphYet}
                </div>
              ) : (
                <svg
                  width={graphLayout.width}
                  height={graphLayout.height}
                  className="min-w-full block"
                  role="img"
                  aria-label={t.bottomGraphTab}
                >
                  <defs>
                    <marker
                      id="arrow-idle"
                      markerWidth="8"
                      markerHeight="8"
                      refX="7"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0,1 L7,4 L0,7 Z" fill="#3A4960" />
                    </marker>
                    <marker
                      id="arrow-active"
                      markerWidth="8"
                      markerHeight="8"
                      refX="7"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0,1 L7,4 L0,7 Z" fill="#38BDF8" />
                    </marker>
                  </defs>

                  {/* Directed Call Edges */}
                  {graphLayout.edges.map((edge) => {
                    const midX = (edge.x1 + edge.x2) / 2;
                    const isEdgeActive =
                      activeStep?.eventType === 'call' &&
                      activeStep.functionName === edge.from.functionName &&
                      activeStep.callTarget === edge.to.functionName;
                    const isEdgeVisited =
                      activeStackNames.has(edge.from.functionName) &&
                      activeStackNames.has(edge.to.functionName);

                    const d = `M ${edge.x1} ${edge.y1} C ${midX} ${edge.y1}, ${midX} ${edge.y2}, ${edge.x2} ${edge.y2}`;

                    return (
                      <g key={edge.key}>
                        <path
                          d={d}
                          fill="none"
                          stroke={
                            isEdgeActive
                              ? '#38BDF8'
                              : isEdgeVisited
                              ? '#10B981'
                              : '#2A3546'
                          }
                          strokeWidth={isEdgeActive ? 2.5 : isEdgeVisited ? 2 : 1.5}
                          markerEnd={isEdgeActive ? 'url(#arrow-active)' : 'url(#arrow-idle)'}
                          className={isEdgeActive ? 'animate-edge-flow' : undefined}
                        />
                        {edge.label && (
                          <text
                            x={midX}
                            y={(edge.y1 + edge.y2) / 2 - 6}
                            textAnchor="middle"
                            fontSize="10"
                            fill={isEdgeActive ? '#7DD3FC' : '#6E7D91'}
                            className="code-font"
                          >
                            {edge.label.slice(0, 18)}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Function Nodes */}
                  {graphLayout.nodes.map((node) => {
                    const isCurrent = activeStep?.functionName === node.functionName;
                    const isInStack = activeStackNames.has(node.functionName);
                    const isVisited = visitedFnNames.has(node.functionName);

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${node.x}, ${node.y})`}
                        onClick={() => onJumpToFunction(node.functionName)}
                        className="cursor-pointer"
                        role="button"
                        tabIndex={0}
                        aria-label={`Jump to ${node.functionName}`}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onJumpToFunction(node.functionName);
                          }
                        }}
                      >
                        <rect
                          width={160}
                          height={48}
                          rx={8}
                          fill={
                            isCurrent
                              ? '#0E2E24'
                              : isInStack
                              ? '#102437'
                              : isVisited
                              ? '#161F2C'
                              : '#131922'
                          }
                          stroke={
                            isCurrent
                              ? '#10B981'
                              : isInStack
                              ? '#38BDF8'
                              : isVisited
                              ? '#34495E'
                              : '#232C3A'
                          }
                          strokeWidth={isCurrent ? 2 : 1.25}
                        />
                        <text
                          x={12}
                          y={21}
                          fontSize="12"
                          fontWeight="600"
                          fill={isCurrent ? '#6EE7B7' : '#E6EDF3'}
                          className="code-font"
                        >
                          {node.functionName.length > 18
                            ? `${node.functionName.slice(0, 17)}…`
                            : node.functionName}
                          ()
                        </text>
                        <text
                          x={12}
                          y={37}
                          fontSize="10"
                          fill="#7F8EA3"
                          className="code-font"
                        >
                          {node.filePath.split('/').pop()}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
