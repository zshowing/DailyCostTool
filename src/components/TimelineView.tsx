import {
  Activity,
  BarChart3,
  Database,
  GitCommitHorizontal,
  Layers,
  Pencil,
  Plus,
  TrendingDown,
  X,
} from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react';
import type { Item, ItemGroup } from '../types/item';
import {
  STATUS_LABELS,
  calculateItemCost,
  formatCompactCurrency,
  formatCurrency,
} from '../utils/cost';
import { formatShortDuration } from '../utils/date';
import type { TimelineExportPayload } from '../utils/timelineExport';
import {
  type BurnChartMode,
  BurnRateChart,
  type BurnScaleMode,
} from './timeline/BurnRateChart';
import {
  DepreciationChart,
  type DepreciationScaleMode,
} from './timeline/DepreciationChart';
import { type GanttColorMode, GanttTimeline } from './timeline/GanttTimeline';
import { MetroChronicle, type MetroSortOrder } from './timeline/MetroChronicle';
import { MultiTrackTimeline } from './timeline/MultiTrackTimeline';
import {
  type TimelineVisualMode,
  buildEnrichedGroups,
  computeTimelineBounds,
  loadTimelineVisualMode,
  saveTimelineVisualMode,
} from './timeline/timelineUtils';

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

const MODE_OPTIONS: Array<{
  id: TimelineVisualMode;
  label: string;
  shortLabel: string;
  icon: typeof BarChart3;
}> = [
  { id: 'gantt', label: '服役胶囊甘特', shortLabel: '胶囊甘特', icon: BarChart3 },
  { id: 'tracks', label: '多轨成本曲线', shortLabel: '多轨曲线', icon: Layers },
  { id: 'burn', label: '全局日均山脉', shortLabel: '日均山脉', icon: Activity },
  { id: 'depreciation', label: '回本衰减横评', shortLabel: '回本横评', icon: TrendingDown },
  { id: 'metro', label: '竖版地铁编年史', shortLabel: '地铁编年史', icon: GitCommitHorizontal },
];

