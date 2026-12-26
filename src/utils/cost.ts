import type {
  CostCalculation,
  GroupCostCalculation,
  GroupCostSeriesPoint,
  Item,
  ItemDraft,
  ItemGroup,
  ItemStatus,
  PortfolioSummary,
} from '../types/item';
import {
  DAY_MS,
  buildMonthlyTicks,
  daysBetween,
  parseDateAtMidnight,
  toUtcDayMs,
  todayString,
} from './date';

export const STATUS_LABELS: Record<ItemStatus, string> = {
  active: '使用中',
  sold: '已卖出',
  retired: '已退役',
};

export function formatCurrency(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '-';
  }
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  return `${sign}¥${abs.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCompactCurrency(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '-';
  }
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  return `${sign}¥${abs.toLocaleString('zh-CN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '0';
  }
  const rounded = Math.round(value * 100) / 100;
  return rounded.toString();
}

export function getItemEndDate(item: Item, today = todayString()): string | null {
  if (item.status === 'sold') {
    return item.soldDate || null;
  }
  if (item.status === 'retired') {
    return item.retiredDate || null;
  }
  return today;
}

export function getUsageDays(item: Item, today = todayString()): number | null {
  if (!item.purchaseDate) {
    return null;
  }
  if (item.status === 'active') {
    return daysBetween(item.purchaseDate, today);
  }
  if (item.status === 'sold') {
    return item.soldDate ? daysBetween(item.purchaseDate, item.soldDate) : null;
  }
  if (item.status === 'retired') {
    return item.retiredDate ? daysBetween(item.purchaseDate, item.retiredDate) : null;
  }
  return null;
}

export function getAdjustedPurchasePrice(
  item: Pick<Item, 'purchasePrice' | 'replacementOfId'>,
  itemsById: Map<string, Item>,
): number {
  if (!item.replacementOfId) {
    return item.purchasePrice;
  }
  const source = itemsById.get(item.replacementOfId);
  if (!source || typeof source.soldPrice !== 'number' || !Number.isFinite(source.soldPrice)) {
    return item.purchasePrice;
  }
  return item.purchasePrice - source.soldPrice;
}

export function calculateItemCost(
  item: Pick<
    Item,
    'purchaseDate' | 'purchasePrice' | 'status' | 'replacementOfId' | 'soldDate' | 'soldPrice' | 'retiredDate'
  >,
  itemsById: Map<string, Item>,
  today = todayString(),
): CostCalculation {
  const adjustedPurchasePrice = getAdjustedPurchasePrice(item, itemsById);
  const { purchaseDate } = item;

  if (!purchaseDate) {
    return { ok: false, message: '买入日期缺失' };
  }
  if (!Number.isFinite(item.purchasePrice)) {
    return { ok: false, message: '买入价格无效' };
  }

  if (item.status === 'active') {
    const days = daysBetween(purchaseDate, today);
    if (days == null) {
      return { ok: false, message: '买入日期晚于今天' };
    }
    return {
      ok: true,
      dailyCost: adjustedPurchasePrice / days,
      netCost: adjustedPurchasePrice,
      adjustedPurchasePrice,
      days,
      endDate: today,
      formula: `${formatNumber(adjustedPurchasePrice)} ÷ ${days} 天`,
      details: `${purchaseDate} ~ ${today}`,
    };
  }

  if (item.status === 'sold') {
    if (!item.soldDate || typeof item.soldPrice !== 'number' || !Number.isFinite(item.soldPrice)) {
      return { ok: false, message: '缺少卖出日期或卖出价格' };
    }
    const days = daysBetween(purchaseDate, item.soldDate);
    if (days == null) {
      return { ok: false, message: '卖出日期早于买入日期' };
    }
    const netCost = adjustedPurchasePrice - item.soldPrice;
    return {
      ok: true,
      dailyCost: netCost / days,
      netCost,
      adjustedPurchasePrice,
      days,
      endDate: item.soldDate,
      formula: `(${formatNumber(adjustedPurchasePrice)} - ${formatNumber(item.soldPrice)}) ÷ ${days} 天`,
      details: `${purchaseDate} ~ ${item.soldDate}`,
    };
  }

  if (item.status === 'retired') {
    if (!item.retiredDate) {
      return { ok: false, message: '缺少退役日期' };
    }
    const days = daysBetween(purchaseDate, item.retiredDate);
    if (days == null) {
      return { ok: false, message: '退役日期早于买入日期' };
    }
    return {
      ok: true,
      dailyCost: adjustedPurchasePrice / days,
      netCost: adjustedPurchasePrice,
      adjustedPurchasePrice,
      days,
      endDate: item.retiredDate,
      formula: `${formatNumber(adjustedPurchasePrice)} ÷ ${days} 天`,
      details: `${purchaseDate} ~ ${item.retiredDate}`,
    };
  }

  return { ok: false, message: '未知状态' };
}

