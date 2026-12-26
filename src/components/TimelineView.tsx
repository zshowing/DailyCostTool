import {
  Database,
  Pencil,
  Plus,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  forwardRef,
} from 'react';
import type { Item, ItemGroup } from '../types/item';
import {
  STATUS_LABELS,
  buildGroupCostSeries,
  calculateGroupCost,
  calculateItemCost,
  formatCompactCurrency,
  formatCurrency,
  getItemEndDate,
} from '../utils/cost';
import {
  buildYearTicks,
  diffDays,
  formatShortDuration,
  parseDateAtMidnight,
} from '../utils/date';
import type { TimelineExportPayload } from '../utils/timelineExport';

const LANE_COLORS = [
  '#0f766e',
  '#2563eb',
  '#be185d',
  '#d97706',
  '#15803d',
  '#7c3aed',
  '#0e7490',
  '#dc2626',
];

const ZOOM_STEPS = [0.75, 1, 1.4, 2];

export interface TimelineViewHandle {
  getExportPayload: (isDark: boolean) => TimelineExportPayload | null;
}

interface TimelineViewProps {
  groups: ItemGroup[];
  items: Item[];
  itemsById: Map<string, Item>;
  todayStr: string;
  onEditItem: (item: Item) => void;
  onOpenAdd: () => void;
  onLoadSample: () => void;
}

interface ComputedSeriesPoint {
  x: number;
  y: number;
  cost: number;
  dateStr: string;
}

interface ComputedLane {
  group: ItemGroup;
  index: number;
  color: string;
  axisY: number;
  dailyCost: number | null;
  spanStartDate: string | null;
  spanEndDate: string | null;
  spanStartX: number | null;
  spanEndX: number | null;
  nodes: Array<{
    item: Item;
    x: number;
    y: number;
    labelOffset: number;
  }>;
  upgradePath: string;
  costPath: string;
  costAreaPath: string;
  seriesPoints: ComputedSeriesPoint[];
  minCost: number;
  maxCost: number;
  currentCost: number | null;
  topY: number;
  baseY: number;
}

/**
 * Binary search interpolation along sorted series points (O(log N)).
 */
function interpolateAtX(
  points: ComputedSeriesPoint[],
  x: number,
): { x: number; y: number; cost: number; dateStr: string } | null {
  if (!points.length) return null;
  const first = points[0];
  const last = points[points.length - 1];
  if (x < first.x || x > last.x) return null;

  let lo = 0;
  let hi = points.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x <= x) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const left = points[lo];
  const right = points[hi];
  const span = right.x - left.x;
  const t = span > 0 ? Math.min(1, Math.max(0, (x - left.x) / span)) : 0;

  return {
    x,
    y: left.y + (right.y - left.y) * t,
    cost: left.cost + (right.cost - left.cost) * t,
    dateStr: t < 0.5 ? left.dateStr : right.dateStr,
  };
}