export const TimelineView = forwardRef<TimelineViewHandle, TimelineViewProps>(
  function TimelineView(
    { groups, items, itemsById, todayStr, onEditItem, onOpenAdd, onLoadSample },
    ref,
  ) {
    const [visualMode, setVisualMode] = useState<TimelineVisualMode>(() =>
      loadTimelineVisualMode(),
    );
    const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

    // Lifted per-mode display options so PNG/SVG export reflects exact user settings
    const [ganttColorMode, setGanttColorMode] = useState<GanttColorMode>('series');
    const [burnChartMode, setBurnChartMode] = useState<BurnChartMode>('stacked');
    const [burnScaleMode, setBurnScaleMode] = useState<BurnScaleMode>('sqrt');
    const [deprFilterGroupId, setDeprFilterGroupId] = useState<string>('all');
    const [deprScaleMode, setDeprScaleMode] = useState<DepreciationScaleMode>('log');
    const [deprTargetCost, setDeprTargetCost] = useState<number>(5);
    const [metroOrder, setMetroOrder] = useState<MetroSortOrder>('desc');
    const [metroFilterGroupId, setMetroFilterGroupId] = useState<string | null>(null);

    const handleChangeMode = (mode: TimelineVisualMode) => {
      setVisualMode(mode);
      saveTimelineVisualMode(mode);
    };

    useEffect(() => {
      if (selectedItemId && !itemsById.has(selectedItemId)) {
        setSelectedItemId(null);
      }
      if (metroFilterGroupId && !groups.some((g) => g.id === metroFilterGroupId)) {
        setMetroFilterGroupId(null);
      }
    }, [itemsById, groups, selectedItemId, metroFilterGroupId]);

    const bounds = useMemo(
      () => computeTimelineBounds(items, todayStr),
      [items, todayStr],
    );
    const enrichedGroups = useMemo(
      () => buildEnrichedGroups(groups, todayStr),
      [groups, todayStr],
    );

    useImperativeHandle(
      ref,
      () => ({
        getExportPayload: (isDark: boolean): TimelineExportPayload | null => {
          if (!bounds || !enrichedGroups.length) return null;
          if (visualMode === 'gantt') {
            return {
              mode: 'gantt',
              enrichedGroups,
              bounds,
              itemsById,
              todayStr,
              colorMode: ganttColorMode,
              isDark,
            };
          }
          if (visualMode === 'tracks') {
            return {
              mode: 'tracks',
              enrichedGroups,
              bounds,
              todayStr,
              isDark,
            };
          }
          if (visualMode === 'burn') {
            return {
              mode: 'burn',
              items,
              groups,
              enrichedGroups,
              itemsById,
              bounds,
              todayStr,
              chartMode: burnChartMode,
              scaleMode: burnScaleMode,
              isDark,
            };
          }
          if (visualMode === 'depreciation') {
            return {
              mode: 'depreciation',
              enrichedGroups,
              itemsById,
              todayStr,
              filterGroupId: deprFilterGroupId,
              scaleMode: deprScaleMode,
              targetDailyCost: deprTargetCost,
              isDark,
            };
          }
          return {
            mode: 'metro',
            items,
            enrichedGroups,
            itemsById,
            todayStr,
            order: metroOrder,
            filterGroupId: metroFilterGroupId,
            isDark,
          };
        },
      }),
      [
        bounds,
        enrichedGroups,
        visualMode,
        items,
        groups,
        itemsById,
        todayStr,
        ganttColorMode,
        burnChartMode,
        burnScaleMode,
        deprFilterGroupId,
        deprScaleMode,
        deprTargetCost,
        metroOrder,
        metroFilterGroupId,
      ],
    );

    const selectedItem = selectedItemId ? itemsById.get(selectedItemId) ?? null : null;
    const selectedItemCalc = selectedItem
      ? calculateItemCost(selectedItem, itemsById, todayStr)
      : null;

    if (!items.length || !bounds || !enrichedGroups.length) {
      return (
        <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl px-6 py-14 text-center">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            暂无可展示的时间线
          </h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            添加物品并设置接替关系后，即可查看服役甘特、多轨成本曲线、全局日均山脉与换代编年史。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenAdd}
              className="min-h-[44px] px-5 inline-flex items-center gap-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors cursor-pointer"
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
        {/* 5-Mode Visual Presentation Switcher */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 overflow-x-auto custom-scrollbar">
          <div
            role="tablist"
            aria-label="时间线视觉模式"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 shrink-0"
          >
            {MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = visualMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleChangeMode(opt.id)}
                  className={`min-h-[34px] px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  <span className="hidden sm:inline">{opt.label}</span>
                  <span className="sm:hidden">{opt.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <span className="hidden lg:inline text-[11px] font-mono-num text-slate-400 dark:text-slate-500 shrink-0">
            {bounds.minDateStr} ~ {bounds.maxDateStr}
          </span>
        </div>

        {/* Active Visualization Panel */}
        {visualMode === 'gantt' && (
          <GanttTimeline
            enrichedGroups={enrichedGroups}
            bounds={bounds}
            itemsById={itemsById}
            todayStr={todayStr}
            colorMode={ganttColorMode}
            onColorModeChange={setGanttColorMode}
            selectedItemId={selectedItemId}
            onSelectItem={setSelectedItemId}
          />
        )}

        {visualMode === 'tracks' && (
          <MultiTrackTimeline
            enrichedGroups={enrichedGroups}
            bounds={bounds}
            todayStr={todayStr}
            selectedItemId={selectedItemId}
            onSelectItem={setSelectedItemId}
          />
        )}

        {visualMode === 'burn' && (
          <BurnRateChart
            items={items}
            groups={groups}
            enrichedGroups={enrichedGroups}
            itemsById={itemsById}
            bounds={bounds}
            todayStr={todayStr}
            chartMode={burnChartMode}
            onChartModeChange={setBurnChartMode}
            scaleMode={burnScaleMode}
            onScaleModeChange={setBurnScaleMode}
            selectedItemId={selectedItemId}
            onSelectItem={setSelectedItemId}
          />
        )}

        {visualMode === 'depreciation' && (
          <DepreciationChart
            enrichedGroups={enrichedGroups}
            itemsById={itemsById}
            todayStr={todayStr}
            filterGroupId={deprFilterGroupId}
            onFilterGroupChange={setDeprFilterGroupId}
            scaleMode={deprScaleMode}
            onScaleModeChange={setDeprScaleMode}
            targetDailyCost={deprTargetCost}
            onTargetDailyCostChange={setDeprTargetCost}
            selectedItemId={selectedItemId}
            onSelectItem={setSelectedItemId}
          />
        )}

        {visualMode === 'metro' && (
          <MetroChronicle
            items={items}
            enrichedGroups={enrichedGroups}
            itemsById={itemsById}
            todayStr={todayStr}
            order={metroOrder}
            onOrderChange={setMetroOrder}
            filterGroupId={metroFilterGroupId}
            onFilterGroupChange={setMetroFilterGroupId}
            selectedItemId={selectedItemId}
            onSelectItem={setSelectedItemId}
          />
        )}

        {/* Shared Selected Item Detail Inspector */}
        {selectedItem && (
          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