export function calculateGroupCost(
  groupItems: Item[],
  today = todayString(),
): GroupCostCalculation {
  if (!groupItems.length) {
    return { ok: false, message: '没有可用数据' };
  }

  let totalPurchase = 0;
  let totalSold = 0;
  let totalDays = 0;

  for (const item of groupItems) {
    if (!Number.isFinite(item.purchasePrice)) {
      return { ok: false, message: `买入价格缺失：${item.name}` };
    }
    const days = getUsageDays(item, today);
    if (days == null) {
      return { ok: false, message: `日期信息不完整：${item.name}` };
    }
    totalPurchase += item.purchasePrice;
    totalSold +=
      item.status === 'sold' && typeof item.soldPrice === 'number' && Number.isFinite(item.soldPrice)
        ? item.soldPrice
        : 0;
    totalDays += days;
  }

  if (totalDays <= 0) {
    return { ok: false, message: '使用时长为 0' };
  }

  const netCost = totalPurchase - totalSold;
  const dailyCost = netCost / totalDays;

  return {
    ok: true,
    dailyCost,
    totalPurchase,
    totalSold,
    netCost,
    totalDays,
    formula: `(${formatNumber(totalPurchase)} - ${formatNumber(totalSold)}) ÷ ${totalDays} 天`,
    details: `累计投入 ${formatCompactCurrency(totalPurchase)} · 回收 ${formatCompactCurrency(totalSold)} · 共 ${totalDays} 天`,
  };
}

function commonPrefix(a: string, b: string): string {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i] === b[i]) {
    i += 1;
  }
  return a.slice(0, i);
}

export function getGroupTitle(groupItems: Item[]): string {
  const names = groupItems.map((item) => item.name.trim()).filter(Boolean);
  if (!names.length) {
    return '未命名设备';
  }
  if (names.length === 1) {
    return names[0];
  }
  let prefix = names[0];
  for (let i = 1; i < names.length; i += 1) {
    prefix = commonPrefix(prefix, names[i]);
    if (!prefix) {
      break;
    }
  }
  const cleaned = prefix.replace(/[\s\-–—_/|·]+$/g, '').trim();
  if (cleaned.length >= 2) {
    return cleaned;
  }
  return groupItems[0].name || '未命名设备';
}

export function buildGroups(itemsList: Item[]): ItemGroup[] {
  const byId = new Map(itemsList.map((item) => [item.id, item]));
  const indexMap = new Map(itemsList.map((item, index) => [item.id, index]));
  const replacedSet = new Set(
    itemsList.map((item) => item.replacementOfId).filter((id): id is string => Boolean(id)),
  );

  let heads = itemsList.filter((item) => !replacedSet.has(item.id));
  if (!heads.length) {
    heads = [...itemsList];
  }

  heads.sort((a, b) => (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0));

  const groups: ItemGroup[] = [];
  const seen = new Set<string>();

  for (const head of heads) {
    if (seen.has(head.id)) {
      continue;
    }
    const chain: Item[] = [];
    let current: Item | undefined = head;
    const loopGuard = new Set<string>();
    while (current && !loopGuard.has(current.id) && !seen.has(current.id)) {
      chain.push(current);
      loopGuard.add(current.id);
      seen.add(current.id);
      current = current.replacementOfId ? byId.get(current.replacementOfId) : undefined;
    }
    if (chain.length > 0) {
      groups.push({
        id: head.id,
        head,
        items: chain,
        title: getGroupTitle(chain),
      });
    }
  }

  for (const item of itemsList) {
    if (!seen.has(item.id)) {
      const chain: Item[] = [];
      let current: Item | undefined = item;
      const loopGuard = new Set<string>();
      while (current && !loopGuard.has(current.id) && !seen.has(current.id)) {
        chain.push(current);
        loopGuard.add(current.id);
        seen.add(current.id);
        current = current.replacementOfId ? byId.get(current.replacementOfId) : undefined;
      }
      if (chain.length > 0) {
        groups.push({
          id: item.id,
          head: item,
          items: chain,
          title: getGroupTitle(chain),
        });
      }
    }
  }

  return groups;
}

