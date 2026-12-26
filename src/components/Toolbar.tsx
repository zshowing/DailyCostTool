import {
  ArrowUpDown,
  Calculator,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  Search,
  X,
} from 'lucide-react';
import type { RefObject } from 'react';
import type { SortOption, StatusFilter, ViewMode } from '../types/item';

interface ToolbarProps {
  currentView: ViewMode;
  onChangeView: (view: ViewMode) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  statusFilter: StatusFilter;
  onStatusFilterChange: (status: StatusFilter) => void;
  sortBy: SortOption;
  onSortChange: (sort: SortOption) => void;
  allCollapsed: boolean;
  onToggleAllGroups: () => void;
  showFormula: boolean;
  onToggleFormula: () => void;
  hasGroups: boolean;
  onExportTimeline: () => void;
  isExportingTimeline: boolean;
  hasItems: boolean;
}

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '使用中' },
  { value: 'sold', label: '已卖出' },
  { value: 'retired', label: '已退役' },
];

export function Toolbar({
  currentView,
  onChangeView,
  searchQuery,
  onSearchChange,
  searchInputRef,
  statusFilter,
  onStatusFilterChange,
  sortBy,
  onSortChange,
  allCollapsed,
  onToggleAllGroups,
  showFormula,
  onToggleFormula,
  hasGroups,
  onExportTimeline,
  isExportingTimeline,
  hasItems,
}: ToolbarProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* View switcher (desktop; mobile uses bottom tab bar) */}
        <div
          role="tablist"
          aria-label="视图切换"
          className="hidden md:inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={currentView === 'list'}
            onClick={() => onChangeView('list')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              currentView === 'list'
                ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            列表视图
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={currentView === 'timeline'}
            onClick={() => onChangeView('timeline')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              currentView === 'timeline'
                ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            升级时间线
          </button>
        </div>

        {/* List View Controls */}
        {currentView === 'list' ? (
          <div className="flex flex-1 flex-wrap items-center gap-2.5 md:justify-end">
            {/* Search input */}
            <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="搜索物品或分组..."
                aria-label="搜索物品或分组"
                className="w-full min-h-[44px] md:min-h-[38px] pl-9 pr-9 text-sm bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="清除搜索"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[11px] font-mono text-slate-400 border border-slate-200 dark:border-slate-700 rounded absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                  /
                </kbd>
              )}
            </div>

            {/* Sort selector */}
            <div className="relative shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={sortBy}
                onChange={(event) => onSortChange(event.target.value as SortOption)}
                aria-label="排序方式"
                className="min-h-[44px] md:min-h-[38px] pl-8 pr-7 text-xs sm:text-sm bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-200 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 cursor-pointer"
              >
                <option value="default">默认排序</option>
                <option value="daily-desc">日均成本从高到低</option>
                <option value="daily-asc">日均成本从低到高</option>
                <option value="newest">买入时间最新</option>
                <option value="longest">使用时长最长</option>
              </select>
            </div>

            {/* Toggle calculation details column */}
            {hasGroups && (
              <button
                type="button"
                aria-pressed={showFormula}
                onClick={onToggleFormula}
                className={`min-h-[44px] md:min-h-[38px] px-3 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showFormula
                    ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-600/40 dark:border-teal-500/40 text-teal-800 dark:text-teal-300'
                    : 'bg-white dark:bg-[#161B22] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                }`}
              >
                <Calculator className="w-4 h-4 opacity-80" />
                {showFormula ? '隐藏计算说明' : '计算说明'}
              </button>
            )}

            {/* Expand/Collapse All */}
            {hasGroups && (
              <button
                type="button"
                onClick={onToggleAllGroups}
                className="min-h-[44px] md:min-h-[38px] px-3 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {allCollapsed ? (
                  <>
                    <ChevronsUpDown className="w-4 h-4 text-slate-500" />
                    全部展开
                  </>
                ) : (
                  <>
                    <ChevronsDownUp className="w-4 h-4 text-slate-500" />
                    全部收起
                  </>
                )}
              </button>
            )}
          </div>
        ) : (
          /* Timeline View Controls */
          <div className="flex flex-1 items-center justify-between md:justify-end gap-2.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              支持 5 种时间线视角切换，点击「保存当前视图图片」即可导出高清 PNG
            </p>
            <button
              type="button"
              onClick={onExportTimeline}
              disabled={!hasItems || isExportingTimeline}
              className="min-h-[44px] md:min-h-[38px] px-3.5 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              {isExportingTimeline ? '正在导出...' : '保存当前视图图片'}
            </button>
          </div>
        )}
      </div>

      {/* Status filter bar (List View only) */}
      {currentView === 'list' && (
        <div
          role="group"
          aria-label="按状态筛选"
          className="flex items-center gap-1 p-1 bg-slate-200/60 dark:bg-slate-800/70 rounded-lg w-full sm:w-fit overflow-x-auto"
        >
          {STATUS_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => onStatusFilterChange(opt.value)}
                className={`flex-1 sm:flex-initial min-h-[36px] px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