export const TimelineView = forwardRef<TimelineViewHandle, TimelineViewProps>(
  function TimelineView(
    { groups, items, itemsById, todayStr, onEditItem, onOpenAdd, onLoadSample },
    ref,
  ) {
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const [containerWidth, setContainerWidth] = useState(920);
    const [zoomIndex, setZoomIndex] = useState(1);
    const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
    const [pinnedGroupId, setPinnedGroupId] = useState<string | null>(null);
    const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
    const [hoverX, setHoverX] = useState<number | null>(null);
    const [scrubPercent, setScrubPercent] = useState<number>(100);

    const activeGroupId = pinnedGroupId ?? hoveredGroupId;
    const zoomFactor = ZOOM_STEPS[zoomIndex] ?? 1;

    // Measure scroll container width responsively
    useEffect(() => {
      const node = scrollRef.current;
      if (!node) return;
      const update = () => {
        if (node.clientWidth > 0) {
          setContainerWidth(node.clientWidth);
        }
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(node);
      return () => observer.disconnect();
    }, []);

    // Clear stale pinned/selected IDs if items change
    useEffect(() => {
      if (pinnedGroupId && !groups.some((g) => g.id === pinnedGroupId)) {
        setPinnedGroupId(null);
      }
      if (selectedItemId && !itemsById.has(selectedItemId)) {
        setSelectedItemId(null);
      }
    }, [groups, itemsById, pinnedGroupId, selectedItemId]);

    const timelineData = useMemo(() => {
      if (!items.length || !groups.length) return null;

      const datePoints: string[] = [];
      for (const item of items) {
        if (item.purchaseDate) datePoints.push(item.purchaseDate);
        if (item.status === 'sold' && item.soldDate) datePoints.push(item.soldDate);
        else if (item.status === 'retired' && item.retiredDate) datePoints.push(item.retiredDate);
        else datePoints.push(todayStr);
      }

      if (!datePoints.length) return null;

      const minDateStr = datePoints.reduce((a, b) => (a < b ? a : b));
      const maxDateStr = datePoints.reduce((a, b) => (a > b ? a : b));
      const minDate = parseDateAtMidnight(minDateStr);
      const maxDate = parseDateAtMidnight(maxDateStr);
      if (!minDate || !maxDate) return null;

      const totalDays = Math.max(1, diffDays(minDate, maxDate));
      const leftPadding = containerWidth < 640 ? 96 : 132;
      const rightPadding = containerWidth < 640 ? 84 : 112;
      const baseAxisWidth = Math.max(
        560,
        Math.min(1360, Math.max(containerWidth - leftPadding - rightPadding - 24, totalDays * 0.45)),
      );
      const axisWidth = Math.round(baseAxisWidth * zoomFactor);
      const canvasWidth = Math.max(containerWidth - 4, axisWidth + leftPadding + rightPadding);

      const laneGap = 80;
      const laneExpand = 76;
      const topPadding = 56 + laneExpand / 2;
      const bottomPadding = 56 + laneExpand / 2;
      const canvasHeight = topPadding + bottomPadding + Math.max(0, groups.length - 1) * laneGap;
      const curveOffsetBase = 18;

      const yearTicks = buildYearTicks(minDate, maxDate).map((tick) => ({
        label: tick.label,
        x: leftPadding + (diffDays(minDate, tick.date) / totalDays) * axisWidth,
      }));

      const lanes: ComputedLane[] = groups.map((group, index) => {
        const color = LANE_COLORS[index % LANE_COLORS.length];
        const axisY = topPadding + index * laneGap;
        const groupCalc = calculateGroupCost(group.items, todayStr);
        const chain = [...group.items].reverse();

        let spanStartDate: string | null = null;
        let spanEndDate: string | null = null;
        for (const item of group.items) {
          if (item.purchaseDate && (!spanStartDate || item.purchaseDate < spanStartDate)) {
            spanStartDate = item.purchaseDate;
          }
          const endStr = getItemEndDate(item, todayStr);
          if (endStr && (!spanEndDate || endStr > spanEndDate)) {
            spanEndDate = endStr;
          }
        }
        const spanStartParsed = parseDateAtMidnight(spanStartDate);
        const spanEndParsed = parseDateAtMidnight(spanEndDate);
        const spanStartX = spanStartParsed
          ? leftPadding + (diffDays(minDate, spanStartParsed) / totalDays) * axisWidth
          : null;
        const spanEndX = spanEndParsed
          ? leftPadding + (diffDays(minDate, spanEndParsed) / totalDays) * axisWidth
          : null;

        const nodes: ComputedLane['nodes'] = [];
        let lastX = -Infinity;
        let staggerStep = 0;

        chain.forEach((item) => {
          const itemDate = parseDateAtMidnight(item.purchaseDate);
          if (!itemDate) return;
          const x = leftPadding + (diffDays(minDate, itemDate) / totalDays) * axisWidth;
          if (x - lastX < 74) {
            staggerStep = (staggerStep + 1) % 3;
          } else {
            staggerStep = 0;
          }
          lastX = x;
          nodes.push({
            item,
            x,
            y: axisY,
            labelOffset: staggerStep * 13,
          });
        });

        let upgradePath = '';
        if (nodes.length >= 2) {
          const arcOffset = -(curveOffsetBase + (index % 3) * 4);
          let d = `M ${nodes[0].x.toFixed(1)} ${axisY.toFixed(1)}`;
          for (let i = 1; i < nodes.length; i += 1) {
            const prev = nodes[i - 1];
            const curr = nodes[i];
            const delta = Math.max(20, Math.min(86, (curr.x - prev.x) * 0.4));
            const cy = axisY + arcOffset;
            d += ` C ${(prev.x + delta).toFixed(1)} ${cy.toFixed(1)} ${(curr.x - delta).toFixed(1)} ${cy.toFixed(1)} ${curr.x.toFixed(1)} ${axisY.toFixed(1)}`;
          }
          upgradePath = d;
        }

        const series = buildGroupCostSeries(group.items, minDate, maxDate, todayStr);
        const chartHeight = 46;
        const baseY = axisY - 8;
        const topY = baseY - chartHeight;
        let costPath = '';
        let costAreaPath = '';
        const seriesPoints: ComputedSeriesPoint[] = [];
        let minCost = 0;
        let maxCost = 0;
        let currentCost: number | null = null;

        if (series.length >= 2) {
          const costs = series.map((pt) => pt.cost);
          currentCost = costs[costs.length - 1];
          const maxExcludingFirst = Math.max(...costs.slice(1));
          minCost = currentCost * 0.8;
          maxCost = maxExcludingFirst * 1.15;
          if (!Number.isFinite(minCost) || !Number.isFinite(maxCost)) {
            minCost = Math.min(...costs);
            maxCost = Math.max(...costs);
          }
          if (minCost > maxCost) [minCost, maxCost] = [maxCost, minCost];
          if (minCost === maxCost) {
            minCost -= 1;
            maxCost += 1;
          }

          const lineSegments: string[] = [];
          series.forEach((point, idx) => {
            const x = leftPadding + (diffDays(minDate, point.date) / totalDays) * axisWidth;
            let y = baseY - chartHeight * 0.5;
            if (maxCost > minCost) {
              const t = Math.min(1, Math.max(0, (point.cost - minCost) / (maxCost - minCost)));
              const eased = Math.log1p(t * 9) / Math.log1p(9);
              y = baseY - eased * chartHeight;
            }
            seriesPoints.push({ x, y, cost: point.cost, dateStr: point.dateStr });
            lineSegments.push(`${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
          });

          costPath = lineSegments.join(' ');
          const firstPt = seriesPoints[0];
          const lastPt = seriesPoints[seriesPoints.length - 1];
          costAreaPath = `${costPath} L ${lastPt.x.toFixed(1)} ${baseY.toFixed(1)} L ${firstPt.x.toFixed(1)} ${baseY.toFixed(1)} Z`;
        }

        return {
          group,
          index,
          color,
          axisY,
          dailyCost: groupCalc.ok ? groupCalc.dailyCost : null,
          spanStartDate,
          spanEndDate,
          spanStartX,
          spanEndX,
          nodes,
          upgradePath,
          costPath,
          costAreaPath,
          seriesPoints,
          minCost,
          maxCost,
          currentCost,
          topY,
          baseY,
        };
      });

      return {
        minDate,
        maxDate,
        minDateStr,
        maxDateStr,
        totalDays,
        leftPadding,
        rightPadding,
        axisWidth,
        canvasWidth,
        canvasHeight,
        laneGap,
        laneExpand,
        topPadding,
        yearTicks,
        lanes,
      };
    }, [items, groups, todayStr, containerWidth, zoomFactor]);

    useImperativeHandle(
      ref,
      () => ({
        getExportPayload: (isDark: boolean) => {
          if (!timelineData) return null;
          return {
            lanes: timelineData.lanes.map((lane) => ({
              group: lane.group,
              color: lane.color,
              dailyCost: lane.dailyCost,
              spanStartDate: lane.spanStartDate,
              spanEndDate: lane.spanEndDate,
              nodes: lane.nodes.map((n) => ({
                name: n.item.name,
                purchaseDate: n.item.purchaseDate,
              })),
            })),
            minDate: timelineData.minDate,
            maxDate: timelineData.maxDate,
            minDateStr: timelineData.minDateStr,
            maxDateStr: timelineData.maxDateStr,
            totalDays: timelineData.totalDays,
            axisWidth: timelineData.axisWidth,
            laneGap: timelineData.laneGap,
            isDark,
          };
        },
      }),
      [timelineData],
    );

    const activeLane = useMemo(() => {
      if (!timelineData || !activeGroupId) return null;
      return timelineData.lanes.find((l) => l.group.id === activeGroupId) ?? null;
    }, [timelineData, activeGroupId]);

    const activeLaneIndex = activeLane ? activeLane.index : -1;

    // Calculate vertical lane expansion delta
    const getLaneDelta = useCallback(
      (laneIndex: number): number => {
        if (!timelineData || activeLaneIndex < 0) return 0;
        if (laneIndex < activeLaneIndex) return -timelineData.laneExpand / 2;
        if (laneIndex > activeLaneIndex) return timelineData.laneExpand / 2;
        return 0;
      },
      [timelineData, activeLaneIndex],
    );

    // Determine active marker point (either from mouse hover or touch scrubber)
    const activeScrubPoint = useMemo(() => {
      if (!activeLane || !activeLane.seriesPoints.length) return null;
      if (hoverX !== null && !pinnedGroupId) {
        return interpolateAtX(activeLane.seriesPoints, hoverX);
      }
      const firstX = activeLane.seriesPoints[0].x;
      const lastX = activeLane.seriesPoints[activeLane.seriesPoints.length - 1].x;
      const targetX = firstX + ((lastX - firstX) * scrubPercent) / 100;
      return interpolateAtX(activeLane.seriesPoints, targetX);
    }, [activeLane, hoverX, pinnedGroupId, scrubPercent]);

    const handlePointerMove = useCallback(
      (event: React.PointerEvent<HTMLDivElement>) => {
        // Ignore touch moves (preserve native pan scroll) and ignore hover updates when pinned
        if (event.pointerType !== 'mouse' || pinnedGroupId || !timelineData || !scrollRef.current) {
          return;
        }
        const rect = scrollRef.current.getBoundingClientRect();
        const x = event.clientX - rect.left + scrollRef.current.scrollLeft;
        const y = event.clientY - rect.top + scrollRef.current.scrollTop;
        setHoverX(x);

        const matched = timelineData.lanes.find((lane) => {
          const delta = getLaneDelta(lane.index);
          const centerY = lane.axisY + delta;
          const top = centerY - timelineData.laneGap / 2 - 12;
          const bottom = centerY + timelineData.laneGap / 2 + 12;
          return y >= top && y <= bottom;
        });

        if (matched) {
          setHoveredGroupId(matched.group.id);
        } else {
          setHoveredGroupId(null);
        }
      },
      [timelineData, pinnedGroupId, getLaneDelta],
    );

    const handlePointerLeave = useCallback(() => {
      setHoverX(null);
      setHoveredGroupId(null);
    }, []);

    const togglePinGroup = useCallback((groupId: string) => {
      setPinnedGroupId((prev) => (prev === groupId ? null : groupId));
      setScrubPercent(100);
    }, []);

    const selectedItem = selectedItemId ? itemsById.get(selectedItemId) ?? null : null;
    const selectedItemCalc = selectedItem
      ? calculateItemCost(selectedItem, itemsById, todayStr)
      : null;

    if (!items.length || !timelineData) {
      return (
        <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl px-6 py-14 text-center">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            暂无可展示的时间线
          </h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            添加物品并设置接替关系后，即可查看升级链轨迹与历史日均成本变化曲线。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenAdd}
              className="min-h-[44px] px-5 inline-flex items-center gap-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              新增物品
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              className="min-h-[44px] px-4 inline-flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4 text-slate-500" />
              载入示例数据
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* Top Interactive Legend & Zoom Strip */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="选择升级链查看曲线">
            {timelineData.lanes.map((lane) => {
              const isPinned = pinnedGroupId === lane.group.id;
              const isHovered = !pinnedGroupId && hoveredGroupId === lane.group.id;
              return (
                <button
                  key={lane.group.id}
                  type="button"
                  onClick={() => togglePinGroup(lane.group.id)}
                  aria-pressed={isPinned}
                  className={`min-h-[34px] px-2.5 py-1 inline-flex items-center gap-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    isPinned
                      ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : isHovered
                        ? 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: lane.color }}
                  />
                  <span>{lane.group.title}</span>
                  {lane.dailyCost !== null && (
                    <span className="font-mono-num opacity-75">
                      {formatCurrency(lane.dailyCost)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1 shrink-0 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => setZoomIndex((z) => Math.max(0, z - 1))}
              disabled={zoomIndex === 0}
              aria-label="缩小时间线"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoomIndex(1)}
              className="min-h-[36px] px-2.5 text-xs font-mono-num text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
              title="重置缩放"
            >
              {Math.round(zoomFactor * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoomIndex((z) => Math.min(ZOOM_STEPS.length - 1, z + 1))}
              disabled={zoomIndex === ZOOM_STEPS.length - 1}
              aria-label="放大时间线"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Stable-height Curve Status & Scrubber Bar (prevents vertical layout shift on desktop hover) */}
        <div className="min-h-[54px] px-4 sm:px-5 py-2.5 bg-slate-50/90 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {activeLane ? (
            <>
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: activeLane.color }}
                />
                <div className="min-w-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {activeLane.group.title}
                  </span>
                  {activeScrubPoint ? (
                    <span className="text-xs sm:text-sm font-semibold font-mono-num text-teal-700 dark:text-teal-400">
                      {activeScrubPoint.dateStr}：{formatCurrency(activeScrubPoint.cost)} / 天
                    </span>
                  ) : (
                    <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                      历史日均成本曲线
                    </span>
                  )}
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                    当前 {activeLane.dailyCost !== null ? `${formatCurrency(activeLane.dailyCost)}/天` : '—'} · {activeLane.group.items.length} 代
                  </span>
                </div>
              </div>

              {pinnedGroupId && activeLane.seriesPoints.length >= 2 && (
                <div className="flex items-center gap-3 sm:min-w-[260px]">
                  <label className="sr-only" htmlFor="timeline-scrubber">
                    拖动查看历史日均成本
                  </label>
                  <input
                    id="timeline-scrubber"
                    type="range"
                    min={0}
                    max={100}
                    step={0.5}
                    value={scrubPercent}
                    onChange={(event) => setScrubPercent(Number(event.target.value))}
                    className="flex-1 accent-teal-700 dark:accent-teal-400 h-2 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => setPinnedGroupId(null)}
                    className="min-h-[32px] px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    取消锁定
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              悬停轨道或点击上方系列标签可查看历史日均成本曲线，点击时间点查看物品详情
            </p>
          )}
        </div>

        {/* Horizontally Scrollable Canvas (Touch-pan friendly) */}
        <div
          ref={scrollRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          className="overflow-x-auto overflow-y-hidden custom-scrollbar touch-pan-x select-none relative"
        >
          <div
            className="relative"
            style={{
              width: `${timelineData.canvasWidth}px`,
              height: `${timelineData.canvasHeight}px`,
            }}
          >
            {/* Start & End Dates */}
            <div
              className="absolute text-[11px] font-mono-num text-slate-400 dark:text-slate-500 -translate-x-1/2 whitespace-nowrap pointer-events-none"
              style={{
                left: `${timelineData.leftPadding}px`,
                top: '16px',
              }}
            >
              {timelineData.minDateStr}
            </div>
            <div
              className="absolute text-[11px] font-mono-num text-slate-400 dark:text-slate-500 -translate-x-1/2 whitespace-nowrap pointer-events-none"
              style={{
                left: `${timelineData.leftPadding + timelineData.axisWidth}px`,
                top: '16px',
              }}
            >
              {timelineData.maxDateStr}
            </div>

            {/* Year vertical guide lines */}
            {timelineData.yearTicks.map((tick) => (
              <div
                key={tick.label}
                className="absolute top-9 bottom-6 -translate-x-1/2 pointer-events-none flex flex-col items-center"
                style={{ left: `${tick.x}px` }}
              >
                <span className="flex-1 w-px border-l border-dashed border-slate-200 dark:border-slate-800" />
                <span className="mt-1.5 text-[11px] font-mono-num text-slate-400 dark:text-slate-500">
                  {tick.label}
                </span>
              </div>
            ))}

            {/* SVG Layer for Upgrade Arcs & Morphing Historical Cost Curves */}
            <svg
              width={timelineData.canvasWidth}
              height={timelineData.canvasHeight}
              viewBox={`0 0 ${timelineData.canvasWidth} ${timelineData.canvasHeight}`}
              className="absolute inset-0 pointer-events-none"
            >
              {timelineData.lanes.map((lane) => {
                const delta = getLaneDelta(lane.index);
                const isActive = activeGroupId === lane.group.id;
                const isDimmed = Boolean(activeGroupId) && !isActive;

                return (
                  <g
                    key={lane.group.id}
                    style={{
                      transform: `translateY(${delta}px)`,
                      transition: 'transform 240ms cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  >
                    {/* Subtle lane axis line */}
                    <line
                      x1={timelineData.leftPadding}
                      y1={lane.axisY}
                      x2={timelineData.leftPadding + timelineData.axisWidth}
                      y2={lane.axisY}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeWidth={isActive ? 2 : 1.5}
                      opacity={isDimmed ? 0.35 : 1}
                    />

                    {/* Subtle lane ownership span highlight (especially helpful for single-item lanes) */}
                    {lane.spanStartX !== null && lane.spanEndX !== null && (
                      <line
                        x1={lane.spanStartX}
                        y1={lane.axisY}
                        x2={Math.max(lane.spanStartX + 2, lane.spanEndX)}
                        y2={lane.axisY}
                        stroke={lane.color}
                        strokeWidth={4}
                        strokeLinecap="round"
                        opacity={isDimmed ? 0.08 : isActive ? 0.3 : 0.22}
                      />
                    )}

                    {/* Default Upgrade Arc Path */}
                    {lane.upgradePath && (
                      <path
                        d={lane.upgradePath}
                        fill="none"
                        stroke={lane.color}
                        strokeWidth={2.2}
                        strokeLinecap="round"
                        style={{
                          opacity: isActive && lane.costPath ? 0 : isDimmed ? 0.2 : 0.88,
                          transition: 'opacity 200ms ease',
                        }}
                      />
                    )}

                    {/* Active Historical Daily-Cost Curve + Soft Area Fill */}
                    {lane.costPath && (
                      <g
                        style={{
                          opacity: isActive ? 1 : 0,
                          transition: 'opacity 220ms ease',
                        }}
                      >
                        <path d={lane.costAreaPath} fill={lane.color} fillOpacity={0.11} />
                        <path
                          d={lane.costPath}
                          fill="none"
                          stroke={lane.color}
                          strokeWidth={2.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Tracking Marker & Guide on Active Cost Curve */}
              {activeLane && activeScrubPoint && (
                <g
                  style={{
                    transform: `translateY(${getLaneDelta(activeLane.index)}px)`,
                    transition: 'transform 240ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  <line
                    x1={activeScrubPoint.x}
                    y1={activeLane.topY - 4}
                    x2={activeScrubPoint.x}
                    y2={activeLane.axisY}
                    stroke={activeLane.color}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                    opacity={0.7}
                  />
                  <circle
                    cx={activeScrubPoint.x}
                    cy={activeScrubPoint.y}
                    r={5}
                    fill={activeLane.color}
                    stroke="#ffffff"
                    strokeWidth={2.5}
                  />
                </g>
              )}
            </svg>

            {/* Interactive Lane Labels & Clickable Nodes Layer */}
            {timelineData.lanes.map((lane) => {
              const delta = getLaneDelta(lane.index);
              const isActive = activeGroupId === lane.group.id;
              const isDimmed = Boolean(activeGroupId) && !isActive;

              return (
                <div
                  key={lane.group.id}
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    transform: `translateY(${delta}px)`,
                    opacity: isDimmed ? 0.35 : 1,
                    transition:
                      'transform 240ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease',
                  }}
                >
                  {/* Left lane title trigger (clean unboxed text, tappable to focus lane) */}
                  <button
                    type="button"
                    onClick={() => togglePinGroup(lane.group.id)}
                    style={{
                      left: `${timelineData.leftPadding - 12}px`,
                      top: `${lane.axisY}px`,
                    }}
                    className="pointer-events-auto absolute -translate-x-full -translate-y-1/2 min-h-[36px] px-1.5 text-right text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-400 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded"
                  >
                    {lane.group.title}
                  </button>

                  {/* Right lane current cost summary */}
                  <div
                    style={{
                      left: `${timelineData.leftPadding + timelineData.axisWidth + 12}px`,
                      top: `${lane.axisY}px`,
                    }}
                    className="absolute -translate-y-1/2 text-xs font-mono-num font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
                  >
                    {lane.dailyCost !== null ? `${formatCurrency(lane.dailyCost)}/天` : ''}
                  </div>

                  {/* Interactive Item Nodes (44px accessible hit target around visual dot) */}
                  {lane.nodes.map((node) => {
                    const isSelected = selectedItemId === node.item.id;
                    return (
                      <button
                        key={node.item.id}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedItemId((prev) => (prev === node.item.id ? null : node.item.id));
                        }}
                        aria-label={`${node.item.name}（${node.item.purchaseDate}）`}
                        style={{
                          left: `${node.x}px`,
                          top: `${node.y}px`,
                        }}
                        className="pointer-events-auto group/node absolute -translate-x-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center cursor-pointer focus-visible:outline-none"
                      >
                        <span
                          className={`w-3 h-3 rounded-full ring-[3px] ring-white dark:ring-[#161B22] transition-transform duration-150 ${
                            isSelected
                              ? 'scale-135 ring-teal-500/40 dark:ring-teal-400/40'
                              : 'group-hover/node:scale-125'
                          }`}
                          style={{ backgroundColor: lane.color }}
                        />
                        <span
                          style={{ top: `${26 + node.labelOffset}px` }}
                          className={`absolute left-1/2 -translate-x-1/2 text-[11px] whitespace-nowrap px-1 rounded transition-colors ${
                            isSelected
                              ? 'font-semibold text-slate-900 dark:text-slate-100 bg-white/90 dark:bg-[#161B22]/90'
                              : 'text-slate-500 dark:text-slate-400 group-hover/node:text-slate-900 dark:group-hover/node:text-slate-100'
                          }`}
                        >
                          {node.item.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}

            {/* Floating Hover Tooltip (Desktop, edge-clamped to avoid top/side clipping) */}
            {activeLane && activeScrubPoint && !pinnedGroupId && (() => {
              const markerY = activeScrubPoint.y + getLaneDelta(activeLane.index);
              const flipBelow = markerY < 48;
              const clampedX = Math.min(
                Math.max(activeScrubPoint.x, 96),
                timelineData.canvasWidth - 96,
              );
              return (
                <div
                  className={`absolute z-10 pointer-events-none px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-mono-num shadow-md whitespace-nowrap -translate-x-1/2 ${
                    flipBelow ? '' : '-translate-y-full'
                  }`}
                  style={{
                    left: `${clampedX}px`,
                    top: `${flipBelow ? markerY + 12 : markerY - 10}px`,
                  }}
                >
                  <span className="opacity-75 mr-1.5">{activeScrubPoint.dateStr}</span>
                  <span className="font-semibold">{formatCurrency(activeScrubPoint.cost)} / 天</span>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Selected Node Detail Inspector (Works cleanly on mobile & desktop without clipping!) */}
        {selectedItem && (
          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedItem.name}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {STATUS_LABELS[selectedItem.status]}
                </span>
                {selectedItemCalc?.ok && (
                  <span className="text-sm font-semibold font-mono-num text-teal-700 dark:text-teal-400">
                    {formatCurrency(selectedItemCalc.dailyCost)} / 天
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                买入 {selectedItem.purchaseDate}（{formatCompactCurrency(selectedItem.purchasePrice)}）
                {selectedItem.status === 'sold' && selectedItem.soldDate && (
                  <>
                    {' '}· 卖出 {selectedItem.soldDate}（{formatCompactCurrency(selectedItem.soldPrice)}）
                  </>
                )}
                {selectedItem.status === 'retired' && selectedItem.retiredDate && (
                  <> · 退役 {selectedItem.retiredDate}</>
                )}
                {selectedItemCalc?.ok && <> · {formatShortDuration(selectedItemCalc.days)}</>}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onEditItem(selectedItem)}
                className="min-h-[40px] px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                编辑此物品
              </button>
              <button
                type="button"
                onClick={() => setSelectedItemId(null)}
                aria-label="关闭节点详情"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  },
);
