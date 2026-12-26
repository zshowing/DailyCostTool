import type { Item, ItemGroup } from '../../types/item';
import {
  calculateGroupCost,
  calculateItemCost,
  getAdjustedPurchasePrice,
  getItemEndDate,
} from '../../utils/cost';
import { DAY_MS, formatDate, parseDateAtMidnight, toUtcDayMs } from '../../utils/date';

export type TimelineVisualMode = 'gantt' | 'tracks' | 'burn' | 'depreciation' | 'metro';

export const TIMELINE_MODE_STORAGE_KEY = 'daily-cost-tool:timeline-mode:v1';

export const LANE_COLORS = [
  '#0f766e',
  '#2563eb',
  '#be185d',
  '#d97706',
  '#15803d',
  '#7c3aed',
  '#0e7490',
  '#dc2626',
];

export function getLaneColor(index: number): string {
  return LANE_COLORS[index % LANE_COLORS.length];
}

export function getHeatColor(dailyCost: number): string {
  if (dailyCost <= 2.5) return '#10b981';
  if (dailyCost <= 5.5) return '#0d9488';
  if (dailyCost <= 11) return '#f59e0b';
  return '#e11d48';
}

export interface TimelineBounds {
  minDate: Date;
  maxDate: Date;
  minDateStr: string;
  maxDateStr: string;
  minMs: number;
  maxMs: number;
  totalDays: number;
  minYear: number;
  maxYear: number;
}

export function computeTimelineBounds(items: Item[], todayStr: string): TimelineBounds | null {
  if (!items.length) return null;
  const dates: string[] = [];
  for (const item of items) {
    if (item.purchaseDate && parseDateAtMidnight(item.purchaseDate)) {
      dates.push(item.purchaseDate);
    }
    const endStr = getItemEndDate(item, todayStr);
    if (endStr && parseDateAtMidnight(endStr)) {
      dates.push(endStr);
    }
  }
  if (!dates.length) return null;

  const minDateStr = dates.reduce((a, b) => (a < b ? a : b));
  const maxDateStr = dates.reduce((a, b) => (a > b ? a : b));
  const minDate = parseDateAtMidnight(minDateStr);
  const maxDate = parseDateAtMidnight(maxDateStr);
  if (!minDate || !maxDate) return null;

  const minMs = toUtcDayMs(minDate);
  const maxMs = toUtcDayMs(maxDate);
  const totalDays = Math.max(1, Math.round((maxMs - minMs) / DAY_MS));

  return {
    minDate,
    maxDate,
    minDateStr,
    maxDateStr,
    minMs,
    maxMs,
    totalDays,
    minYear: minDate.getFullYear(),
    maxYear: maxDate.getFullYear(),
  };
}

export interface EnrichedGroup {
  group: ItemGroup;
  index: number;
  color: string;
  dailyCost: number | null;
  totalPurchase: number;
  totalSold: number;
  netCost: number;
  totalDays: number;
  chronological: Item[];
}

export function buildEnrichedGroups(groups: ItemGroup[], todayStr: string): EnrichedGroup[] {
  return groups.map((group, index) => {
    const calc = calculateGroupCost(group.items, todayStr);
    return {
      group,
      index,
      color: getLaneColor(index),
      dailyCost: calc.ok ? calc.dailyCost : null,
      totalPurchase: calc.ok ? calc.totalPurchase : 0,
      totalSold: calc.ok ? calc.totalSold : 0,
      netCost: calc.ok ? calc.netCost : 0,
      totalDays: calc.ok ? calc.totalDays : 0,
      chronological: [...group.items].reverse(),
    };
  });
}

export interface PortfolioBurnPoint {
  ms: number;
  dateStr: string;
  total: number;
  activeCount: number;
  byGroup: Record<string, number>;
}

/**
 * Builds historical portfolio-wide daily burn rate across all active items on each date.
 */
