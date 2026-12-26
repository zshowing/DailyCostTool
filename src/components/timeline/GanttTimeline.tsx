import { ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from '../../types/item';
import {
  STATUS_LABELS,
  calculateItemCost,
  formatCompactCurrency,
  formatCurrency,
} from '../../utils/cost';
import { DAY_MS, buildYearTicks, formatShortDuration, toUtcDayMs } from '../../utils/date';
import {
  type EnrichedGroup,
  type TimelineBounds,
  getHeatColor,
  getItemSpanMs,
  getShortItemName,
} from './timelineUtils';

export type GanttColorMode = 'series' | 'heat';

interface GanttTimelineProps {
  enrichedGroups: EnrichedGroup[];
  bounds: TimelineBounds;
  itemsById: Map<string, Item>;
  todayStr: string;
  colorMode: GanttColorMode;
  onColorModeChange: (mode: GanttColorMode) => void;
  selectedItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
}

const ZOOM_STEPS = [0.75, 1, 1.4, 2];

interface HoveredCapsuleInfo {
  item: Item;
  x: number;
  y: number;
}

export function GanttTimeline({
  enrichedGroups,
  bounds,
  itemsById,
  todayStr,
  colorMode,
  onColorModeChange,
  selectedItemId,
  onSelectItem,
}: GanttTimelineProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(960);
  const [zoomIndex, setZoomIndex] = useState(1);
  const [hovered, setHovered] = useState<HoveredCapsuleInfo | null>(null);

  const zoomFactor = ZOOM_STEPS[zoomIndex] ?? 1;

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

  const layout = useMemo(() => {
    const leftPad = containerWidth < 640 ? 116 : 154;
    const rightPad = containerWidth < 640 ? 92 : 114;
    const baseAxisW = Math.max(
      560,
      Math.min(1360, Math.max(containerWidth - leftPad - rightPad - 12, bounds.totalDays * 0.42)),
    );
    const axisW = Math.round(baseAxisW * zoomFactor);
    const canvasWidth = Math.max(containerWidth - 2, leftPad + axisW + rightPad);
    const spanMs = Math.max(DAY_MS, bounds.maxMs - bounds.minMs);
    const toX = (ms: number) => leftPad + ((ms - bounds.minMs) / spanMs) * axisW;

    const topPad = 46;
    let curY = topPad;

    const lanes = enrichedGroups.map((eg) => {
      const subEnds: number[] = [];
      const placed = eg.chronological
        .map((item) => {
          const span = getItemSpanMs(item, todayStr);
          if (!span) return null;
          const calc = calculateItemCost(item, itemsById, todayStr);
          let sub = 0;
          while (sub < subEnds.length && span.startMs < subEnds[sub] - 2 * DAY_MS) {
            sub += 1;
          }
          subEnds[sub] = span.endMs;
          return { item, span, calc, sub };
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      const rows = Math.max(1, subEnds.length);
      const laneH = rows === 1 ? 66 : 66 + (rows - 1) * 34;
      const y0 = curY;
      curY += laneH;

      const positioned = placed.map((entry) => {
        const x1 = toX(entry.span.startMs);
        const x2 = Math.max(x1 + 14, toX(entry.span.endMs));
        const cy = y0 + 28 + entry.sub * 32;
        return { ...entry, x1, x2, cy };
      });

      const posById = new Map(positioned.map((p) => [p.item.id, p]));
      const connectors: Array<{ id: string; d: string }> = [];
      for (const p of positioned) {
        if (!p.item.replacementOfId) continue;
        const prev = posById.get(p.item.replacementOfId);
        if (!prev) continue;
        const midX = (prev.x2 + p.x1) / 2;
        connectors.push({
          id: `${prev.item.id}-${p.item.id}`,
          d: `M ${prev.x2.toFixed(1)} ${prev.cy.toFixed(1)} C ${midX.toFixed(1)} ${prev.cy.toFixed(1)} ${midX.toFixed(1)} ${p.cy.toFixed(1)} ${p.x1.toFixed(1)} ${p.cy.toFixed(1)}`,
        });
      }

      return {
        eg,
        y0,
        laneH,
        midY: y0 + laneH / 2,
        positioned,
        connectors,
      };
    });

    const canvasHeight = curY + 38;
    const yearTicks = buildYearTicks(bounds.minDate, bounds.maxDate).map((tick) => ({
      label: tick.label,
      x: toX(toUtcDayMs(tick.date)),
    }));
    const todayX = toX(bounds.maxMs);

    return {
      leftPad,
      rightPad,
      axisW,
      canvasWidth,
      canvasHeight,
      lanes,
      yearTicks,
      todayX,
    };
  }, [enrichedGroups, bounds, itemsById, todayStr, containerWidth, zoomFactor]);

  const hoveredCalc = hovered ? calculateItemCost(hovered.item, itemsById, todayStr) : null;

  return (
    <div>
      {/* Sub-toolbar: Color mode + Legend + Zoom */}
      <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="胶囊配色模式"
            className="inline-flex p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80"
          >
            <button
              type="button"
              onClick={() => onColorModeChange('series')}
              aria-pressed={colorMode === 'series'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                colorMode === 'series'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              按系列配色
            </button>
            <button
              type="button"
              onClick={() => onColorModeChange('heat')}
              aria-pressed={colorMode === 'heat'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                colorMode === 'heat'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              性价比色温
            </button>
          </div>

          {colorMode === 'heat' ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" />
                ≤¥2.5/天
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0d9488]" />
                ¥2.5~5.5
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]" />
                ¥5.5~11
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#e11d48]" />
                &gt;¥11/天
              </span>
            </div>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
              脉冲白点 = 使用中 · 虚线收口 = 已退役 · 重叠持有期自动错层展示
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setZoomIndex((z) => Math.max(0, z - 1))}
            disabled={zoomIndex === 0}
            aria-label="缩小时间线"
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoomIndex(1)}
            className="min-h-[34px] px-2 text-xs font-mono-num text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 rounded-md cursor-pointer"
            title="重置缩放"
          >
            {Math.round(zoomFactor * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoomIndex((z) => Math.min(ZOOM_STEPS.length - 1, z + 1))}
            disabled={zoomIndex === ZOOM_STEPS.length - 1}
            aria-label="放大时间线"
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Gantt SVG Canvas */}
      <div
        ref={scrollRef}
        onPointerLeave={() => setHovered(null)}
        className="overflow-x-auto overflow-y-hidden custom-scrollbar touch-pan-x select-none relative"
      >
        <div
          className="relative"
          style={{ width: `${layout.canvasWidth}px`, height: `${layout.canvasHeight}px` }}
        >
          <svg
            width={layout.canvasWidth}
            height={layout.canvasHeight}
            viewBox={`0 0 ${layout.canvasWidth} ${layout.canvasHeight}`}
            className="block"
          >
            {/* Year guide grid */}
            {layout.yearTicks.map((tick) => (
              <g key={tick.label}>
                <line
                  x1={tick.x}
                  y1={28}
                  x2={tick.x}
                  y2={layout.canvasHeight - 26}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeDasharray="3 3"
                />
                <text
                  x={tick.x}
                  y={layout.canvasHeight - 8}
                  textAnchor="middle"
                  fill="currentColor"
                  className="text-slate-400 dark:text-slate-500 font-mono-num"
                  fontSize="11"
                >
                  {tick.label}
                </text>
              </g>
            ))}

            {/* Right end reference line */}
            <line
              x1={layout.todayX}
              y1={24}
              x2={layout.todayX}
              y2={layout.canvasHeight - 26}
              stroke="currentColor"
              className="text-teal-600 dark:text-teal-400"
              strokeWidth={1.4}
              strokeDasharray="4 3"
              opacity={0.6}
            />
            <text
              x={layout.todayX}
              y={17}
              textAnchor="middle"
              fill="currentColor"
              className="text-teal-700 dark:text-teal-400 font-mono-num"
              fontSize="10.5"
              fontWeight={600}
            >
              {bounds.maxDateStr === todayStr ? `今天 ${todayStr}` : bounds.maxDateStr}
            </text>

            {/* Lanes & Capsules */}
            {layout.lanes.map((lane) => (
              <g key={lane.eg.group.id}>
                <line
                  x1={16}
                  y1={lane.y0 + lane.laneH}
                  x2={layout.canvasWidth - 16}
                  y2={lane.y0 + lane.laneH}
                  stroke="currentColor"
                  className="text-slate-100 dark:text-slate-800/70"
                />

                {/* Left lane title & metadata */}
                <text
                  x={layout.leftPad - 14}
                  y={lane.midY - 3}
                  textAnchor="end"
                  fill="currentColor"
                  className="text-slate-900 dark:text-slate-100"
                  fontSize="12.5"
                  fontWeight={600}
                >
                  {lane.eg.group.title}
                </text>
                <text
                  x={layout.leftPad - 14}
                  y={lane.midY + 13}
                  textAnchor="end"
                  fill="currentColor"
                  className="text-slate-400 dark:text-slate-500 font-mono-num"
                  fontSize="10.5"
                >
                  {lane.eg.group.items.length} 代 · {formatShortDuration(lane.eg.totalDays)}
                </text>

                {/* Right group daily cost */}
                {lane.eg.dailyCost !== null && (
                  <text
                    x={layout.leftPad + layout.axisW + 14}
                    y={lane.midY + 4}
                    textAnchor="start"
                    fill={lane.eg.color}
                    className="font-mono-num"
                    fontSize="11.5"
                    fontWeight={600}
                  >
                    {formatCurrency(lane.eg.dailyCost)}/天
                  </text>
                )}

                {/* Replacement S-connectors */}
                {lane.connectors.map((conn) => (
                  <path
                    key={conn.id}
                    d={conn.d}
                    fill="none"
                    stroke="currentColor"
                    className="text-slate-400 dark:text-slate-600"
                    strokeWidth={1.3}
                    strokeDasharray="2.5 2.5"
                    opacity={0.75}
                  />
                ))}

                {/* Lifespan capsules */}
                {lane.positioned.map(({ item, calc, x1, x2, cy }) => {
                  const w = x2 - x1;
                  const h = 24;
                  const fill =
                    colorMode === 'heat' && calc.ok ? getHeatColor(calc.dailyCost) : lane.eg.color;
                  const isSelected = selectedItemId === item.id;
                  const fillOpacity =
                    item.status === 'retired' ? 0.56 : item.status === 'sold' ? 0.85 : 1;
                  const shortName = getShortItemName(item.name, lane.eg.group.title);
                  const insideLabel = w >= 124 ? item.name : shortName;
                  const labelFitsInside = w >= 66;

                  return (
                    <g
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`${item.name}（${STATUS_LABELS[item.status]}，${item.purchaseDate}）`}
                      className="cursor-pointer focus:outline-none group/cap"
                      onClick={() => onSelectItem(isSelected ? null : item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectItem(isSelected ? null : item.id);
                        }
                      }}
                      onPointerEnter={() =>
                        setHovered({ item, x: (x1 + x2) / 2, y: cy })
                      }
                      onPointerMove={(e) => {
                        if (e.pointerType !== 'mouse' || !scrollRef.current) return;
                        const rect = scrollRef.current.getBoundingClientRect();
                        const px = e.clientX - rect.left + scrollRef.current.scrollLeft;
                        setHovered({ item, x: px, y: cy });
                      }}
                      onPointerLeave={() =>
                        setHovered((prev) => (prev?.item.id === item.id ? null : prev))
                      }
                    >
                      {isSelected && (
                        <rect
                          x={x1 - 3}
                          y={cy - h / 2 - 3}
                          width={w + 6}
                          height={h + 6}
                          rx={15}
                          fill="none"
                          stroke="currentColor"
                          className="text-slate-900 dark:text-slate-100"
                          strokeWidth={2}
                        />
                      )}

                      <rect
                        x={x1}
                        y={cy - h / 2}
                        width={w}
                        height={h}
                        rx={12}
                        fill={fill}
                        fillOpacity={fillOpacity}
                        stroke={item.status === 'retired' ? fill : 'none'}
                        strokeDasharray={item.status === 'retired' ? '4 3' : undefined}
                        strokeWidth={item.status === 'retired' ? 1.5 : 0}
                        className="transition-opacity duration-150 group-hover/cap:opacity-95"
                      />

                      {labelFitsInside ? (
                        <text
                          x={x1 + 10}
                          y={cy + 4}
                          fill="#ffffff"
                          fontSize="11"
                          fontWeight={600}
                          className="pointer-events-none"
                        >
                          {insideLabel}
                        </text>
                      ) : (
                        <text
                          x={x1 + w / 2}
                          y={cy - 16}
                          textAnchor="middle"
                          fill="currentColor"
                          className="text-slate-500 dark:text-slate-400 pointer-events-none"
                          fontSize="10"
                          fontWeight={600}
                        >
                          {shortName}
                        </text>
                      )}

                      {item.status === 'active' && (
                        <>
                          <circle cx={x2 - 8} cy={cy} r={3.8} fill="#ffffff" />
                          <circle
                            cx={x2 - 8}
                            cy={cy}
                            r={4.2}
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth={1.5}
                            className="animate-pulse-ring pointer-events-none"
                          />
                        </>
                      )}

                      {item.status === 'sold' && item.soldPrice !== null && w >= 145 && (
                        <text
                          x={x2 - 9}
                          y={cy + 3.5}
                          textAnchor="end"
                          fill="rgba(255,255,255,0.88)"
                          fontSize="10"
                          className="font-mono-num pointer-events-none"
                        >
                          回血{formatCompactCurrency(item.soldPrice)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            ))}
          </svg>

          {/* Edge-clamped hover tooltip */}
          {hovered && hoveredCalc && (() => {
            const flipBelow = hovered.y < 64;
            const clampedX = Math.min(Math.max(hovered.x, 128), layout.canvasWidth - 128);
            return (
              <div
                className={`absolute z-20 pointer-events-none px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs shadow-lg whitespace-nowrap -translate-x-1/2 ${
                  flipBelow ? '' : '-translate-y-full'
                }`}
                style={{
                  left: `${clampedX}px`,
                  top: `${flipBelow ? hovered.y + 18 : hovered.y - 18}px`,
                }}
              >
                <div className="font-semibold flex items-center gap-2">
                  <span>{hovered.item.name}</span>
                  <span className="opacity-70 font-normal">
                    {STATUS_LABELS[hovered.item.status]}
                  </span>
                </div>
                {hoveredCalc.ok ? (
                  <div className="mt-0.5 font-mono-num text-[11px] opacity-85">
                    {hoveredCalc.details} · {formatShortDuration(hoveredCalc.days)} ·{' '}
                    <span className="font-semibold text-teal-300 dark:text-teal-700 opacity-100">
                      {formatCurrency(hoveredCalc.dailyCost)}/天
                    </span>
                  </div>
                ) : (
                  <div className="mt-0.5 text-[11px] text-rose-300 dark:text-rose-600">
                    {hoveredCalc.message}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
