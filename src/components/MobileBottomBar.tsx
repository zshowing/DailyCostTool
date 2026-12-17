import { Database, GitCommitHorizontal, List, Plus } from 'lucide-react';
import type { ViewMode } from '../types/item';

interface MobileBottomBarProps {
  currentView: ViewMode;
  onChangeView: (view: ViewMode) => void;
  onOpenAdd: () => void;
  onOpenDataModal: () => void;
}

export function MobileBottomBar({
  currentView,
  onChangeView,
  onOpenAdd,
  onOpenDataModal,
}: MobileBottomBarProps) {
  return (
    <nav
      aria-label="移动端快捷导航"
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#0D1117]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
    >
      <div className="grid grid-cols-4 items-center h-14 px-1">
        <button
          type="button"
          onClick={() => onChangeView('list')}
          aria-current={currentView === 'list' ? 'page' : undefined}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
            currentView === 'list'
              ? 'text-teal-700 dark:text-teal-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <List className="w-5 h-5" />
          <span>列表</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeView('timeline')}
          aria-current={currentView === 'timeline' ? 'page' : undefined}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
            currentView === 'timeline'
              ? 'text-teal-700 dark:text-teal-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <GitCommitHorizontal className="w-5 h-5" />
          <span>时间线</span>
        </button>

        <button
          type="button"
          onClick={onOpenAdd}
          className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-400 cursor-pointer"
        >
          <span className="w-7 h-7 rounded-lg bg-teal-700 dark:bg-teal-600 text-white inline-flex items-center justify-center shadow-xs">
            <Plus className="w-4 h-4" />
          </span>
          <span>新增</span>
        </button>

        <button
          type="button"
          onClick={onOpenDataModal}
          className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 cursor-pointer"
        >
          <Database className="w-5 h-5" />
          <span>数据</span>
        </button>
      </div>
    </nav>
  );
}
