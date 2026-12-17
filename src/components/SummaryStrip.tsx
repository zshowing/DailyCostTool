import type { PortfolioSummary } from '../types/item';
import { formatCompactCurrency, formatCurrency } from '../utils/cost';
import { formatShortDuration } from '../utils/date';

interface SummaryStripProps {
  summary: PortfolioSummary;
  todayStr: string;
}

export function SummaryStrip({ summary, todayStr }: SummaryStripProps) {
  const monthlyEstimate = summary.activeDailyTotal * 30;

  return (
    <section aria-label="成本概览" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            物品日均成本账本
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            追踪每件物品从买入到换新的真实每日使用成本
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
          <span>基准日 {todayStr}</span>
          <span aria-hidden="true">·</span>
          <span>共 {summary.totalItems} 件</span>
          <span aria-hidden="true">·</span>
          <span>{summary.groupCount} 条升级链</span>
        </div>
      </div>

      {/* Single-elevation 4-column metric bar with hairline dividers (zero nested cards) */}
      <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4 sm:p-5 border-r border-slate-200 dark:border-slate-800 lg:border-r-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            在用物品日均支出
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-semibold tracking-tight text-teal-700 dark:text-teal-400 font-mono-num">
            {formatCurrency(summary.activeDailyTotal)}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">/ 天</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            {summary.activeCount} 件使用中 · 约 {formatCompactCurrency(monthlyEstimate)} / 月
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            累计净投入
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 font-mono-num">
            {formatCompactCurrency(summary.totalNetSpend)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            买入 {formatCompactCurrency(summary.totalPurchase)} · 回收 {formatCompactCurrency(summary.totalRecovered)}
          </div>
        </div>

        <div className="p-4 sm:p-5 border-r border-slate-200 dark:border-slate-800 lg:border-r-0 lg:border-t-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            物品流转分布
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono-num">
            <span className="text-emerald-700 dark:text-emerald-400">{summary.activeCount} 在用</span>
            <span className="text-slate-300 dark:text-slate-700 font-normal">/</span>
            <span className="text-blue-700 dark:text-blue-400">{summary.soldCount} 卖出</span>
            <span className="text-slate-300 dark:text-slate-700 font-normal">/</span>
            <span className="text-amber-700 dark:text-amber-400">{summary.retiredCount} 退役</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            自动按接替关系归并升级链
          </div>
        </div>

        <div className="p-4 sm:p-5 lg:border-t-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            日均最划算物品
          </div>
          {summary.bestValueItem ? (
            <>
              <div className="mt-1.5 text-lg sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 font-mono-num">
                {formatCurrency(summary.bestValueItem.dailyCost)}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">/ 天</span>
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                {summary.bestValueItem.name} · {formatShortDuration(summary.bestValueItem.days)}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1.5 text-lg sm:text-xl font-semibold text-slate-400 dark:text-slate-600 font-mono-num">
                —
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                添加物品后自动计算
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
