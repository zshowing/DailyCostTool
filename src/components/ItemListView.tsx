import {
  ChevronDown,
  ChevronRight,
  Database,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { DisplayItemGroup, Item, ItemStatus } from '../types/item';
import {
  STATUS_LABELS,
  calculateGroupCost,
  calculateItemCost,
  formatCompactCurrency,
  formatCurrency,
} from '../utils/cost';
import { formatShortDuration } from '../utils/date';

interface ItemListViewProps {
  groups: DisplayItemGroup[];
  totalItemCount: number;
  itemsById: Map<string, Item>;
  collapsedGroups: Set<string>;
  showFormula: boolean;
  todayStr: string;
  onToggleGroup: (groupId: string) => void;
  onEditItem: (item: Item) => void;
  onDeleteItem: (item: Item) => void;
  onReplaceItem: (item: Item) => void;
  onOpenAdd: () => void;
  onLoadSample: () => void;
  onResetFilters: () => void;
}

const STATUS_TEXT_CLASS: Record<ItemStatus, string> = {
  active: 'text-emerald-700 dark:text-emerald-400',
  sold: 'text-blue-700 dark:text-blue-400',
  retired: 'text-amber-700 dark:text-amber-400',
};

export function ItemListView({
  groups,
  totalItemCount,
  itemsById,
  collapsedGroups,
  showFormula,
  todayStr,
  onToggleGroup,
  onEditItem,
  onDeleteItem,
  onReplaceItem,
  onOpenAdd,
  onLoadSample,
  onResetFilters,
}: ItemListViewProps) {
  // Empty state: no items at all
  if (totalItemCount === 0) {
    return (
      <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl px-6 py-14 text-center">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          还没有记录任何物品
        </h2>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          录入物品的买入日期与价格，系统会自动计算每日使用成本，并按接替关系归并升级链。
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onOpenAdd}
            className="min-h-[44px] px-5 inline-flex items-center gap-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            新增第一件物品
          </button>
          <button
            type="button"
            onClick={onLoadSample}
            className="min-h-[44px] px-4 inline-flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <Database className="w-4 h-4 text-slate-500" />
            载入示例数据
          </button>
        </div>
      </div>
    );
  }

  // Empty state: filtered out
  if (groups.length === 0) {
    return (
      <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl px-6 py-12 text-center">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          没有符合当前搜索或筛选条件的物品
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-4 min-h-[40px] px-4 inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 border border-teal-700/30 dark:border-teal-500/30 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-lg transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          重置筛选条件
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const groupCalc = calculateGroupCost(group.fullItems, todayStr);
        const isCollapsed = collapsedGroups.has(group.id);
        const totalInChain = group.fullItems.length;
        const isMulti = totalInChain > 1;
        const isPartialMatch = group.items.length < totalInChain;

        return (
          <section
            key={group.id}
            className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
          >
            {/* Group Header Row — full-row interactive toggle */}
            <button
              type="button"
              onClick={() => onToggleGroup(group.id)}
              aria-expanded={!isCollapsed}
              className="w-full text-left px-4 sm:px-5 py-3.5 bg-slate-50/90 dark:bg-slate-900/50 hover:bg-slate-100/80 dark:hover:bg-slate-800/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600"
            >
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <span className="mt-0.5 sm:mt-0 text-slate-400 dark:text-slate-500 shrink-0">
                  {isCollapsed ? (
                    <ChevronRight className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {group.title}
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {isMulti ? `升级链 ${totalInChain} 代` : '单件物品'}
                      {isPartialMatch ? ` · 匹配 ${group.items.length} 件` : ''}
                    </span>
                  </div>
                  {groupCalc.ok ? (
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                      {groupCalc.details}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-xs text-rose-600 dark:text-rose-400">
                      {groupCalc.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex sm:flex-col items-baseline sm:items-end justify-between pl-6 sm:pl-0 shrink-0">
                <div className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono-num">
                  {groupCalc.ok ? (
                    <>
                      {formatCurrency(groupCalc.dailyCost)}
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">
                        / 天
                      </span>
                    </>
                  ) : (
                    <span className="text-sm text-rose-600 dark:text-rose-400">无法计算</span>
                  )}
                </div>
                {groupCalc.ok && showFormula && (
                  <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono-num hidden sm:block">
                    {groupCalc.formula}
                  </div>
                )}
              </div>
            </button>

            {/* Expandable Items Container */}
            <div className="accordion-grid" data-open={!isCollapsed}>
              <div className="accordion-inner">
                {/* Desktop High-Density Table */}
                <div className="hidden md:block border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800/80 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-white dark:bg-[#161B22]">
                        <th className="py-2.5 pl-11 pr-3 font-medium">物品与买入信息</th>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">状态</th>
                        <th className="py-2.5 px-3 font-medium">接替抵扣</th>
                        <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">平均每天成本</th>
                        <th className={`py-2.5 pl-3 font-medium text-right whitespace-nowrap ${showFormula ? 'pr-3' : 'pr-5'}`}>操作</th>
                        {showFormula && (
                          <th className="py-2.5 pl-4 pr-5 font-medium border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                            计算说明
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {group.items.map((item) => {
                        const calc = calculateItemCost(item, itemsById, todayStr);
                        const source = item.replacementOfId
                          ? itemsById.get(item.replacementOfId)
                          : undefined;
                        const deducted =
                          source && typeof source.soldPrice === 'number' && Number.isFinite(source.soldPrice)
                            ? source.soldPrice
                            : 0;
                        const isLatestInChain = item.id === group.head.id;

                        return (
                          <tr
                            key={item.id}
                            className="group hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                          >
                            <td className="py-3.5 pl-11 pr-3 align-top relative">
                              {/* Subtle chain timeline connector */}
                              {isMulti && (
                                <span
                                  aria-hidden="true"
                                  className="absolute left-5 top-0 bottom-0 w-px bg-slate-200 dark:bg-slate-700"
                                />
                              )}
                              <span
                                aria-hidden="true"
                                className={`absolute left-[17px] top-[20px] w-[7px] h-[7px] rounded-full ${
                                  isLatestInChain
                                    ? 'bg-teal-600 dark:bg-teal-400'
                                    : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                              />
                              <div className="font-medium text-sm text-slate-900 dark:text-slate-100">
                                {item.name}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                                买入 {item.purchaseDate} · {formatCompactCurrency(item.purchasePrice)}
                                {item.status === 'sold' && item.soldPrice !== null && (
                                  <> · 卖出 {formatCompactCurrency(item.soldPrice)}</>
                                )}
                                {!showFormula && calc.ok && (
                                  <> · {formatShortDuration(calc.days)}</>
                                )}
                              </div>
                            </td>

                            <td className="py-3.5 px-3 align-top whitespace-nowrap">
                              <span className={`text-xs font-medium ${STATUS_TEXT_CLASS[item.status]}`}>
                                {STATUS_LABELS[item.status]}
                              </span>
                            </td>

                            <td className="py-3.5 px-3 align-top text-xs">
                              {source ? (
                                <div>
                                  <div className="text-slate-700 dark:text-slate-300 font-medium">
                                    接替 {source.name}
                                  </div>
                                  <div className="mt-0.5 text-slate-500 dark:text-slate-400 font-mono-num">
                                    {deducted > 0
                                      ? `买入价抵扣 ${formatCompactCurrency(deducted)}`
                                      : '旧物无卖出价抵扣'}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">—</span>
                              )}
                            </td>

                            <td className="py-3.5 px-3 align-top text-right whitespace-nowrap">
                              {calc.ok ? (
                                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono-num">
                                  {formatCurrency(calc.dailyCost)}
                                  <span className="text-xs font-normal text-slate-400 ml-1">/ 天</span>
                                </span>
                              ) : (
                                <span
                                  className="text-xs text-rose-600 dark:text-rose-400"
                                  title={calc.message}
                                >
                                  无法计算
                                </span>
                              )}
                            </td>

                            <td className={`py-3.5 pl-3 align-top text-right whitespace-nowrap ${showFormula ? 'pr-3' : 'pr-5'}`}>
                              <div className="inline-flex items-center justify-end gap-1">
                                {isLatestInChain && (
                                  <button
                                    type="button"
                                    onClick={() => onReplaceItem(item)}
                                    title="添加接替此物品的新设备"
                                    className="px-2.5 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/50 rounded-md transition-colors cursor-pointer"
                                  >
                                    换新
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onEditItem(item)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                                >
                                  编辑
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteItem(item)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md transition-colors cursor-pointer"
                                >
                                  删除
                                </button>
                              </div>
                            </td>

                            {showFormula && (
                              <td className="py-3.5 pl-4 pr-5 align-top text-xs border-l border-slate-100 dark:border-slate-800/80">
                                {calc.ok ? (
                                  <div>
                                    <div className="text-slate-700 dark:text-slate-300 font-mono-num">
                                      {calc.formula}
                                    </div>
                                    <div className="mt-0.5 text-slate-500 dark:text-slate-400 font-mono-num">
                                      {calc.details} · {formatShortDuration(calc.days)}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-rose-600 dark:text-rose-400">{calc.message}</span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Touch-First Card Rows (Zero Horizontal Scroll, >=44px Tap Targets) */}
                <div className="md:hidden border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80">
                  {group.items.map((item) => {
                    const calc = calculateItemCost(item, itemsById, todayStr);
                    const source = item.replacementOfId
                      ? itemsById.get(item.replacementOfId)
                      : undefined;
                    const deducted =
                      source && typeof source.soldPrice === 'number' && Number.isFinite(source.soldPrice)
                        ? source.soldPrice
                        : 0;
                    const isLatestInChain = item.id === group.head.id;

                    return (
                      <article key={item.id} className="px-4 py-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {item.name}
                              </h3>
                              <span className={`text-xs font-medium ${STATUS_TEXT_CLASS[item.status]}`}>
                                {STATUS_LABELS[item.status]}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                              买入 {item.purchaseDate} · {formatCompactCurrency(item.purchasePrice)}
                              {item.status === 'sold' && item.soldPrice !== null && (
                                <> · 卖出 {formatCompactCurrency(item.soldPrice)}</>
                              )}
                              {!showFormula && calc.ok && (
                                <> · {formatShortDuration(calc.days)}</>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            {calc.ok ? (
                              <div className="text-base font-semibold text-slate-900 dark:text-slate-100 font-mono-num">
                                {formatCurrency(calc.dailyCost)}
                                <span className="text-[11px] font-normal text-slate-400 ml-0.5">/天</span>
                              </div>
                            ) : (
                              <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
                                无法计算
                              </div>
                            )}
                          </div>
                        </div>

                        {(source || showFormula || !calc.ok) && (
                          <div className="mt-2 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                            {source && (
                              <div>
                                接替 <span className="text-slate-700 dark:text-slate-300 font-medium">{source.name}</span>
                                {deducted > 0 && (
                                  <span className="font-mono-num">（抵扣 {formatCompactCurrency(deducted)}）</span>
                                )}
                              </div>
                            )}
                            {!calc.ok ? (
                              <div className="text-rose-600 dark:text-rose-400">{calc.message}</div>
                            ) : showFormula ? (
                              <div className="font-mono-num">
                                {calc.formula} · {calc.details}
                              </div>
                            ) : null}
                          </div>
                        )}

                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/70 flex items-center gap-2">
                          {isLatestInChain && (
                            <button
                              type="button"
                              onClick={() => onReplaceItem(item)}
                              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 bg-teal-50/70 dark:bg-teal-950/30 hover:bg-teal-100/70 dark:hover:bg-teal-950/50 rounded-lg transition-colors cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              换新
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditItem(item)}
                            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-slate-800/80 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            编辑
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item)}
                            className="min-h-[44px] min-w-[44px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100/70 dark:hover:bg-rose-950/50 rounded-lg transition-colors cursor-pointer"
                            aria-label={`删除 ${item.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>删除</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
