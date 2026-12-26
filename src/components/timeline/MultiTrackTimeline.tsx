import { RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from '../../types/item';
import {
  buildGroupCostSeries,
  formatCompactCurrency,
  formatCurrency,
} from '../../utils/cost';
import {
  DAY_MS,
  buildYearTicks,
  formatShortDuration,
  parseDateAtMidnight,
  toUtcDayMs,
} from '../../utils/date';
import {
  type EnrichedGroup,
  type TimelineBounds,
  getShortItemName,
} from './timelineUtils';

interface MultiTrackTimelineProps {
  enrichedGroups: EnrichedGroup[];
  bounds: TimelineBounds;
  todayStr: string;
  selectedItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
}

interface TrackPoint {
  x: number;
  y: number;
  cost: number;
  dateStr: string;
}

function interpolateTrackPoint(points: TrackPoint[], x: number): TrackPoint | null {
  if (!points.length) return null;
  const first = points[0];
  const last = points[points.length - 1];
  if (x < first.x || x > last.x) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x <= x) lo = mid;
    else hi = mid;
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

export function MultiTrackTimeline({
  enrichedGroups,
  bounds,
  todayStr,
  selectedItemId,
  onSelectItem,
}: MultiTrackTimelineProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(960);
  const [startYear, setStartYear] = useState(bounds.minYear);
  const [endYear, setEndYear] = useState(bounds.maxYear);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const [pinnedGroupId, setPinnedGroupId] = useState<string | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [scrubPercent, setScrubPercent] = useState(100);

  // Sync year window when item dataset bounds shift
  useEffect(() => {
    setStartYear(bounds.minYear);
    setEndYear(bounds.maxYear);
  }, [bounds.minYear, bounds.maxYear]);

  useEffect(() => {
    if (pinnedGroupId && !enrichedGroups.some((g) => g.group.id === pinnedGroupId)) {
      setPinnedGroupId(null);
    }
  }, [enrichedGroups, pinnedGroupId]);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const update = () => {
      if (node.clientWidth > 0) setContainerWidth(node.clientWidth);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const canFilterYears = bounds.maxYear > bounds.minYear;
  const clampedStart = Math.max(bounds.minYear, Math.min(startYear, bounds.maxYear));
  const clampedEnd = Math.min(bounds.maxYear, Math.max(endYear, clampedStart));

  const windowBounds = useMemo(() => {
    const startDate =
      clampedStart === bounds.minYear ? bounds.minDate : new Date(clampedStart, 0, 1);
    const endDate =
      clampedEnd === bounds.maxYear ? bounds.maxDate : new Date(clampedEnd, 11, 31);
    const minMs = toUtcDayMs(startDate);
    const maxMs = Math.max(minMs + DAY_MS, toUtcDayMs(endDate));
    return { startDate, endDate, minMs, maxMs };
  }, [clampedStart, clampedEnd, bounds]);

  const stickyWidth = containerWidth < 640 ? 156 : 216;
  const trackWidth = Math.max(660, containerWidth - stickyWidth - 2);
  const padX = 28;
  const innerW = trackWidth - padX * 2;
  const rowH = 78;
  const axisY = 56;
  const chartH = 38;

  const trackData = useMemo(() => {
    const spanMs = Math.max(DAY_MS, windowBounds.maxMs - windowBounds.minMs);
    const toX = (ms: number) => padX + ((ms - windowBounds.minMs) / spanMs) * innerW;

    const yearTicks = buildYearTicks(windowBounds.startDate, windowBounds.endDate).map((tick) => ({
      label: tick.label,
      x: toX(toUtcDayMs(tick.date)),
    }));

    const rows = enrichedGroups.map((eg) => {
      const series = buildGroupCostSeries(
        eg.group.items,
        windowBounds.startDate,
        windowBounds.endDate,
        todayStr,
      );
      const points: TrackPoint[] = [];
      let linePath = '';
      let areaPath = '';

      if (series.length >= 2) {
        const costs = series.map((p) => p.cost);
        const currentCost = costs[costs.length - 1];
        const maxExclFirst = Math.max(...costs.slice(1));
        let lo = currentCost * 0.8;
        let hi = maxExclFirst * 1.15;
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
          lo = Math.min(...costs);
          hi = Math.max(...costs);
        }
        if (lo > hi) [lo, hi] = [hi, lo];
        if (lo === hi) {
          lo -= 1;
          hi += 1;
        }
        const segs: string[] = [];
        series.forEach((pt, idx) => {
          const x = toX(pt.timestamp);
          const t = Math.min(1, Math.max(0, (pt.cost - lo) / (hi - lo)));
          const eased = Math.log1p(t * 9) / Math.log1p(9);
          const y = axisY - 8 - eased * chartH;
          points.push({ x, y, cost: pt.cost, dateStr: pt.dateStr });
          segs.push(`${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
        });
        linePath = segs.join(' ');
        const first = points[0];
        const last = points[points.length - 1];
        areaPath = `${linePath} L ${last.x.toFixed(1)} ${axisY} L ${first.x.toFixed(1)} ${axisY} Z`;
      }

      const nodes: Array<{ item: Item; x: number; shortName: string }> = [];
      for (const item of eg.chronological) {
        const d = parseDateAtMidnight(item.purchaseDate);
        if (!d) continue;
        const ms = toUtcDayMs(d);
        if (ms < windowBounds.minMs || ms > windowBounds.maxMs) continue;
        nodes.push({
          item,
          x: toX(ms),
          shortName: getShortItemName(item.name, eg.group.title),
        });
      }

      return { eg, points, linePath, areaPath, nodes };
    });

    return { yearTicks, rows };
  }, [enrichedGroups, windowBounds, innerW, todayStr]);

  const activeGroupId = pinnedGroupId ?? hoveredGroupId;
  const activeRow = useMemo(
    () => trackData.rows.find((r) => r.eg.group.id === activeGroupId) ?? null,
    [trackData.rows, activeGroupId],
  );

  const activeScrubPoint = useMemo(() => {
    if (!activeRow || !activeRow.points.length) return null;
    if (!pinnedGroupId && hoverX !== null) {
      return interpolateTrackPoint(activeRow.points, hoverX);
    }
    const first = activeRow.points[0].x;
    const last = activeRow.points[activeRow.points.length - 1].x;
    return interpolateTrackPoint(activeRow.points, first + ((last - first) * scrubPercent) / 100);
  }, [activeRow, pinnedGroupId, hoverX, scrubPercent]);

  const presets = useMemo(() => {
    const list: Array<{ label: string; start: number; end: number }> = [
      { label: `全部 (${bounds.minYear}–${bounds.maxYear})`, start: bounds.minYear, end: bounds.maxYear },
    ];
    if (bounds.maxYear - bounds.minYear >= 5) {
      list.push({ label: '近 5 年', start: bounds.maxYear - 5, end: bounds.maxYear });
    }
    if (bounds.maxYear - bounds.minYear >= 3) {
      list.push({ label: '近 3 年', start: bounds.maxYear - 3, end: bounds.maxYear });
    }
    if (bounds.maxYear - bounds.minYear >= 1) {
      list.push({ label: '近 1 年', start: bounds.maxYear - 1, end: bounds.maxYear });
    }
    return list;
  }, [bounds.minYear, bounds.maxYear]);

  const togglePin = (groupId: string) => {
    setPinnedGroupId((prev) => (prev === groupId ? null : groupId));
    setScrubPercent(100);
  };

  return (
    <div>
      {/* Time range brush presets & sliders */}
      {canFilterYears && (
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80 gap-0.5">
            {presets.map((p) => {
              const isSelected = clampedStart === p.start && clampedEnd === p.end;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setStartYear(p.start);
                    setEndYear(p.end);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono-num text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5">
              <span>起</span>
              <input
                type="range"
                min={bounds.minYear}
                max={bounds.maxYear - 1}
                value={Math.min(clampedStart, bounds.maxYear - 1)}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setStartYear(v);
                  if (v >= clampedEnd) setEndYear(Math.min(bounds.maxYear, v + 1));
                }}
                className="w-20 sm:w-24 accent-teal-700 dark:accent-teal-400 cursor-pointer"
              />
              <span>{clampedStart}</span>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span>止</span>
              <input
                type="range"
                min={bounds.minYear + 1}
                max={bounds.maxYear}
                value={Math.max(clampedEnd, bounds.minYear + 1)}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setEndYear(v);
                  if (v <= clampedStart) setStartYear(Math.max(bounds.minYear, v - 1));
                }}
                className="w-20 sm:w-24 accent-teal-700 dark:accent-teal-400 cursor-pointer"
              />
              <span>{clampedEnd}</span>
            </label>
          </div>
        </div>
      )}

      {/* Fixed-height active curve status & touch scrubber bar */}
      <div className="min-h-[52px] px-4 sm:px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        {activeRow ? (
          <>
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: activeRow.eg.color }}
              />
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
                <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {activeRow.eg.group.title}
                </span>
                {activeScrubPoint ? (
                  <span className="text-xs sm:text-sm font-semibold font-mono-num text-teal-700 dark:text-teal-400">
                    {activeScrubPoint.dateStr}：{formatCurrency(activeScrubPoint.cost)} / 天
                  </span>
                ) : (
                  <span className="text-xs text-slate-500 dark:text-slate-400">历史成本曲线</span>
                )}
                <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  净投入 {formatCompactCurrency(activeRow.eg.netCost)} · {formatShortDuration(activeRow.eg.totalDays)}
                </span>
              </div>
            </div>

            {pinnedGroupId && activeRow.points.length >= 2 && (
              <div className="flex items-center gap-2.5 sm:min-w-[250px]">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.5}
                  value={scrubPercent}
                  onChange={(e) => setScrubPercent(Number(e.target.value))}
                  aria-label="拖动查看该系列历史日均成本"
                  className="flex-1 accent-teal-700 dark:accent-teal-400 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setPinnedGroupId(null)}
                  className="min-h-[30px] px-2 inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  取消锁定
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            左侧系列栏随滚动固定 · 悬停轨道查看历史成本走势，点击左侧系列可锁定并用滑块精调
          </p>
        )}
      </div>

      {/* Multi-track DAW scrollable matrix */}
      <div
        ref={wrapRef}
        onPointerLeave={() => {
          setHoverX(null);
          setHoveredGroupId(null);
        }}
        className="overflow-x-auto overflow-y-hidden custom-scrollbar touch-pan-x select-none"
      >
        <div className="min-w-max">
          {/* Header year ruler row */}
          <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/50">
            <div
              style={{ width: `${stickyWidth}px` }}
              className="sticky left-0 z-10 shrink-0 px-4 py-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#12171e] border-r border-slate-200 dark:border-slate-800 shadow-[6px_0_12px_-10px_rgba(15,23,42,0.28)]"
            >
              设备系列 · 当前日均
            </div>
            <div style={{ width: `${trackWidth}px` }} className="shrink-0 h-8">
              <svg width={trackWidth} height={32} viewBox={`0 0 ${trackWidth} 32`} className="block">
                {trackData.yearTicks.map((tick) => (
                  <text
                    key={tick.label}
                    x={tick.x}
                    y={20}
                    textAnchor="middle"
                    fill="currentColor"
                    className="text-slate-400 dark:text-slate-500 font-mono-num"
                    fontSize="11"
                  >
                    {tick.label}
                  </text>
                ))}
              </svg>
            </div>
          </div>

          {/* Series track rows */}
          {trackData.rows.map((row) => {
            const isActive = activeGroupId === row.eg.group.id;
            const isPinned = pinnedGroupId === row.eg.group.id;
            const marker = isActive ? activeScrubPoint : null;

            return (
              <div
                key={row.eg.group.id}
                className={`flex border-b last:border-b-0 border-slate-100 dark:border-slate-800/70 transition-colors ${
                  isActive ? 'bg-teal-50/35 dark:bg-teal-950/15' : ''
                }`}
              >
                {/* Sticky left metadata trigger */}
                <button
                  type="button"
                  onClick={() => togglePin(row.eg.group.id)}
                  style={{ width: `${stickyWidth}px` }}
                  aria-pressed={isPinned}
                  className={`sticky left-0 z-10 shrink-0 px-3.5 sm:px-4 py-2.5 text-left border-r border-slate-200 dark:border-slate-800 shadow-[6px_0_12px_-10px_rgba(15,23,42,0.28)] flex flex-col justify-center gap-0.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${
                    isPinned
                      ? 'bg-teal-50/90 dark:bg-teal-950/40'
                      : 'bg-white dark:bg-[#161B22] hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: row.eg.color }}
                    />
                    <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {row.eg.group.title}
                    </span>
                  </div>
                  <div
                    className="text-xs font-semibold font-mono-num pl-4"
                    style={{ color: row.eg.color }}
                  >
                    {row.eg.dailyCost !== null ? `${formatCurrency(row.eg.dailyCost)} / 天` : '—'}
                  </div>
                  <div className="text-[11px] font-mono-num text-slate-400 dark:text-slate-500 pl-4 truncate">
                    净投入 {formatCompactCurrency(row.eg.netCost)} · {row.eg.group.items.length} 代
                  </div>
                </button>

                {/* Right interactive track canvas */}
                <div
                  style={{ width: `${trackWidth}px`, height: `${rowH}px` }}
                  className="shrink-0 relative"
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'mouse' || pinnedGroupId) return;
                    setHoveredGroupId(row.eg.group.id);
                  }}
                  onPointerMove={(e) => {
                    if (e.pointerType !== 'mouse' || pinnedGroupId) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHoveredGroupId(row.eg.group.id);
                    setHoverX(e.clientX - rect.left);
                  }}
                >
                  <svg
                    width={trackWidth}
                    height={rowH}
                    viewBox={`0 0 ${trackWidth} ${rowH}`}
                    className="block"
                  >
                    {trackData.yearTicks.map((tick) => (
                      <line
                        key={tick.label}
                        x1={tick.x}
                        y1={0}
                        x2={tick.x}
                        y2={rowH}
                        stroke="currentColor"
                        className="text-slate-100 dark:text-slate-800/70"
                        strokeDasharray="2 3"
                      />
                    ))}

                    <line
                      x1={padX}
                      y1={axisY}
                      x2={trackWidth - padX}
                      y2={axisY}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                    />

                    {/* Always-visible soft background cost curve */}
                    {row.areaPath && (
                      <path
                        d={row.areaPath}
                        fill={row.eg.color}
                        fillOpacity={isActive ? 0.22 : 0.09}
                        className="transition-opacity duration-150"
                      />
                    )}
                    {row.linePath && (
                      <path
                        d={row.linePath}
                        fill="none"
                        stroke={row.eg.color}
                        strokeWidth={isActive ? 2.4 : 1.5}
                        strokeOpacity={isActive ? 1 : 0.55}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Crosshair & active marker */}
                    {marker && (
                      <g className="pointer-events-none">
                        <line
                          x1={marker.x}
                          y1={6}
                          x2={marker.x}
                          y2={axisY}
                          stroke={row.eg.color}
                          strokeWidth={1}
                          strokeDasharray="3 3"
                          opacity={0.75}
                        />
                        <circle
                          cx={marker.x}
                          cy={marker.y}
                          r={4.5}
                          fill={row.eg.color}
                          stroke="#ffffff"
                          strokeWidth={2}
                        />
                      </g>
                    )}

                    {/* Clickable item milestone nodes */}
                    {row.nodes.map((node) => {
                      const isSel = selectedItemId === node.item.id;
                      return (
                        <g
                          key={node.item.id}
                          role="button"
                          tabIndex={0}
                          aria-label={`${node.item.name}（${node.item.purchaseDate}）`}
                          className="cursor-pointer focus:outline-none"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectItem(isSel ? null : node.item.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectItem(isSel ? null : node.item.id);
                            }
                          }}
                        >
                          <circle cx={node.x} cy={axisY} r={14} fill="transparent" />
                          <circle
                            cx={node.x}
                            cy={axisY}
                            r={isSel ? 6 : 4.5}
                            fill={row.eg.color}
                            stroke="currentColor"
                            className="text-white dark:text-[#161B22]"
                            strokeWidth={2}
                          />
                          <text
                            x={node.x}
                            y={axisY + 15}
                            textAnchor="middle"
                            fill="currentColor"
                            className={
                              isSel
                                ? 'text-slate-900 dark:text-slate-100 font-semibold'
                                : 'text-slate-500 dark:text-slate-400'
                            }
                            fontSize="10"
                          >
                            {node.shortName}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
