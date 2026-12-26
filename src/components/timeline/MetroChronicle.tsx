import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Item, ItemStatus } from '../../types/item';
import {
  STATUS_LABELS,
  calculateItemCost,
  formatCompactCurrency,
  formatCurrency,
} from '../../utils/cost';
import { formatShortDuration } from '../../utils/date';
import type { EnrichedGroup } from './timelineUtils';

export type MetroSortOrder = 'desc' | 'asc';
export type MetroLayoutWidth = 'phone' | 'wide';

interface MetroChronicleProps {
  items: Item[];
  enrichedGroups: EnrichedGroup[];
  itemsById: Map<string, Item>;
  todayStr: string;
  order: MetroSortOrder;
  onOrderChange: (order: MetroSortOrder) => void;
  filterGroupId: string | null;
  onFilterGroupChange: (groupId: string | null) => void;
  selectedItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
}

const STATUS_BADGE_CLASS: Record<ItemStatus, string> = {
  active: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400',
  sold: 'bg-blue-500/12 text-blue-700 dark:text-blue-400',
  retired: 'bg-amber-500/12 text-amber-700 dark:text-amber-400',
};

export function MetroChronicle({
  items,
  enrichedGroups,
  itemsById,
  todayStr,
  order,
  onOrderChange,
  filterGroupId,
  onFilterGroupChange,
  selectedItemId,
  onSelectItem,
}: MetroChronicleProps) {
  const [layoutWidth, setLayoutWidth] = useState<MetroLayoutWidth>('phone');
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [measurements, setMeasurements] = useState<{
    height: number;
    centers: Record<string, number>;
  }>({ height: 0, centers: {} });

  const setCardRef = useCallback((id: string, el: HTMLButtonElement | null) => {
    if (el) cardRefs.current.set(id, el);
    else cardRefs.current.delete(id);
  }, []);

  const groupMetaByItemId = useMemo(() => {
    const map = new Map<string, { eg: EnrichedGroup; laneIdx: number }>();
    enrichedGroups.forEach((eg, laneIdx) => {
      for (const item of eg.group.items) {
        map.set(item.id, { eg, laneIdx });
      }
    });
    return map;
  }, [enrichedGroups]);

  const sortedEvents = useMemo(() => {
    return [...items].sort((a, b) => {
      const cmp =
        order === 'desc'
          ? b.purchaseDate.localeCompare(a.purchaseDate)
          : a.purchaseDate.localeCompare(b.purchaseDate);
      if (cmp !== 0) return cmp;
      return a.name.localeCompare(b.name);
    });
  }, [items, order]);

  const laneCount = Math.max(1, enrichedGroups.length);
  const railWidth = Math.max(54, Math.min(132, 22 + Math.max(0, laneCount - 1) * 16));

  const getLaneX = useCallback(
    (idx: number) => {
      if (laneCount === 1) return railWidth / 2;
      const pad = 12;
      return pad + idx * ((railWidth - pad * 2) / (laneCount - 1));
    },
    [laneCount, railWidth],
  );

  // Measure exact card vertical centers inside bodyRef so the single unified SVG rail has ZERO gaps
  const measurePositions = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const bodyRect = body.getBoundingClientRect();
    const nextCenters: Record<string, number> = {};
    for (const item of sortedEvents) {
      const el = cardRefs.current.get(item.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      nextCenters[item.id] = r.top - bodyRect.top + r.height / 2;
    }
    const nextHeight = Math.max(body.scrollHeight, Math.ceil(bodyRect.height));
    setMeasurements((prev) => {
      if (prev.height === nextHeight) {
        const prevKeys = Object.keys(prev.centers);
        const nextKeys = Object.keys(nextCenters);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => Math.abs((prev.centers[k] ?? -1) - nextCenters[k]) < 0.5)
        ) {
          return prev;
        }
      }
      return { height: nextHeight, centers: nextCenters };
    });
  }, [sortedEvents]);

  useLayoutEffect(() => {
    measurePositions();
    const body = bodyRef.current;
    if (!body) return;
    const observer = new ResizeObserver(measurePositions);
    observer.observe(body);
    return () => observer.disconnect();
  }, [measurePositions, layoutWidth, filterGroupId]);

  // Compute continuous vertical line geometry for every metro line
  const metroLines = useMemo(() => {
    return enrichedGroups.map((eg, laneIdx) => {
      const ys: number[] = [];
      for (const item of eg.group.items) {
        const y = measurements.centers[item.id];
        if (typeof y === 'number') ys.push(y);
      }
      if (!ys.length) return null;
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const cx = getLaneX(laneIdx);
      const isHeadActive = eg.group.head.status === 'active';
      // Subtle dashed continuation toward "today" when the latest device is still active
      const activeTail =
        isHeadActive && measurements.height > 0
          ? order === 'desc'
            ? { y1: Math.max(6, minY - 22), y2: minY }
            : { y1: maxY, y2: Math.min(measurements.height - 6, maxY + 22) }
          : null;
      return { eg, laneIdx, cx, minY, maxY, activeTail };
    }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [enrichedGroups, measurements, getLaneX, order]);

  const yearsSpan = useMemo(() => {
    if (!sortedEvents.length) return '';
    const years = sortedEvents.map((it) => it.purchaseDate.slice(0, 4)).filter(Boolean);
    const minY = years.reduce((a, b) => (a < b ? a : b));
    const maxY = years.reduce((a, b) => (a > b ? a : b));
    return minY === maxY ? minY : `${minY}–${maxY}`;
  }, [sortedEvents]);

  return (
    <div>
      {/* Metro Controls */}
      <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="高亮升级线路">
          <button
            type="button"
            onClick={() => onFilterGroupChange(null)}
            aria-pressed={filterGroupId === null}
            className={`min-h-[32px] px-2.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              filterGroupId === null
                ? 'border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            全部线路
          </button>
          {enrichedGroups.map((eg) => {
            const active = filterGroupId === eg.group.id;
            return (
              <button
                key={eg.group.id}
                type="button"
                onClick={() => onFilterGroupChange(active ? null : eg.group.id)}
                aria-pressed={active}
                className={`min-h-[32px] px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: eg.color }}
                />
                <span>{eg.group.title}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => onOrderChange('desc')}
              aria-pressed={order === 'desc'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                order === 'desc'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              最新在上
            </button>
            <button
              type="button"
              onClick={() => onOrderChange('asc')}
              aria-pressed={order === 'asc'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                order === 'asc'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              最早在上
            </button>
          </div>

          <div className="hidden md:inline-flex p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setLayoutWidth('phone')}
              aria-pressed={layoutWidth === 'phone'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                layoutWidth === 'phone'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              海报窄版
            </button>
            <button
              type="button"
              onClick={() => setLayoutWidth('wide')}
              aria-pressed={layoutWidth === 'wide'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                layoutWidth === 'wide'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              宽屏展开
            </button>
          </div>
        </div>
      </div>

      {/* Vertical Chronicle Poster Container */}
      <div className="py-5 px-3 sm:px-6 bg-slate-50/50 dark:bg-[#0D1117]/40 flex justify-center">
        <div
          className={`w-full bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden transition-[max-width] duration-200 ${
            layoutWidth === 'wide' ? 'max-w-3xl' : 'max-w-[480px]'
          }`}
        >
          {/* Poster Header */}
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-br from-teal-500/[0.06] to-transparent">
            <div className="text-[11px] font-mono-num font-semibold text-teal-700 dark:text-teal-400 tracking-wide">
              DIGITAL CHRONICLE · {yearsSpan}
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              我的 {items.length} 件物品换代编年史
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              {enrichedGroups.length} 条连续升级线 · 点击任意卡片查看或编辑详情
            </div>
          </div>

          {/* Continuous Metro Rail + Event Cards */}
          <div className="px-4 sm:px-5 pt-4 pb-6">
            <div ref={bodyRef} className="relative">
              {/* SINGLE unified full-height SVG rail — guaranteed continuous across all year dividers and variable card heights */}
              {measurements.height > 0 && (
                <svg
                  width={railWidth}
                  height={measurements.height}
                  viewBox={`0 0 ${railWidth} ${measurements.height}`}
                  className="pointer-events-none absolute top-0 left-0 overflow-visible"
                >
                  {/* 1. Continuous vertical metro lines */}
                  {metroLines.map((line) => {
                    const isDimmed =
                      filterGroupId !== null && filterGroupId !== line.eg.group.id;
                    const isHighlighted = filterGroupId === line.eg.group.id;

                    return (
                      <g key={line.eg.group.id}>
                        {line.minY < line.maxY && (
                          <line
                            x1={line.cx}
                            y1={line.minY}
                            x2={line.cx}
                            y2={line.maxY}
                            stroke={line.eg.color}
                            strokeWidth={isHighlighted ? 3.5 : 2.5}
                            strokeLinecap="round"
                            opacity={isDimmed ? 0.14 : 0.86}
                          />
                        )}
                        {line.activeTail && (
                          <line
                            x1={line.cx}
                            y1={line.activeTail.y1}
                            x2={line.cx}
                            y2={line.activeTail.y2}
                            stroke={line.eg.color}
                            strokeWidth={isHighlighted ? 3 : 2.2}
                            strokeDasharray="3 3"
                            strokeLinecap="round"
                            opacity={isDimmed ? 0.12 : 0.65}
                          />
                        )}
                      </g>
                    );
                  })}

                  {/* 2. Horizontal leader ticks + station stops */}
                  {sortedEvents.map((item) => {
                    const meta = groupMetaByItemId.get(item.id);
                    const cy = measurements.centers[item.id];
                    if (!meta || typeof cy !== 'number') return null;
                    const { eg, laneIdx } = meta;
                    const cx = getLaneX(laneIdx);
                    const isDimmed =
                      filterGroupId !== null && filterGroupId !== eg.group.id;
                    const isSelected = selectedItemId === item.id;
                    const isHeadActive =
                      item.id === eg.group.head.id && item.status === 'active';

                    return (
                      <g key={item.id} opacity={isDimmed ? 0.18 : 1}>
                        <line
                          x1={cx}
                          y1={cy}
                          x2={railWidth - 2}
                          y2={cy}
                          stroke={eg.color}
                          strokeWidth={isSelected ? 2 : 1.3}
                          strokeOpacity={isSelected ? 0.85 : 0.4}
                        />
                        {isHeadActive && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={6}
                            fill="none"
                            stroke={eg.color}
                            strokeWidth={1.6}
                            className="animate-pulse-ring"
                          />
                        )}
                        {item.status === 'retired' ? (
                          <rect
                            x={cx - 5}
                            y={cy - 5}
                            width={10}
                            height={10}
                            rx={2.5}
                            fill={eg.color}
                            stroke="currentColor"
                            className="text-white dark:text-[#161B22]"
                            strokeWidth={2}
                          />
                        ) : (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={isSelected ? 6.5 : 5.5}
                            fill={eg.color}
                            stroke="currentColor"
                            className="text-white dark:text-[#161B22]"
                            strokeWidth={2.4}
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>
              )}

              {/* Chronological year dividers + event cards */}
              <div>
                {sortedEvents.map((item, idx) => {
                  const meta = groupMetaByItemId.get(item.id);
                  if (!meta) return null;
                  const { eg } = meta;
                  const calc = calculateItemCost(item, itemsById, todayStr);
                  const year = item.purchaseDate.slice(0, 4);
                  const prevYear = idx > 0 ? sortedEvents[idx - 1].purchaseDate.slice(0, 4) : '';
                  const showYear = year !== prevYear;
                  const isDimmed =
                    filterGroupId !== null && filterGroupId !== eg.group.id;
                  const isSelected = selectedItemId === item.id;

                  return (
                    <div key={item.id}>
                      {showYear && (
                        <div
                          style={{ paddingLeft: `${railWidth + 12}px` }}
                          className={`flex items-center gap-2.5 ${idx === 0 ? 'mb-2.5' : 'mt-4 mb-2.5'}`}
                        >
                          <span className="px-2 py-0.5 text-[11px] font-bold font-mono-num rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {year}
                          </span>
                          <span className="flex-1 h-px bg-slate-100 dark:bg-slate-800/80" />
                        </div>
                      )}

                      <div
                        className={`flex items-stretch gap-3 mb-2.5 last:mb-0 transition-opacity duration-150 ${
                          isDimmed ? 'opacity-25' : 'opacity-100'
                        }`}
                      >
                        <div style={{ width: `${railWidth}px` }} className="shrink-0" />
                        <button
                          ref={(el) => setCardRef(item.id, el)}
                          type="button"
                          onClick={() => onSelectItem(isSelected ? null : item.id)}
                          className={`flex-1 min-w-0 text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                            isSelected
                              ? 'border-teal-600 dark:border-teal-400 bg-teal-50/40 dark:bg-teal-950/25 shadow-xs'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                              {item.name}
                            </span>
                            {calc.ok && (
                              <span
                                className="text-xs sm:text-sm font-semibold font-mono-num shrink-0"
                                style={{ color: eg.color }}
                              >
                                {formatCurrency(calc.dailyCost)}/天
                              </span>
                            )}
                          </div>

                          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[11px] font-medium ${STATUS_BADGE_CLASS[item.status]}`}
                            >
                              {STATUS_LABELS[item.status]}
                            </span>
                            <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                              {item.purchaseDate} · {formatCompactCurrency(item.purchasePrice)}
                            </span>
                            {item.status === 'sold' && item.soldPrice !== null && (
                              <span className="text-[11px] font-mono-num text-blue-600 dark:text-blue-400">
                                回血 {formatCompactCurrency(item.soldPrice)}
                              </span>
                            )}
                          </div>

                          {calc.ok && (
                            <div className="mt-1 text-[11px] font-mono-num text-slate-400 dark:text-slate-500">
                              服役 {formatShortDuration(calc.days)}
                            </div>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
