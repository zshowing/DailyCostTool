import type { Item, ItemStatus, ViewMode } from '../types/item';
import { parseDateAtMidnight, todayString } from './date';

export const STORAGE_KEY = 'daily-cost-tool:v1';
export const GROUP_STATE_KEY = 'daily-cost-tool:groups:v1';
export const VIEW_STATE_KEY = 'daily-cost-tool:view:v1';
export const THEME_STATE_KEY = 'daily-cost-tool:theme:v1';
export const INITIALIZED_KEY = 'daily-cost-tool:initialized:v1';
export const DEFAULT_TEMPLATE_URL = './default-template.json';

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `item_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

const VALID_STATUSES: Set<string> = new Set(['active', 'sold', 'retired']);

function resolveReplacementLinks(
  items: Item[],
  existingItems: Item[] = [],
): Item[] {
  const existingById = new Map(existingItems.map((item) => [item.id, item]));
  const allIds = new Set<string>([
    ...existingById.keys(),
    ...items.map((item) => item.id),
  ]);

  // Existing links take priority when merging so local chains are never broken.
  const acceptedLinks = new Map<string, string>();
  const claimedTargets = new Set<string>();
  for (const item of existingItems) {
    if (item.replacementOfId && item.replacementOfId !== item.id && allIds.has(item.replacementOfId)) {
      acceptedLinks.set(item.id, item.replacementOfId);
      claimedTargets.add(item.replacementOfId);
    }
  }

  const createsCycle = (fromId: string, toId: string): boolean => {
    const visited = new Set<string>([fromId]);
    let current: string | undefined = toId;
    while (current) {
      if (visited.has(current)) return true;
      visited.add(current);
      current = acceptedLinks.get(current);
    }
    return false;
  };

  return items.map((item) => {
    if (existingById.has(item.id)) {
      return item;
    }
    const target = item.replacementOfId;
    if (
      !target ||
      target === item.id ||
      !allIds.has(target) ||
      claimedTargets.has(target) ||
      createsCycle(item.id, target)
    ) {
      return { ...item, replacementOfId: '' };
    }
    acceptedLinks.set(item.id, target);
    claimedTargets.add(target);
    return item;
  });
}

/**
 * Normalizes and validates raw JSON items from localStorage or user-imported files.
 */
export function sanitizeItemsWithReport(
  rawList: unknown[],
  existingItems: Item[] = [],
): { items: Item[]; skippedCount: number } {
  const nowIso = new Date().toISOString();
  const validItems: Item[] = [];
  const seenIds = new Set<string>();
  let skippedCount = 0;

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') {
      skippedCount += 1;
      continue;
    }
    const record = entry as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    const purchaseDate = typeof record.purchaseDate === 'string' ? record.purchaseDate.trim() : '';
    const purchasePrice =
      typeof record.purchasePrice === 'number'
        ? record.purchasePrice
        : typeof record.purchasePrice === 'string'
          ? Number.parseFloat(record.purchasePrice)
          : Number.NaN;

    if (
      !name ||
      !purchaseDate ||
      !parseDateAtMidnight(purchaseDate) ||
      !Number.isFinite(purchasePrice) ||
      purchasePrice < 0
    ) {
      skippedCount += 1;
      continue;
    }

    let id = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : createId();
    while (seenIds.has(id)) {
      id = createId();
    }
    seenIds.add(id);

    const status: ItemStatus =
      typeof record.status === 'string' && VALID_STATUSES.has(record.status)
        ? (record.status as ItemStatus)
        : 'active';

    const rawSoldDate =
      status === 'sold' && typeof record.soldDate === 'string' ? record.soldDate.trim() : '';
    const soldDate = rawSoldDate && parseDateAtMidnight(rawSoldDate) ? rawSoldDate : '';

    const rawRetiredDate =
      status === 'retired' && typeof record.retiredDate === 'string' ? record.retiredDate.trim() : '';
    const retiredDate =
      rawRetiredDate && parseDateAtMidnight(rawRetiredDate) ? rawRetiredDate : '';

    const rawSoldPrice =
      record.soldPrice === null || record.soldPrice === undefined || record.soldPrice === ''
        ? null
        : typeof record.soldPrice === 'number'
          ? record.soldPrice
          : Number.parseFloat(String(record.soldPrice));

    validItems.push({
      id,
      name,
      purchaseDate,
      purchasePrice,
      status,
      replacementOfId:
        typeof record.replacementOfId === 'string' ? record.replacementOfId.trim() : '',
      soldDate,
      soldPrice:
        status === 'sold' && rawSoldPrice !== null && Number.isFinite(rawSoldPrice) && rawSoldPrice >= 0
          ? rawSoldPrice
          : null,
      retiredDate,
      createdAt: typeof record.createdAt === 'string' ? record.createdAt : nowIso,
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : nowIso,
    });
  }

  return {
    items: resolveReplacementLinks(validItems, existingItems),
    skippedCount,
  };
}

export function sanitizeItems(rawList: unknown[]): Item[] {
  return sanitizeItemsWithReport(rawList).items;
}

export function loadStoredItems(): { items: Item[]; hasStoredKey: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      return { items: [], hasStoredKey: false };
    }
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
    return { items: sanitizeItems(list), hasStoredKey: true };
  } catch (error) {
    console.error('读取本地数据失败:', error);
    return { items: [], hasStoredKey: false };
  }
}

export function saveStoredItems(items: Item[]): void {
  try {
    const payload = {
      version: 1,
      items,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    localStorage.setItem(INITIALIZED_KEY, '1');
  } catch (error) {
    console.error('保存本地数据失败:', error);
  }
}

export function hasBeenInitialized(): boolean {
  try {
    return localStorage.getItem(INITIALIZED_KEY) === '1' || localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export async function fetchDefaultTemplate(): Promise<Item[]> {
  const response = await fetch(DEFAULT_TEMPLATE_URL, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error('无法加载默认模板文件');
  }
  const data = await response.json();
  const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  return sanitizeItems(list);
}

export function loadCollapsedGroups(): Set<string> {
  try {
    const raw = localStorage.getItem(GROUP_STATE_KEY);
    if (!raw) return new Set();
    const data = JSON.parse(raw);
    if (Array.isArray(data?.collapsed)) {
      return new Set(data.collapsed.filter((id: unknown): id is string => typeof id === 'string'));
    }
    return new Set();
  } catch {
    return new Set();
  }
}

export function saveCollapsedGroups(collapsed: Set<string>): void {
  try {
    localStorage.setItem(GROUP_STATE_KEY, JSON.stringify({ collapsed: Array.from(collapsed) }));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadViewMode(): ViewMode {
  try {
    const raw = localStorage.getItem(VIEW_STATE_KEY);
    if (!raw) return 'list';
    const data = JSON.parse(raw);
    return data?.view === 'timeline' ? 'timeline' : 'list';
  } catch {
    return 'list';
  }
}

export function saveViewMode(view: ViewMode): void {
  try {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ view }));
  } catch {
    // Ignore
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 150);
}

export function exportItemsToJson(items: Item[]): void {
  const payload = {
    version: 1,
    items,
    exportedAt: new Date().toISOString(),
  };
  const content = JSON.stringify(payload, null, 2);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, `daily-cost-backup-${todayString()}.json`);
}

export function parseImportedJson(
  text: string,
  existingItems: Item[] = [],
): { ok: true; items: Item[]; skippedCount: number } | { ok: false; message: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, message: '文件解析失败，请确认是有效的 JSON 文件。' };
  }

  const rawList = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)
      ? (data as { items: unknown[] }).items
      : [];

  const { items: sanitized, skippedCount } = sanitizeItemsWithReport(rawList, existingItems);
  if (!sanitized.length) {
    return { ok: false, message: '文件中未找到有效的物品记录。' };
  }

  return { ok: true, items: sanitized, skippedCount };
}