/**
 * Checks whether setting `itemId.replacementOfId = candidateId` creates a cycle.
 */
export function wouldCreateCycle(
  itemsById: Map<string, Item>,
  itemId: string | null,
  candidateId: string,
): boolean {
  if (!itemId || !candidateId) {
    return false;
  }
  if (itemId === candidateId) {
    return true;
  }
  const visited = new Set<string>([itemId]);
  let current: string | undefined = candidateId;
  while (current) {
    if (visited.has(current)) {
      return true;
    }
    visited.add(current);
    const entry = itemsById.get(current);
    current = entry?.replacementOfId || undefined;
  }
  return false;
}

export function validateItemDraft(
  draft: ItemDraft,
  editingId: string | null,
  itemsById: Map<string, Item>,
  today = todayString(),
): { ok: true } | { ok: false; message: string } {
  if (!draft.name.trim()) {
    return { ok: false, message: '请填写物品名称。' };
  }
  if (!draft.purchaseDate || !parseDateAtMidnight(draft.purchaseDate)) {
    return { ok: false, message: '请填写有效的买入日期。' };
  }
  if (draft.purchasePrice == null || !Number.isFinite(draft.purchasePrice) || draft.purchasePrice < 0) {
    return { ok: false, message: '买入价格必须是大于等于 0 的数字。' };
  }
  if (draft.status === 'active' && daysBetween(draft.purchaseDate, today) == null) {
    return { ok: false, message: '使用中物品的买入日期不能晚于今天。' };
  }
  if (draft.replacementOfId) {
    if (draft.replacementOfId === editingId) {
      return { ok: false, message: '物品不能接替自己，请重新选择接替对象。' };
    }
    if (wouldCreateCycle(itemsById, editingId, draft.replacementOfId)) {
      return { ok: false, message: '该接替关系会形成循环引用，请选择其他旧物。' };
    }
    for (const entry of itemsById.values()) {
      if (entry.id !== editingId && entry.replacementOfId === draft.replacementOfId) {
        const targetName = itemsById.get(draft.replacementOfId)?.name ?? '该旧物';
        return {
          ok: false,
          message: `旧物「${targetName}」已被「${entry.name}」接替，不能重复接替同一件旧物。`,
        };
      }
    }
  }

  if (draft.status === 'sold') {
    if (!draft.soldDate || !parseDateAtMidnight(draft.soldDate)) {
      return { ok: false, message: '已卖出状态需要填写有效的卖出日期。' };
    }
    if (draft.soldPrice == null || !Number.isFinite(draft.soldPrice) || draft.soldPrice < 0) {
      return { ok: false, message: '已卖出状态需要填写有效的卖出价格。' };
    }
    const days = daysBetween(draft.purchaseDate, draft.soldDate);
    if (days == null) {
      return { ok: false, message: '卖出日期不能早于买入日期。' };
    }
  }

  if (draft.status === 'retired') {
    if (!draft.retiredDate || !parseDateAtMidnight(draft.retiredDate)) {
      return { ok: false, message: '已退役状态需要填写有效的退役日期。' };
    }
    const days = daysBetween(draft.purchaseDate, draft.retiredDate);
    if (days == null) {
      return { ok: false, message: '退役日期不能早于买入日期。' };
    }
  }

  return { ok: true };
}

/**
 * Optimized historical daily-cost series builder.
 * Pre-parses UTC day timestamps once per item so DST never causes drift,
 * and matches calculateGroupCost's >= 1 day floor.
 */