export function buildPortfolioBurnSeries(
  items: Item[],
  groups: ItemGroup[],
  itemsById: Map<string, Item>,
  bounds: TimelineBounds,
  todayStr: string,
): PortfolioBurnPoint[] {
  const dateSet = new Set<string>([todayStr, bounds.minDateStr, bounds.maxDateStr]);
  for (const item of items) {
    if (item.purchaseDate) dateSet.add(item.purchaseDate);
    if (item.status === 'sold' && item.soldDate) dateSet.add(item.soldDate);
    if (item.status === 'retired' && item.retiredDate) dateSet.add(item.retiredDate);
  }

  const cursor = new Date(bounds.minDate.getFullYear(), bounds.minDate.getMonth(), 1);
  while (toUtcDayMs(cursor) <= bounds.maxMs) {
    dateSet.add(formatDate(cursor));
    cursor.setMonth(cursor.getMonth() + 1);
  }

  const parsedByGroup = groups.map((group) => ({
    groupId: group.id,
    items: group.items
      .map((item) => {
        const start = parseDateAtMidnight(item.purchaseDate);
        const end = parseDateAtMidnight(getItemEndDate(item, todayStr));
        if (!start || !end || !Number.isFinite(item.purchasePrice)) return null;
        const adjPurchase = Math.max(0, getAdjustedPurchasePrice(item, itemsById));
        return {
          startMs: toUtcDayMs(start),
          endMs: toUtcDayMs(end),
          adjPurchase,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null),
  }));

  const sortedDates = Array.from(dateSet).sort();
  const points: PortfolioBurnPoint[] = [];

  for (const dateStr of sortedDates) {
    const parsed = parseDateAtMidnight(dateStr);
    if (!parsed) continue;
    const ms = toUtcDayMs(parsed);
    if (ms < bounds.minMs || ms > bounds.maxMs) continue;

    const byGroup: Record<string, number> = {};
    let total = 0;
    let activeCount = 0;

    for (const g of parsedByGroup) {
      let gCost = 0;
      for (const item of g.items) {
        if (ms >= item.startMs && ms <= item.endMs) {
          const daysSoFar = Math.max(1, Math.round((ms - item.startMs) / DAY_MS));
          gCost += item.adjPurchase / daysSoFar;
          activeCount += 1;
        }
      }
      byGroup[g.groupId] = gCost;
      total += gCost;
    }

    points.push({ ms, dateStr, total, activeCount, byGroup });
  }

  return points;
}

export function getShortItemName(itemName: string, groupTitle: string): string {
  if (itemName === groupTitle) return itemName;
  const trimmed = itemName.replace(groupTitle, '').trim();
  return trimmed || itemName;
}

export function getItemSpanMs(
  item: Item,
  todayStr: string,
): { startMs: number; endMs: number; endDate: string } | null {
  const start = parseDateAtMidnight(item.purchaseDate);
  const endDate = getItemEndDate(item, todayStr);
  const end = parseDateAtMidnight(endDate);
  if (!start || !end || !endDate) return null;
  const startMs = toUtcDayMs(start);
  const endMs = Math.max(startMs, toUtcDayMs(end));
  return { startMs, endMs, endDate };
}

export function loadTimelineVisualMode(): TimelineVisualMode {
  try {
    const raw = localStorage.getItem(TIMELINE_MODE_STORAGE_KEY);
    if (
      raw === 'gantt' ||
      raw === 'tracks' ||
      raw === 'burn' ||
      raw === 'depreciation' ||
      raw === 'metro'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 'metro';
  }
  return 'gantt';
}

export function saveTimelineVisualMode(mode: TimelineVisualMode): void {
  try {
    localStorage.setItem(TIMELINE_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore
  }
}

export function getItemSummaryCost(
  item: Item,
  itemsById: Map<string, Item>,
  todayStr: string,
) {
  return calculateItemCost(item, itemsById, todayStr);
}

export function computeBurnCap(points: PortfolioBurnPoint[]): number {
  if (!points.length) return 100;
  const totals = points.map((p) => p.total).filter((v) => v > 0).sort((a, b) => a - b);
  if (!totals.length) return 60;
  const p96 = totals[Math.min(totals.length - 1, Math.floor(totals.length * 0.96))];
  const raw = Math.max(30, p96 * 1.45);
  return Math.min(300, Math.ceil(raw / 20) * 20);
}
