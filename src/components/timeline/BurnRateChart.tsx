import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item, ItemGroup } from '../../types/item';
import { formatCurrency } from '../../utils/cost';
import { DAY_MS, buildYearTicks, parseDateAtMidnight, toUtcDayMs } from '../../utils/date';
import {
  type EnrichedGroup,
  type TimelineBounds,
  buildPortfolioBurnSeries,
  computeBurnCap,
} from './timelineUtils';

export type BurnChartMode = 'stacked' | 'lines';
export type BurnScaleMode = 'sqrt' | 'linear';

interface BurnRateChartProps {
  items: Item[];
  groups: ItemGroup[];
  enrichedGroups: EnrichedGroup[];
  itemsById: Map<string, Item>;
  bounds: TimelineBounds;
  todayStr: string;
  chartMode: BurnChartMode;
  onChartModeChange: (mode: BurnChartMode) => void;
  scaleMode: BurnScaleMode;
  onScaleModeChange: (scale: BurnScaleMode) => void;
  selectedItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
}

export function BurnRateChart({
  items,
  groups,
  enrichedGroups,
  itemsById,
  bounds,
  todayStr,
  chartMode,
  onChartModeChange,
  scaleMode,
  onScaleModeChange,
  selectedItemId,
  onSelectItem,
}: BurnRateChartProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(960);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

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

  const burnSeries = useMemo(
    () => buildPortfolioBurnSeries(items, groups, itemsById, bounds, todayStr),
    [items, groups, itemsById, bounds, todayStr],
  );

  const chart = useMemo(() => {
    const width = Math.max(760, containerWidth - 2);
    const height = 356;
    const padL = 62;
    const padR = 26;
    const padT = 26;
    const padB = 44;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;
    const spanMs = Math.max(DAY_MS, bounds.maxMs - bounds.minMs);
    const toX = (ms: number) => padL + ((ms - bounds.minMs) / spanMs) * innerW;

    const cap = computeBurnCap(burnSeries);
    const toY = (val: number) => {
      const clamped = Math.min(cap, Math.max(0, val));
      const t = scaleMode === 'sqrt' ? Math.sqrt(clamped) / Math.sqrt(cap) : clamped / cap;
      return padT + innerH - t * innerH;
    };

    const yTicks =
      scaleMode === 'sqrt'
        ? [0, Math.round(cap * 0.05), Math.round(cap * 0.15), Math.round(cap * 0.35), Math.round(cap * 0.65), cap]
        : [0, Math.round(cap * 0.2), Math.round(cap * 0.4), Math.round(cap * 0.6), Math.round(cap * 0.8), cap];
    const uniqueYTicks = Array.from(new Set(yTicks)).sort((a, b) => a - b);

    const yearTicks = buildYearTicks(bounds.minDate, bounds.maxDate).map((tick) => ({
      label: tick.label,
      x: toX(toUtcDayMs(tick.date)),
    }));

    const stackedBands: Array<{ id: string; color: string; d: string }> = [];
    const lineSeries: Array<{ id: string; color: string; d: string }> = [];

    if (burnSeries.length >= 2) {
      if (chartMode === 'stacked') {
        const baselines = burnSeries.map(() => 0);
        for (const eg of enrichedGroups) {
          const topPts: string[] = [];
          const botPts: string[] = [];
          burnSeries.forEach((pt, idx) => {
            const x = toX(pt.ms);
            const v0 = baselines[idx];
            const v1 = v0 + (pt.byGroup[eg.group.id] ?? 0);
            baselines[idx] = v1;
            botPts.push(`${x.toFixed(1)} ${toY(v0).toFixed(1)}`);
            topPts.push(`${x.toFixed(1)} ${toY(v1).toFixed(1)}`);
          });
          const d = `M ${topPts[0]} ${topPts.slice(1).map((p) => `L ${p}`).join(' ')} ${botPts.reverse().map((p) => `L ${p}`).join(' ')} Z`;
          stackedBands.push({ id: eg.group.id, color: eg.color, d });
        }
      } else {
        for (const eg of enrichedGroups) {
          const d = burnSeries
            .map(
              (pt, idx) =>
                `${idx === 0 ? 'M' : 'L'} ${toX(pt.ms).toFixed(1)} ${toY(pt.byGroup[eg.group.id] ?? 0).toFixed(1)}`,
            )
            .join(' ');
          lineSeries.push({ id: eg.group.id, color: eg.color, d });
        }
      }
    }

    // Purchase milestone dots along bottom axis
    const purchasePins = items
      .map((item) => {
        const d = parseDateAtMidnight(item.purchaseDate);
        if (!d) return null;
        return { item, x: toX(toUtcDayMs(d)) };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      innerW,
      innerH,
      cap,
      toX,
      toY,
      uniqueYTicks,
      yearTicks,
      stackedBands,
      lineSeries,
      purchasePins,
    };
  }, [burnSeries, enrichedGroups, items, bounds, containerWidth, chartMode, scaleMode]);

  const inspectedPoint =
    activeIndex !== null && burnSeries[activeIndex]
      ? burnSeries[activeIndex]
      : burnSeries[burnSeries.length - 1] ?? null;

  const inspectedX =
    activeIndex !== null && burnSeries[activeIndex]
      ? chart.toX(burnSeries[activeIndex].ms)
      : null;

  const breakdown = useMemo(() => {
    if (!inspectedPoint) return [];
    return enrichedGroups
      .map((eg) => ({ eg, cost: inspectedPoint.byGroup[eg.group.id] ?? 0 }))
      .filter((entry) => entry.cost > 0.005)
      .sort((a, b) => b.cost - a.cost);
  }, [inspectedPoint, enrichedGroups]);

  const updateScanFromClientX = (clientX: number, svgEl: SVGSVGElement) => {
    if (!burnSeries.length) return;
    const rect = svgEl.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / rect.width) * chart.width;
    const t = Math.min(1, Math.max(0, (svgX - chart.padL) / chart.innerW));
    const targetMs = bounds.minMs + t * Math.max(DAY_MS, bounds.maxMs - bounds.minMs);

    let lo = 0;
    let hi = burnSeries.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (burnSeries[mid].ms < targetMs) lo = mid + 1;
      else hi = mid;
    }
    if (
      lo > 0 &&
      Math.abs(burnSeries[lo - 1].ms - targetMs) < Math.abs(burnSeries[lo].ms - targetMs)
    ) {
      lo -= 1;
    }
    setActiveIndex(lo);
  };

  return (
    <div>
      {/* Controls & Series Legend */}
      <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => onChartModeChange('stacked')}
              aria-pressed={chartMode === 'stacked'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                chartMode === 'stacked'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              堆叠总开销
            </button>
            <button
              type="button"
              onClick={() => onChartModeChange('lines')}
              aria-pressed={chartMode === 'lines'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                chartMode === 'lines'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              分系列折线
            </button>
          </div>

          <div className="inline-flex p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => onScaleModeChange('sqrt')}
              aria-pressed={scaleMode === 'sqrt'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                scaleMode === 'sqrt'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              平方根压缩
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
              线性刻度
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          {enrichedGroups.map((eg) => (
            <span key={eg.group.id} className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: eg.color }}
              />
              <span>{eg.group.title}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Stable-height live scan breakdown bar */}
      <div className="min-h-[52px] px-4 sm:px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] flex flex-wrap items-center justify-between gap-2 text-xs">
        {inspectedPoint ? (
          <>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {inspectedPoint.dateStr}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                在用 {inspectedPoint.activeCount} 件
              </span>
              <span className="font-mono-num text-sm font-semibold text-teal-700 dark:text-teal-400">
                合计 {formatCurrency(inspectedPoint.total)} / 天
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
              {breakdown.slice(0, 5).map(({ eg, cost }) => (
                <span key={eg.group.id} className="inline-flex items-center gap-1 font-mono-num">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: eg.color }}
                  />
                  <span>{eg.group.title}</span>
                  <span className="text-slate-500 dark:text-slate-400">{formatCurrency(cost)}</span>
                </span>
              ))}
            </div>
          </>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">移动鼠标或拖动下方滑块扫描历史每日支出水位</span>
        )}
      </div>

      {/* Main Stacked Area / Line Chart */}
      <div
        ref={scrollRef}
        className="overflow-x-auto overflow-y-hidden custom-scrollbar touch-pan-x select-none"
      >
        <svg
          width={chart.width}
          height={chart.height}
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          className="block cursor-crosshair"
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse') return;
            updateScanFromClientX(e.clientX, e.currentTarget);
          }}
          onPointerDown={(e) => {
            updateScanFromClientX(e.clientX, e.currentTarget);
          }}
          onPointerLeave={() => setActiveIndex(null)}
        >
          {/* Y-axis grid */}
          {chart.uniqueYTicks.map((val) => {
            const y = chart.toY(val);
            return (
              <g key={val}>
                <line
                  x1={chart.padL}
                  y1={y}
                  x2={chart.width - chart.padR}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-100 dark:text-slate-800/80"
                />
                <text
                  x={chart.padL - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill="currentColor"
                  className="text-slate-400 dark:text-slate-500 font-mono-num"
                  fontSize="10.5"
                >
                  ¥{val}
                  {val === chart.cap ? '+' : ''}
                </text>
              </g>
            );
          })}

          {/* X-axis year ticks */}
          {chart.yearTicks.map((tick) => (
            <g key={tick.label}>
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

          {/* Stacked Area Bands */}
          {chart.stackedBands.map((band) => (
            <path
              key={band.id}
              d={band.d}
              fill={band.color}
              fillOpacity={0.34}
              stroke={band.color}
              strokeWidth={1.3}
              strokeOpacity={0.85}
            />
          ))}

          {/* Independent Series Lines */}
          {chart.lineSeries.map((line) => (
            <path
              key={line.id}
              d={line.d}
              fill="none"
              stroke={line.color}
              strokeWidth={2}
              strokeLinejoin="round"
              opacity={0.92}
            />
          ))}

          {/* Bottom Axis */}
          <line
            x1={chart.padL}
            y1={chart.padT + chart.innerH}
            x2={chart.width - chart.padR}
            y2={chart.padT + chart.innerH}
            stroke="currentColor"
            className="text-slate-200 dark:text-slate-700"
          />

          {/* Clickable Purchase Milestone Pins */}
          {chart.purchasePins.map(({ item, x }) => {
            const isSel = selectedItemId === item.id;
            return (
              <g
                key={item.id}
                role="button"
                tabIndex={0}
                aria-label={`购入 ${item.name}（${item.purchaseDate}）`}
                className="cursor-pointer focus:outline-none"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectItem(isSel ? null : item.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectItem(isSel ? null : item.id);
                  }
                }}
              >
                <circle cx={x} cy={chart.padT + chart.innerH} r={10} fill="transparent" />
                <circle
                  cx={x}
                  cy={chart.padT + chart.innerH}
                  r={isSel ? 5.5 : 3.5}
                  fill="currentColor"
                  className={
                    isSel
                      ? 'text-teal-600 dark:text-teal-400'
                      : 'text-slate-700 dark:text-slate-300'
                  }
                  opacity={isSel ? 1 : 0.6}
                />
              </g>
            );
          })}

          {/* Crosshair scanline */}
          {inspectedX !== null && (
            <line
              x1={inspectedX}
              y1={chart.padT}
              x2={inspectedX}
              y2={chart.padT + chart.innerH}
              stroke="currentColor"
              className="text-slate-900 dark:text-slate-100 pointer-events-none"
              strokeWidth={1.2}
              strokeDasharray="3 3"
              opacity={0.75}
            />
          )}
        </svg>
      </div>

      {/* Touch-friendly scrubber bar for mobile */}
      {burnSeries.length >= 2 && (
        <div className="md:hidden px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span className="shrink-0">拖动扫描日期</span>
          <input
            type="range"
            min={0}
            max={burnSeries.length - 1}
            value={activeIndex ?? burnSeries.length - 1}
            onChange={(e) => setActiveIndex(Number(e.target.value))}
            aria-label="拖动扫描历史每日开销"
            className="flex-1 accent-teal-700 dark:accent-teal-400"
          />
        </div>
      )}
    </div>
  );
}