export function buildGroupCostSeries(
  groupItems: Item[],
  minDate: Date,
  maxDate: Date,
  today = todayString(),
): GroupCostSeriesPoint[] {
  const parsedItems = groupItems
    .map((item) => {
      const purchaseDate = parseDateAtMidnight(item.purchaseDate);
      if (!purchaseDate || !Number.isFinite(item.purchasePrice)) {
        return null;
      }
      const soldDate = item.status === 'sold' ? parseDateAtMidnight(item.soldDate) : null;
      const retiredDate = item.status === 'retired' ? parseDateAtMidnight(item.retiredDate) : null;
      const endStr = getItemEndDate(item, today);
      const endDate = parseDateAtMidnight(endStr);
      return {
        purchaseMs: toUtcDayMs(purchaseDate),
        purchasePrice: item.purchasePrice,
        status: item.status,
        soldMs: soldDate ? toUtcDayMs(soldDate) : null,
        soldPrice:
          item.status === 'sold' && typeof item.soldPrice === 'number' && Number.isFinite(item.soldPrice)
            ? item.soldPrice
            : 0,
        retiredMs: retiredDate ? toUtcDayMs(retiredDate) : null,
        endMs: endDate ? toUtcDayMs(endDate) : null,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (!parsedItems.length) {
    return [];
  }

  let groupEndMs = 0;
  for (const item of parsedItems) {
    if (item.endMs && item.endMs > groupEndMs) {
      groupEndMs = item.endMs;
    }
  }
  if (!groupEndMs) {
    return [];
  }

  const dateSet = new Set<string>();
  for (const item of groupItems) {
    if (item.purchaseDate) dateSet.add(item.purchaseDate);
    if (item.soldDate) dateSet.add(item.soldDate);
    if (item.retiredDate) dateSet.add(item.retiredDate);
  }
  dateSet.add(today);
  for (const tick of buildMonthlyTicks(minDate, maxDate)) {
    dateSet.add(tick);
  }

  const minMs = toUtcDayMs(minDate);
  const maxMs = toUtcDayMs(maxDate);
  const sortedDates = Array.from(dateSet).sort();
  const series: GroupCostSeriesPoint[] = [];

  for (const dateStr of sortedDates) {
    const tDate = parseDateAtMidnight(dateStr);
    if (!tDate) continue;
    const tMs = toUtcDayMs(tDate);
    if (tMs < minMs || tMs > maxMs) continue;
    if (tMs > groupEndMs) break;

    let totalPurchase = 0;
    let totalSold = 0;
    let totalDays = 0;

    for (const item of parsedItems) {
      if (tMs < item.purchaseMs) continue;
      totalPurchase += item.purchasePrice;

      let usageEndMs = tMs;
      if (item.status === 'sold' && item.soldMs !== null && tMs >= item.soldMs) {
        totalSold += item.soldPrice;
        usageEndMs = item.soldMs;
      } else if (item.status === 'retired' && item.retiredMs !== null && tMs >= item.retiredMs) {
        usageEndMs = item.retiredMs;
      }

      const days = Math.max(1, Math.round((usageEndMs - item.purchaseMs) / DAY_MS));
      totalDays += days;
    }

    if (totalDays <= 0) continue;

    const cost = (totalPurchase - totalSold) / totalDays;
    if (Number.isFinite(cost)) {
      series.push({
        date: tDate,
        dateStr,
        timestamp: tMs,
        cost,
      });
    }
  }

  return series;
}

export function calculatePortfolioSummary(
  items: Item[],
  groups: ItemGroup[],
  itemsById: Map<string, Item>,
  today = todayString(),
): PortfolioSummary {
  let activeCount = 0;
  let soldCount = 0;
  let retiredCount = 0;
  let activeDailyTotal = 0;
  let totalPurchase = 0;
  let totalRecovered = 0;
  let bestValueItem: PortfolioSummary['bestValueItem'] = null;

  for (const item of items) {
    if (item.status === 'active') activeCount += 1;
    else if (item.status === 'sold') soldCount += 1;
    else if (item.status === 'retired') retiredCount += 1;

    if (Number.isFinite(item.purchasePrice)) {
      totalPurchase += item.purchasePrice;
    }
    if (item.status === 'sold' && typeof item.soldPrice === 'number' && Number.isFinite(item.soldPrice)) {
      totalRecovered += item.soldPrice;
    }

    const calc = calculateItemCost(item, itemsById, today);
    if (calc.ok) {
      if (item.status === 'active') {
        activeDailyTotal += calc.dailyCost;
      }
      if (
        calc.days >= 7 &&
        (!bestValueItem || calc.dailyCost < bestValueItem.dailyCost)
      ) {
        bestValueItem = {
          name: item.name,
          dailyCost: calc.dailyCost,
          days: calc.days,
        };
      }
    }
  }

  // Fallback if all items are newer than 7 days
  if (!bestValueItem && items.length > 0) {
    for (const item of items) {
      const calc = calculateItemCost(item, itemsById, today);
      if (calc.ok && (!bestValueItem || calc.dailyCost < bestValueItem.dailyCost)) {
        bestValueItem = {
          name: item.name,
          dailyCost: calc.dailyCost,
          days: calc.days,
        };
      }
    }
  }

  return {
    totalItems: items.length,
    activeCount,
    soldCount,
    retiredCount,
    groupCount: groups.length,
    activeDailyTotal,
    totalPurchase,
    totalRecovered,
    totalNetSpend: totalPurchase - totalRecovered,
    bestValueItem,
  };
}
