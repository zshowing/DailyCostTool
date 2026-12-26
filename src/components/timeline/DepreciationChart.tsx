import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from '../../types/item';
import {
  STATUS_LABELS,
  calculateItemCost,
  formatCurrency,
} from '../../utils/cost';
import { DAY_MS, formatDate, formatShortDuration, parseDateAtMidnight, toUtcDayMs } from '../../utils/date';
import {
  type EnrichedGroup,
  getLaneColor,
} from './timelineUtils';

export type DepreciationScaleMode = 'log' | 'linear';

interface DepreciationChartProps {
  enrichedGroups: EnrichedGroup[];
  itemsById: Map<string, Item>;
  todayStr: string;
  filterGroupId: string;
  onFilterGroupChange: (groupId: string) => void;
  scaleMode: DepreciationScaleMode;
  onScaleModeChange: (scale: DepreciationScaleMode) => void;
  targetDailyCost: number;
  onTargetDailyCostChange: (val: number) => void;
  selectedItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
}

interface PlottedItem {
  item: Item;
  color: string;
  days: number;
  dailyCost: number;
  numerator: number;
  curveNumerator: number;
  daysNeeded: number;
  remainingDays: number;
  targetDateStr: string;
}

export function DepreciationChart({
  enrichedGroups,
  itemsById,
  todayStr,
  filterGroupId,
  onFilterGroupChange,
  scaleMode,
  onScaleModeChange,
  targetDailyCost,
  onTargetDailyCostChange,
  selectedItemId,
  onSelectItem,
}: DepreciationChartProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(960);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const update = () => {
      if (node.clientWidth > 0) setContainerWidth(node.clientWidth);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Reset group filter if that group was deleted
  useEffect(() => {
    if (filterGroupId !== 'all' && !enrichedGroups.some((g) => g.group.id === filterGroupId)) {
      onFilterGroupChange('all');
    }
  }, [filterGroupId, enrichedGroups, onFilterGroupChange]);

  const plotted = useMemo<PlottedItem[]>(() => {
    const todayDate = parseDateAtMidnight(todayStr);
    const todayMs = todayDate ? toUtcDayMs(todayDate) : Date.now();

    const sourceList: Array<{ item: Item; color: string }> =
      filterGroupId === 'all'
        ? enrichedGroups.flatMap((eg) =>
            eg.group.items.slice(0, 2).map((item) => ({ item, color: eg.color })),
          )
        : enrichedGroups
            .filter((eg) => eg.group.id === filterGroupId)
            .flatMap((eg) =>
              eg.chronological.map((item, idx) => ({ item, color: getLaneColor(idx) })),
            );

    const results: PlottedItem[] = [];
    for (const { item, color } of sourceList) {
      const calc = calculateItemCost(item, itemsById, todayStr);
      if (!calc.ok) continue;
      const numerator = Math.max(0, calc.netCost);
      const curveNumerator = Math.max(0, item.status === 'sold' ? calc.adjustedPurchasePrice : calc.netCost);
      const daysNeeded =
        numerator <= 0 ? 1 : Math.max(1, Math.ceil(numerator / Math.max(0.1, targetDailyCost)));
      const remainingDays = item.status === 'active' ? Math.max(0, daysNeeded - calc.days) : 0;
      const targetDateStr = formatDate(new Date(todayMs + remainingDays * DAY_MS));
      results.push({
        item,
        color,
        days: calc.days,
        dailyCost: calc.dailyCost,
        numerator,
        curveNumerator,
        daysNeeded,
        remainingDays,
        targetDateStr,
      });
    }
    return results;
  }, [enrichedGroups, filterGroupId, itemsById, todayStr, targetDailyCost]);

  const chart = useMemo(() => {
    const width = Math.max(760, containerWidth - 2);
    const height = 356;
    const padL = 62;
    const padR = 128;
    const padT = 26;
    const padB = 46;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const maxDays = Math.max(365, ...plotted.map((p) => p.days));
    const toX = (day: number) => padL + (Math.min(maxDays, Math.max(0, day)) / maxDays) * innerW;

    const minC = 0.5;
    const maxObserved = Math.max(
      30,
      targetDailyCost * 1.4,
      ...plotted.map((p) => Math.min(120, Math.max(1, p.dailyCost * 2.5))),
    );
    const maxC = Math.min(120, Math.ceil(maxObserved / 10) * 10);

    const toY = (cost: number) => {
      const clamped = Math.min(maxC, Math.max(minC, cost));
      const t =
        scaleMode === 'log'
          ? (Math.log(clamped) - Math.log(minC)) / (Math.log(maxC) - Math.log(minC))
          : (clamped - minC) / (maxC - minC);
      return padT + innerH - t * innerH;
    };

    const yTicks =
      scaleMode === 'log'
        ? [0.5, 1, 2, 5, 10, 20, 50, 100].filter((v) => v <= maxC)
        : [1, Math.round(maxC * 0.2), Math.round(maxC * 0.4), Math.round(maxC * 0.6), Math.round(maxC * 0.8), maxC];

    const dayStep = maxDays > 2200 ? 365 : maxDays > 900 ? 365 : 180;
    const xTicks: Array<{ day: number; x: number; label: string }> = [];
    for (let d = 0; d <= maxDays; d += dayStep) {
      xTicks.push({
        day: d,
        x: toX(d),
        label: d === 0 ? '第 1 天' : d % 365 === 0 ? `${d / 365} 年` : `${d} 天`,
      });
    }

    const curves = plotted.map((p) => {
      const steps = 52;
      const segs: string[] = [];
      for (let s = 0; s <= steps; s += 1) {
        const day = Math.max(1, Math.round(1 + (s / steps) * Math.max(0, p.days - 1)));
        const cost = p.curveNumerator / day;
        segs.push(`${s === 0 ? 'M' : 'L'} ${toX(day).toFixed(1)} ${toY(cost).toFixed(1)}`);
      }
      const endX = toX(p.days);
      const endY = toY(Math.max(minC, p.dailyCost));
      const crossX =
        p.daysNeeded >= 1 && p.daysNeeded <= p.days ? toX(p.daysNeeded) : null;
      return {
        ...p,
        d: segs.join(' '),
        endX,
        endY,
        crossX,
      };
    });

    const targetY = toY(targetDailyCost);

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      innerW,
      innerH,
      toY,
      yTicks,
      xTicks,
      curves,
      targetY,
    };
  }, [plotted, containerWidth, scaleMode, targetDailyCost]);

  const multiItemGroups = useMemo(
    () => enrichedGroups.filter((eg) => eg.group.items.length > 1),
    [enrichedGroups],
  );

  const activeCountdownItems = useMemo(
    () => plotted.filter((p) => p.item.status === 'active'),
    [plotted],
  );

  const hoveredEntry = hoveredItemId
    ? plotted.find((p) => p.item.id === hoveredItemId) ?? null
    : null;

  return (
    <div>
      {/* Filter & Target Line Controls */}
      <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onFilterGroupChange('all')}
            aria-pressed={filterGroupId === 'all'}
            className={`min-h-[32px] px-2.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              filterGroupId === 'all'
                ? 'border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            各系列最新 2 代
          </button>
          {multiItemGroups.map((eg) => {
            const active = filterGroupId === eg.group.id;
            return (
              <button
                key={eg.group.id}
                type="button"
                onClick={() => onFilterGroupChange(eg.group.id)}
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
                <span>{eg.group.title} 历代</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-mono-num text-slate-700 dark:text-slate-200">
            <span className="text-rose-600 dark:text-rose-400 font-semibold">目标线</span>
            <input
              type="range"
              min={1}
              max={20}
              step={0.5}
              value={targetDailyCost}
              onChange={(e) => onTargetDailyCostChange(Number(e.target.value))}
              className="w-24 sm:w-28 accent-rose-600 cursor-pointer"
            />
            <span className="font-semibold w-14">¥{targetDailyCost}/天</span>
          </label>

          <div className="inline-flex p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => onScaleModeChange('log')}
              aria-pressed={scaleMode === 'log'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                scaleMode === 'log'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              对数 Y 轴
            </button>
            <button
              type="button"
              onClick={() => onScaleModeChange('linear')}
              aria-pressed={scaleMode === 'linear'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                scaleMode === 'linear'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              线性 Y 轴
            </button>
          </div>
        </div>
      </div>

      {/* Stable-height hover readout */}
      <div className="min-h-[44px] px-4 sm:px-5 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] flex items-center justify-between gap-2 text-xs">
        {hoveredEntry ? (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: hoveredEntry.color }}
            />
            <strong className="text-slate-900 dark:text-slate-100">{hoveredEntry.item.name}</strong>
            <span className="text-slate-500 dark:text-slate-400">
              {STATUS_LABELS[hoveredEntry.item.status]}
            </span>
            <span className="font-mono-num text-slate-600 dark:text-slate-300">
              服役 {formatShortDuration(hoveredEntry.days)} · 最终/当前{' '}
              <strong className="text-teal-700 dark:text-teal-400">
                {formatCurrency(hoveredEntry.dailyCost)}/天
              </strong>
            </span>
          </div>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">
            横轴对齐“买入第 1 天” · 拖动红色目标线查看每件物品达标天数与在用倒计时，点击终点可编辑
          </span>
        )}
      </div>

      {/* Curves SVG */}
      <div
        ref={scrollRef}
        className="overflow-x-auto overflow-y-hidden custom-scrollbar touch-pan-x select-none"
      >
        <svg
          width={chart.width}
          height={chart.height}
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          className="block"
        >
          {/* Y-axis grid */}
          {chart.yTicks.map((val) => {
            const yPos = chart.toY(val);
            return (
              <g key={val}>
                <line
                  x1={chart.padL}
                  y1={yPos}
                  x2={chart.width - chart.padR}
                  y2={yPos}
                  stroke="currentColor"
                  className="text-slate-100 dark:text-slate-800/80"
                />
                <text
                  x={chart.padL - 10}
                  y={yPos + 4}
                  textAnchor="end"
                  fill="currentColor"
                  className="text-slate-400 dark:text-slate-500 font-mono-num"
                  fontSize="10.5"
                >
                  ¥{val}
                </text>
              </g>
            );
          })}

          {/* X-axis duration ticks */}
          {chart.xTicks.map((tick) => (
            <g key={tick.day}>
              <line
                x1={tick.x}
                y1={chart.padT}
                x2={tick.x}
                y2={chart.padT + chart.innerH}
                stroke="currentColor"
                className="text-slate-100 dark:text-slate-800/80"
                strokeDasharray="3 3"
              />
              <text
                x={tick.x}
                y={chart.height - 14}
                textAnchor="middle"
                fill="currentColor"
                className="text-slate-400 dark:text-slate-500 font-mono-num"
                fontSize="11"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Target daily cost horizontal line */}
          <line
            x1={chart.padL}
            y1={chart.targetY}
            x2={chart.width - chart.padR}
            y2={chart.targetY}
            stroke="#e11d48"
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
          <rect
            x={chart.width - chart.padR + 6}
            y={chart.targetY - 10}
            width={110}
            height={20}
            rx={10}
            fill="#e11d48"
          />
          <text
            x={chart.width - chart.padR + 61}
            y={chart.targetY + 3.5}
            textAnchor="middle"
            fill="#ffffff"
            fontSize="10.5"
            fontWeight={600}
            className="font-mono-num"
          >
            目标 ¥{targetDailyCost}/天
          </text>

          {/* Plotted Depreciation Curves */}
          {chart.curves.map((curve) => {
            const isActive = curve.item.status === 'active';
            const isHovered = hoveredItemId === curve.item.id;
            const isSelected = selectedItemId === curve.item.id;
            const isDimmed = hoveredItemId !== null && !isHovered;

            return (
              <g
                key={curve.item.id}
                role="button"
                tabIndex={0}
                aria-label={`${curve.item.name}，服役 ${curve.days} 天，日均 ${formatCurrency(curve.dailyCost)}`}
                className="cursor-pointer focus:outline-none"
                onClick={() => onSelectItem(isSelected ? null : curve.item.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectItem(isSelected ? null : curve.item.id);
                  }
                }}
                onPointerEnter={() => setHoveredItemId(curve.item.id)}
                onPointerLeave={() =>
                  setHoveredItemId((prev) => (prev === curve.item.id ? null : prev))
                }
              >
                <path
                  d={curve.d}
                  fill="none"
                  stroke={curve.color}
                  strokeWidth={isHovered || isSelected ? 3 : isActive ? 2.3 : 1.6}
                  strokeLinecap="round"
                  opacity={isDimmed ? 0.18 : isActive || isHovered || isSelected ? 0.96 : 0.62}
                  className="transition-opacity duration-150"
                />

                {/* Crossing marker with target line */}
                {curve.crossX !== null && (
                  <circle
                    cx={curve.crossX}
                    cy={chart.targetY}
                    r={3.5}
                    fill="#e11d48"
                    stroke="currentColor"
                    className="text-white dark:text-[#161B22]"
                    strokeWidth={1.5}
                    opacity={isDimmed ? 0.2 : 1}
                  />
                )}

                {/* Endpoint dot & label */}
                <circle cx={curve.endX} cy={curve.endY} r={12} fill="transparent" />
                <circle
                  cx={curve.endX}
                  cy={curve.endY}
                  r={isHovered || isSelected ? 6 : isActive ? 5 : 4}
                  fill={curve.color}
                  stroke="currentColor"
                  className="text-white dark:text-[#161B22]"
                  strokeWidth={2}
                  opacity={isDimmed ? 0.25 : 1}
                />
                <text
                  x={curve.endX + 8}
                  y={curve.endY + 3.5}
                  fill={curve.color}
                  fontSize="10.5"
                  fontWeight={isHovered || isSelected ? 700 : 600}
                  opacity={isDimmed ? 0.25 : 1}
                >
                  {curve.item.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Active Items Target Countdown Strip */}
      {activeCountdownItems.length > 0 && (
        <div className="px-4 sm:px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
            在用设备达成 ¥{targetDailyCost}/天 倒计时
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {activeCountdownItems.map((entry) => {
              const reached = entry.remainingDays === 0;
              const isSelected = selectedItemId === entry.item.id;
              return (
                <button
                  key={entry.item.id}
                  type="button"
                  onClick={() => onSelectItem(isSelected ? null : entry.item.id)}
                  className={`text-left p-3 rounded-xl border bg-white dark:bg-[#161B22] transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-teal-600 dark:border-teal-400 ring-1 ring-teal-600/30'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: entry.color }}
                      />
                      <span className="truncate">{entry.item.name}</span>
                    </span>
                    <span
                      className={`text-xs font-semibold font-mono-num shrink-0 ${
                        reached
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatCurrency(entry.dailyCost)}/天
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    {reached ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                        已达标（第 {entry.daysNeeded} 天已回本）
                      </span>
                    ) : (
                      <span>
                        还需 <strong className="text-slate-700 dark:text-slate-200">{entry.remainingDays} 天</strong>（预计 {entry.targetDateStr}）
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
