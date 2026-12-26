import type { Item, ItemGroup } from '../types/item';
import type { BurnChartMode, BurnScaleMode } from '../components/timeline/BurnRateChart';
import type { DepreciationScaleMode } from '../components/timeline/DepreciationChart';
import type { GanttColorMode } from '../components/timeline/GanttTimeline';
import type { MetroSortOrder } from '../components/timeline/MetroChronicle';
import {
  type EnrichedGroup,
  type TimelineBounds,
  buildPortfolioBurnSeries,
  computeBurnCap,
  getHeatColor,
  getItemSpanMs,
  getLaneColor,
  getShortItemName,
} from '../components/timeline/timelineUtils';
import {
  STATUS_LABELS,
  buildGroupCostSeries,
  calculateItemCost,
  formatCompactCurrency,
  formatCurrency,
} from './cost';
import {
  DAY_MS,
  buildYearTicks,
  formatShortDuration,
  parseDateAtMidnight,
  toUtcDayMs,
  todayString,
} from './date';
import { triggerBlobDownload } from './storage';

export type TimelineExportPayload =
  | {
      mode: 'gantt';
      enrichedGroups: EnrichedGroup[];
      bounds: TimelineBounds;
      itemsById: Map<string, Item>;
      todayStr: string;
      colorMode: GanttColorMode;
      isDark: boolean;
    }
  | {
      mode: 'tracks';
      enrichedGroups: EnrichedGroup[];
      bounds: TimelineBounds;
      todayStr: string;
      isDark: boolean;
    }
  | {
      mode: 'burn';
      items: Item[];
      groups: ItemGroup[];
      enrichedGroups: EnrichedGroup[];
      itemsById: Map<string, Item>;
      bounds: TimelineBounds;
      todayStr: string;
      chartMode: BurnChartMode;
      scaleMode: BurnScaleMode;
      isDark: boolean;
    }
  | {
      mode: 'depreciation';
      enrichedGroups: EnrichedGroup[];
      itemsById: Map<string, Item>;
      todayStr: string;
      filterGroupId: string;
      scaleMode: DepreciationScaleMode;
      targetDailyCost: number;
      isDark: boolean;
    }
  | {
      mode: 'metro';
      items: Item[];
      enrichedGroups: EnrichedGroup[];
      itemsById: Map<string, Item>;
      todayStr: string;
      order: MetroSortOrder;
      filterGroupId: string | null;
      isDark: boolean;
    };

const SANS_FONT =
  "'Plus Jakarta Sans', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif";
const MONO_FONT =
  "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function estimateTextWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 0x2e80 ? fontSize * 1.05 : fontSize * 0.62;
  }
  return width;
}

function getThemeColors(isDark: boolean) {
  return {
    bg: isDark ? '#0D1117' : '#FFFFFF',
    cardBg: isDark ? '#161B22' : '#FFFFFF',
    softBg: isDark ? '#12171E' : '#F8FAFC',
    ink: isDark ? '#F1F5F9' : '#0F172A',
    muted: isDark ? '#94A3B8' : '#64748B',
    subtle: isDark ? '#64748B' : '#94A3B8',
    grid: isDark ? '#1E293B' : '#E2E8F0',
    axisLine: isDark ? '#334155' : '#CBD5E1',
    accent: isDark ? '#2DD4BF' : '#0F766E',
  };
}

function buildGanttSvg(
  payload: Extract<TimelineExportPayload, { mode: 'gantt' }>,
): { svg: string; width: number; height: number } {
  const { enrichedGroups, bounds, itemsById, todayStr, colorMode, isDark } = payload;
  const c = getThemeColors(isDark);

  const maxTitleW = enrichedGroups.reduce(
    (m, eg) => Math.max(m, estimateTextWidth(eg.group.title, 12.5)),
    0,
  );
  const maxCostW = enrichedGroups.reduce((m, eg) => {
    const label = eg.dailyCost !== null ? `${formatCurrency(eg.dailyCost)}/天` : '';
    return Math.max(m, estimateTextWidth(label, 11.5));
  }, 0);

  const leftPad = Math.round(Math.max(148, Math.min(260, maxTitleW + 36)));
  const rightPad = Math.round(Math.max(114, Math.min(200, maxCostW + 30)));
  const axisW = 860;
  const width = leftPad + axisW + rightPad;
  const headerH = 78;
  const spanMs = Math.max(DAY_MS, bounds.maxMs - bounds.minMs);
  const toX = (ms: number) => leftPad + ((ms - bounds.minMs) / spanMs) * axisW;

  let curY = headerH + 34;
  const laneBlocks = enrichedGroups.map((eg) => {
    const subEnds: number[] = [];
    const placed = eg.chronological
      .map((item) => {
        const span = getItemSpanMs(item, todayStr);
        if (!span) return null;
        const calc = calculateItemCost(item, itemsById, todayStr);
        let sub = 0;
        while (sub < subEnds.length && span.startMs < subEnds[sub] - 2 * DAY_MS) sub += 1;
        subEnds[sub] = span.endMs;
        return { item, span, calc, sub };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);

    const rows = Math.max(1, subEnds.length);
    const laneH = rows === 1 ? 66 : 66 + (rows - 1) * 34;
    const y0 = curY;
    curY += laneH;
    return { eg, placed, y0, laneH, midY: y0 + laneH / 2 };
  });

  const height = curY + 46;

  const yearSvg = buildYearTicks(bounds.minDate, bounds.maxDate)
    .map((tick) => {
      const x = toX(toUtcDayMs(tick.date));
      return `
        <line x1="${x.toFixed(1)}" y1="${headerH + 10}" x2="${x.toFixed(1)}" y2="${height - 28}" stroke="${c.grid}" stroke-dasharray="3 3" />
        <text x="${x.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="${c.muted}" font-size="11" font-family="${MONO_FONT}">${tick.label}</text>
      `;
    })
    .join('');

  const lanesSvg = laneBlocks
    .map(({ eg, placed, y0, laneH, midY }) => {
      const posById = new Map<string, { x1: number; x2: number; cy: number }>();
      const positioned = placed.map((entry) => {
        const x1 = toX(entry.span.startMs);
        const x2 = Math.max(x1 + 14, toX(entry.span.endMs));
        const cy = y0 + 28 + entry.sub * 32;
        posById.set(entry.item.id, { x1, x2, cy });
        return { ...entry, x1, x2, cy };
      });

      const connectors = positioned
        .map((p) => {
          if (!p.item.replacementOfId) return '';
          const prev = posById.get(p.item.replacementOfId);
          if (!prev) return '';
          const midX = (prev.x2 + p.x1) / 2;
          return `<path d="M ${prev.x2.toFixed(1)} ${prev.cy.toFixed(1)} C ${midX.toFixed(1)} ${prev.cy.toFixed(1)} ${midX.toFixed(1)} ${p.cy.toFixed(1)} ${p.x1.toFixed(1)} ${p.cy.toFixed(1)}" fill="none" stroke="${c.subtle}" stroke-width="1.3" stroke-dasharray="2.5 2.5" opacity="0.7" />`;
        })
        .join('');

      const capsules = positioned
        .map(({ item, calc, x1, x2, cy }) => {
          const w = x2 - x1;
          const h = 24;
          const fill = colorMode === 'heat' && calc.ok ? getHeatColor(calc.dailyCost) : eg.color;
          const opacity = item.status === 'retired' ? 0.56 : item.status === 'sold' ? 0.85 : 1;
          const shortName = getShortItemName(item.name, eg.group.title);
          const label = w >= 124 ? item.name : shortName;
          const textSvg =
            w >= 66
              ? `<text x="${(x1 + 10).toFixed(1)}" y="${(cy + 4).toFixed(1)}" fill="#FFFFFF" font-size="11" font-weight="600" font-family="${SANS_FONT}">${escapeXml(label)}</text>`
              : `<text x="${(x1 + w / 2).toFixed(1)}" y="${(cy - 15).toFixed(1)}" text-anchor="middle" fill="${c.muted}" font-size="10" font-weight="600" font-family="${SANS_FONT}">${escapeXml(shortName)}</text>`;
          const tailSvg =
            item.status === 'active'
              ? `<circle cx="${(x2 - 8).toFixed(1)}" cy="${cy.toFixed(1)}" r="3.8" fill="#FFFFFF" />`
              : item.status === 'sold' && item.soldPrice !== null && w >= 145
                ? `<text x="${(x2 - 9).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="end" fill="rgba(255,255,255,0.88)" font-size="10" font-family="${MONO_FONT}">回血${escapeXml(formatCompactCurrency(item.soldPrice))}</text>`
                : '';

          return `
            <rect x="${x1.toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="12" fill="${fill}" fill-opacity="${opacity}" ${item.status === 'retired' ? `stroke="${fill}" stroke-dasharray="4 3" stroke-width="1.5"` : ''} />
            ${textSvg}
            ${tailSvg}
          `;
        })
        .join('');

      const costText = eg.dailyCost !== null ? `${formatCurrency(eg.dailyCost)}/天` : '';
      return `
        <line x1="20" y1="${y0 + laneH}" x2="${width - 20}" y2="${y0 + laneH}" stroke="${c.grid}" opacity="0.6" />
        <text x="${leftPad - 14}" y="${midY - 3}" text-anchor="end" fill="${c.ink}" font-size="12.5" font-weight="600" font-family="${SANS_FONT}">${escapeXml(eg.group.title)}</text>
        <text x="${leftPad - 14}" y="${midY + 13}" text-anchor="end" fill="${c.muted}" font-size="10.5" font-family="${MONO_FONT}">${eg.group.items.length} 代 · ${escapeXml(formatShortDuration(eg.totalDays))}</text>
        <text x="${leftPad + axisW + 14}" y="${midY + 4}" text-anchor="start" fill="${eg.color}" font-size="11.5" font-weight="600" font-family="${MONO_FONT}">${escapeXml(costText)}</text>
        ${connectors}
        ${capsules}
      `;
    })
    .join('');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${c.bg}" />
  <text x="32" y="34" fill="${c.ink}" font-size="18" font-weight="700" font-family="${SANS_FONT}">Daily Cost Tool · 物品服役胶囊时间线</text>
  <text x="32" y="54" fill="${c.muted}" font-size="12" font-family="${MONO_FONT}">${escapeXml(bounds.minDateStr)} ~ ${escapeXml(bounds.maxDateStr)} · ${colorMode === 'heat' ? '性价比色温视图' : '系列配色视图'} · 导出于 ${todayString()}</text>
  <line x1="32" y1="${headerH - 6}" x2="${width - 32}" y2="${headerH - 6}" stroke="${c.grid}" />
  ${yearSvg}
  ${lanesSvg}
</svg>`;
  return { svg, width, height };
}

function buildTracksSvg(
  payload: Extract<TimelineExportPayload, { mode: 'tracks' }>,
): { svg: string; width: number; height: number } {
  const { enrichedGroups, bounds, todayStr, isDark } = payload;
  const c = getThemeColors(isDark);

  const leftPad = 210;
  const rightPad = 36;
  const axisW = 860;
  const width = leftPad + axisW + rightPad;
  const headerH = 78;
  const rowH = 78;
  const height = headerH + 34 + enrichedGroups.length * rowH + 30;
  const spanMs = Math.max(DAY_MS, bounds.maxMs - bounds.minMs);
  const toX = (ms: number) => leftPad + 16 + ((ms - bounds.minMs) / spanMs) * (axisW - 32);

  const yearSvg = buildYearTicks(bounds.minDate, bounds.maxDate)
    .map((tick) => {
      const x = toX(toUtcDayMs(tick.date));
      return `
        <line x1="${x.toFixed(1)}" y1="${headerH + 14}" x2="${x.toFixed(1)}" y2="${height - 24}" stroke="${c.grid}" stroke-dasharray="3 3" />
        <text x="${x.toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="${c.muted}" font-size="11" font-family="${MONO_FONT}">${tick.label}</text>
      `;
    })
    .join('');

  const rowsSvg = enrichedGroups
    .map((eg, idx) => {
      const y0 = headerH + 24 + idx * rowH;
      const axisY = y0 + 54;
      const series = buildGroupCostSeries(eg.group.items, bounds.minDate, bounds.maxDate, todayStr);
      let curveSvg = '';
      if (series.length >= 2) {
        const costs = series.map((p) => p.cost);
        const curCost = costs[costs.length - 1];
        let lo = curCost * 0.8;
        let hi = Math.max(...costs.slice(1)) * 1.15;
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
          lo = Math.min(...costs);
          hi = Math.max(...costs);
        }
        if (lo > hi) [lo, hi] = [hi, lo];
        if (lo === hi) {
          lo -= 1;
          hi += 1;
        }
        const pts = series.map((p) => {
          const x = toX(p.timestamp);
          const t = Math.min(1, Math.max(0, (p.cost - lo) / (hi - lo)));
          const eased = Math.log1p(t * 9) / Math.log1p(9);
          const y = axisY - 8 - eased * 38;
          return { x, y };
        });
        const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${axisY} L ${pts[0].x.toFixed(1)} ${axisY} Z`;
        curveSvg = `
          <path d="${areaD}" fill="${eg.color}" fill-opacity="0.14" />
          <path d="${lineD}" fill="none" stroke="${eg.color}" stroke-width="1.8" stroke-opacity="0.85" />
        `;
      }

      const nodesSvg = eg.chronological
        .map((item) => {
          const d = parseDateAtMidnight(item.purchaseDate);
          if (!d) return '';
          const x = toX(toUtcDayMs(d));
          const short = getShortItemName(item.name, eg.group.title);
          return `
            <circle cx="${x.toFixed(1)}" cy="${axisY}" r="4.5" fill="${eg.color}" stroke="${c.bg}" stroke-width="2" />
            <text x="${x.toFixed(1)}" y="${axisY + 15}" text-anchor="middle" fill="${c.muted}" font-size="10" font-family="${SANS_FONT}">${escapeXml(short)}</text>
          `;
        })
        .join('');

      return `
        <line x1="24" y1="${y0 + rowH}" x2="${width - 24}" y2="${y0 + rowH}" stroke="${c.grid}" opacity="0.6" />
        <circle cx="34" cy="${y0 + 30}" r="4" fill="${eg.color}" />
        <text x="46" y="${y0 + 34}" fill="${c.ink}" font-size="13" font-weight="600" font-family="${SANS_FONT}">${escapeXml(eg.group.title)}</text>
        <text x="46" y="${y0 + 50}" fill="${eg.color}" font-size="11.5" font-weight="600" font-family="${MONO_FONT}">${eg.dailyCost !== null ? `${formatCurrency(eg.dailyCost)}/天` : '—'}</text>
        <text x="46" y="${y0 + 64}" fill="${c.muted}" font-size="10.5" font-family="${MONO_FONT}">净投入 ${escapeXml(formatCompactCurrency(eg.netCost))} · ${eg.group.items.length} 代</text>
        <line x1="${leftPad}" y1="${y0}" x2="${leftPad}" y2="${y0 + rowH}" stroke="${c.grid}" />
        <line x1="${leftPad + 16}" y1="${axisY}" x2="${width - rightPad - 16}" y2="${axisY}" stroke="${c.axisLine}" />
        ${curveSvg}
        ${nodesSvg}
      `;
    })
    .join('');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${c.bg}" />
  <text x="32" y="34" fill="${c.ink}" font-size="18" font-weight="700" font-family="${SANS_FONT}">Daily Cost Tool · 多轨历史日均成本曲线</text>
  <text x="32" y="54" fill="${c.muted}" font-size="12" font-family="${MONO_FONT}">${escapeXml(bounds.minDateStr)} ~ ${escapeXml(bounds.maxDateStr)} · 导出于 ${todayString()}</text>
  <line x1="32" y1="${headerH - 6}" x2="${width - 32}" y2="${headerH - 6}" stroke="${c.grid}" />
  ${yearSvg}
  ${rowsSvg}
</svg>`;
  return { svg, width, height };
}

function buildBurnSvg(
  payload: Extract<TimelineExportPayload, { mode: 'burn' }>,
): { svg: string; width: number; height: number } {
  const { items, groups, enrichedGroups, itemsById, bounds, todayStr, chartMode, scaleMode, isDark } =
    payload;
  const c = getThemeColors(isDark);
  const series = buildPortfolioBurnSeries(items, groups, itemsById, bounds, todayStr);
  const width = 1120;
  const height = 460;
  const padL = 70;
  const padR = 32;
  const padT = 104;
  const padB = 52;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const spanMs = Math.max(DAY_MS, bounds.maxMs - bounds.minMs);
  const toX = (ms: number) => padL + ((ms - bounds.minMs) / spanMs) * innerW;

  const cap = computeBurnCap(series);
  const toY = (val: number) => {
    const clamped = Math.min(cap, Math.max(0, val));
    const t = scaleMode === 'sqrt' ? Math.sqrt(clamped) / Math.sqrt(cap) : clamped / cap;
    return padT + innerH - t * innerH;
  };

  const yTicks = Array.from(
    new Set(
      scaleMode === 'sqrt'
        ? [0, Math.round(cap * 0.05), Math.round(cap * 0.15), Math.round(cap * 0.35), Math.round(cap * 0.65), cap]
        : [0, Math.round(cap * 0.2), Math.round(cap * 0.4), Math.round(cap * 0.6), Math.round(cap * 0.8), cap],
    ),
  ).sort((a, b) => a - b);

  const ySvg = yTicks
    .map((v) => {
      const y = toY(v);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="${c.grid}" />
        <text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${c.muted}" font-size="11" font-family="${MONO_FONT}">¥${v}${v === cap ? '+' : ''}</text>
      `;
    })
    .join('');

  const xSvg = buildYearTicks(bounds.minDate, bounds.maxDate)
    .map((tick) => {
      const x = toX(toUtcDayMs(tick.date));
      return `
        <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + innerH}" stroke="${c.grid}" stroke-dasharray="3 3" />
        <text x="${x.toFixed(1)}" y="${height - 18}" text-anchor="middle" fill="${c.muted}" font-size="11" font-family="${MONO_FONT}">${tick.label}</text>
      `;
    })
    .join('');

  let dataSvg = '';
  if (series.length >= 2) {
    if (chartMode === 'stacked') {
      const baselines = series.map(() => 0);
      dataSvg = enrichedGroups
        .map((eg) => {
          const top: string[] = [];
          const bot: string[] = [];
          series.forEach((pt, idx) => {
            const x = toX(pt.ms);
            const v0 = baselines[idx];
            const v1 = v0 + (pt.byGroup[eg.group.id] ?? 0);
            baselines[idx] = v1;
            bot.push(`${x.toFixed(1)} ${toY(v0).toFixed(1)}`);
            top.push(`${x.toFixed(1)} ${toY(v1).toFixed(1)}`);
          });
          const d = `M ${top[0]} ${top.slice(1).map((p) => `L ${p}`).join(' ')} ${bot.reverse().map((p) => `L ${p}`).join(' ')} Z`;
          return `<path d="${d}" fill="${eg.color}" fill-opacity="0.34" stroke="${eg.color}" stroke-width="1.3" stroke-opacity="0.85" />`;
        })
        .join('');
    } else {
      dataSvg = enrichedGroups
        .map((eg) => {
          const d = series
            .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${toX(pt.ms).toFixed(1)} ${toY(pt.byGroup[eg.group.id] ?? 0).toFixed(1)}`)
            .join(' ');
          return `<path d="${d}" fill="none" stroke="${eg.color}" stroke-width="2" />`;
        })
        .join('');
    }
  }

  let lx = 32;
  const legendSvg = enrichedGroups
    .map((eg) => {
      const itemW = estimateTextWidth(eg.group.title, 11.5) + 28;
      const out = `<circle cx="${lx + 5}" cy="84" r="4" fill="${eg.color}" /><text x="${lx + 14}" y="88" fill="${c.muted}" font-size="11.5" font-family="${SANS_FONT}">${escapeXml(eg.group.title)}</text>`;
      lx += itemW;
      return out;
    })
    .join('');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${c.bg}" />
  <text x="32" y="34" fill="${c.ink}" font-size="18" font-weight="700" font-family="${SANS_FONT}">Daily Cost Tool · 全局日均支出山脉图</text>
  <text x="32" y="54" fill="${c.muted}" font-size="12" font-family="${MONO_FONT}">${escapeXml(bounds.minDateStr)} ~ ${escapeXml(bounds.maxDateStr)} · ${chartMode === 'stacked' ? '堆叠总开销' : '分系列折线'} · 导出于 ${todayString()}</text>
  ${legendSvg}
  ${ySvg}
  ${xSvg}
  ${dataSvg}
  <line x1="${padL}" y1="${padT + innerH}" x2="${width - padR}" y2="${padT + innerH}" stroke="${c.axisLine}" />
</svg>`;
  return { svg, width, height };
}

function buildDepreciationSvg(
  payload: Extract<TimelineExportPayload, { mode: 'depreciation' }>,
): { svg: string; width: number; height: number } {
  const { enrichedGroups, itemsById, todayStr, filterGroupId, scaleMode, targetDailyCost, isDark } =
    payload;
  const c = getThemeColors(isDark);

  const sourceList =
    filterGroupId === 'all'
      ? enrichedGroups.flatMap((eg) => eg.group.items.slice(0, 2).map((item) => ({ item, color: eg.color })))
      : enrichedGroups
          .filter((eg) => eg.group.id === filterGroupId)
          .flatMap((eg) => eg.chronological.map((item, idx) => ({ item, color: getLaneColor(idx) })));

  const plotted = sourceList
    .map(({ item, color }) => {
      const calc = calculateItemCost(item, itemsById, todayStr);
      if (!calc.ok) return null;
      return {
        item,
        color,
        days: calc.days,
        dailyCost: calc.dailyCost,
        curveNumerator: Math.max(0, item.status === 'sold' ? calc.adjustedPurchasePrice : calc.netCost),
      };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null);

  const width = 1120;
  const height = 460;
  const padL = 70;
  const padR = 140;
  const padT = 92;
  const padB = 52;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const maxDays = Math.max(365, ...plotted.map((p) => p.days));
  const toX = (d: number) => padL + (d / maxDays) * innerW;

  const minC = 0.5;
  const maxC = Math.min(
    120,
    Math.ceil(Math.max(30, targetDailyCost * 1.4, ...plotted.map((p) => Math.min(120, Math.max(1, p.dailyCost * 2.5)))) / 10) * 10,
  );
  const toY = (cost: number) => {
    const clamped = Math.min(maxC, Math.max(minC, cost));
    const t =
      scaleMode === 'log'
        ? (Math.log(clamped) - Math.log(minC)) / (Math.log(maxC) - Math.log(minC))
        : (clamped - minC) / (maxC - minC);
    return padT + innerH - t * innerH;
  };

  const yTicks =
    scaleMode === 'log'
      ? [0.5, 1, 2, 5, 10, 20, 50, 100].filter((v) => v <= maxC)
      : [1, Math.round(maxC * 0.2), Math.round(maxC * 0.4), Math.round(maxC * 0.6), Math.round(maxC * 0.8), maxC];

  const ySvg = yTicks
    .map((v) => {
      const y = toY(v);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="${c.grid}" /><text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${c.muted}" font-size="11" font-family="${MONO_FONT}">¥${v}</text>`;
    })
    .join('');

  const dayStep = maxDays > 900 ? 365 : 180;
  const xTicksSvg: string[] = [];
  for (let d = 0; d <= maxDays; d += dayStep) {
    const x = toX(d);
    const label = d === 0 ? '第1天' : d % 365 === 0 ? `${d / 365}年` : `${d}天`;
    xTicksSvg.push(`<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + innerH}" stroke="${c.grid}" stroke-dasharray="3 3" /><text x="${x.toFixed(1)}" y="${height - 18}" text-anchor="middle" fill="${c.muted}" font-size="11" font-family="${MONO_FONT}">${label}</text>`);
  }

  const targetY = toY(targetDailyCost);
  const curvesSvg = plotted
    .map((p) => {
      const segs: string[] = [];
      for (let s = 0; s <= 48; s += 1) {
        const day = Math.max(1, Math.round(1 + (s / 48) * Math.max(0, p.days - 1)));
        segs.push(`${s === 0 ? 'M' : 'L'} ${toX(day).toFixed(1)} ${toY(p.curveNumerator / day).toFixed(1)}`);
      }
      const ex = toX(p.days);
      const ey = toY(Math.max(minC, p.dailyCost));
      return `
        <path d="${segs.join(' ')}" fill="none" stroke="${p.color}" stroke-width="${p.item.status === 'active' ? 2.4 : 1.7}" opacity="${p.item.status === 'active' ? 0.95 : 0.62}" />
        <circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="4.5" fill="${p.color}" stroke="${c.bg}" stroke-width="2" />
        <text x="${(ex + 8).toFixed(1)}" y="${(ey + 3.5).toFixed(1)}" fill="${p.color}" font-size="10.5" font-weight="600" font-family="${SANS_FONT}">${escapeXml(p.item.name)}</text>
      `;
    })
    .join('');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${c.bg}" />
  <text x="32" y="34" fill="${c.ink}" font-size="18" font-weight="700" font-family="${SANS_FONT}">Daily Cost Tool · T=0 回本衰减曲线横评</text>
  <text x="32" y="54" fill="${c.muted}" font-size="12" font-family="${MONO_FONT}">对齐“买入第 1 天” · 目标线 ¥${targetDailyCost}/天 · 导出于 ${todayString()}</text>
  <line x1="32" y1="70" x2="${width - 32}" y2="70" stroke="${c.grid}" />
  ${ySvg}
  ${xTicksSvg.join('')}
  <line x1="${padL}" y1="${targetY.toFixed(1)}" x2="${width - padR}" y2="${targetY.toFixed(1)}" stroke="#E11D48" stroke-width="1.5" stroke-dasharray="6 4" />
  <rect x="${width - padR + 8}" y="${(targetY - 10).toFixed(1)}" width="112" height="20" rx="10" fill="#E11D48" />
  <text x="${width - padR + 64}" y="${(targetY + 3.5).toFixed(1)}" text-anchor="middle" fill="#FFFFFF" font-size="10.5" font-weight="600" font-family="${MONO_FONT}">目标 ¥${targetDailyCost}/天</text>
  ${curvesSvg}
</svg>`;
  return { svg, width, height };
}

function buildMetroPosterSvg(
  payload: Extract<TimelineExportPayload, { mode: 'metro' }>,
): { svg: string; width: number; height: number } {
  const { items, enrichedGroups, itemsById, todayStr, order, filterGroupId, isDark } = payload;
  const c = getThemeColors(isDark);

  const width = 560;
  const padX = 24;
  const laneCount = Math.max(1, enrichedGroups.length);
  const railW = Math.max(60, Math.min(128, 22 + Math.max(0, laneCount - 1) * 16));
  const getLaneX = (idx: number) =>
    laneCount === 1
      ? padX + railW / 2
      : padX + 12 + idx * ((railW - 24) / (laneCount - 1));

  const groupMetaByItemId = new Map<string, { eg: EnrichedGroup; laneIdx: number }>();
  enrichedGroups.forEach((eg, laneIdx) => {
    for (const item of eg.group.items) groupMetaByItemId.set(item.id, { eg, laneIdx });
  });

  const sorted = [...items].sort((a, b) =>
    order === 'desc'
      ? b.purchaseDate.localeCompare(a.purchaseDate)
      : a.purchaseDate.localeCompare(b.purchaseDate),
  );

  const cardX = padX + railW + 14;
  const cardW = width - cardX - padX;
  const cardH = 74;
  const headerH = 92;

  let curY = headerH + 18;
  const yearHeaders: Array<{ year: string; y: number }> = [];
  const placedCards: Array<{
    item: Item;
    eg: EnrichedGroup;
    laneIdx: number;
    y: number;
    cy: number;
  }> = [];

  sorted.forEach((item, idx) => {
    const meta = groupMetaByItemId.get(item.id);
    if (!meta) return;
    const yr = item.purchaseDate.slice(0, 4);
    const prevYr = idx > 0 ? sorted[idx - 1].purchaseDate.slice(0, 4) : '';
    if (yr !== prevYr) {
      if (idx > 0) curY += 10;
      yearHeaders.push({ year: yr, y: curY });
      curY += 28;
    }
    placedCards.push({
      item,
      eg: meta.eg,
      laneIdx: meta.laneIdx,
      y: curY,
      cy: curY + cardH / 2,
    });
    curY += cardH + 10;
  });

  const height = curY + 26;

  // Continuous unbroken vertical metro lines
  const linesSvg = enrichedGroups
    .map((eg, laneIdx) => {
      const ys = placedCards.filter((p) => p.laneIdx === laneIdx).map((p) => p.cy);
      if (!ys.length) return '';
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const cx = getLaneX(laneIdx);
      const dimmed = filterGroupId !== null && filterGroupId !== eg.group.id;
      const tail =
        eg.group.head.status === 'active'
          ? order === 'desc'
            ? `<line x1="${cx.toFixed(1)}" y1="${Math.max(headerH + 8, minY - 22).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${minY.toFixed(1)}" stroke="${eg.color}" stroke-width="2.2" stroke-dasharray="3 3" opacity="${dimmed ? 0.14 : 0.65}" />`
            : `<line x1="${cx.toFixed(1)}" y1="${maxY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${Math.min(height - 12, maxY + 22).toFixed(1)}" stroke="${eg.color}" stroke-width="2.2" stroke-dasharray="3 3" opacity="${dimmed ? 0.14 : 0.65}" />`
          : '';
      const mainLine =
        minY < maxY
          ? `<line x1="${cx.toFixed(1)}" y1="${minY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${maxY.toFixed(1)}" stroke="${eg.color}" stroke-width="${filterGroupId === eg.group.id ? 3.5 : 2.5}" stroke-linecap="round" opacity="${dimmed ? 0.14 : 0.88}" />`
          : '';
      return `${mainLine}${tail}`;
    })
    .join('');

  const yearsSvg = yearHeaders
    .map(
      ({ year, y }) => `
        <rect x="${cardX}" y="${y}" width="48" height="20" rx="10" fill="${c.grid}" />
        <text x="${cardX + 24}" y="${y + 13.5}" text-anchor="middle" fill="${c.ink}" font-size="11" font-weight="700" font-family="${MONO_FONT}">${escapeXml(year)}</text>
        <line x1="${cardX + 56}" y1="${y + 10}" x2="${width - padX}" y2="${y + 10}" stroke="${c.grid}" />
      `,
    )
    .join('');

  const cardsAndStopsSvg = placedCards
    .map(({ item, eg, laneIdx, y, cy }) => {
      const calc = calculateItemCost(item, itemsById, todayStr);
      const cx = getLaneX(laneIdx);
      const dimmed = filterGroupId !== null && filterGroupId !== eg.group.id;
      const op = dimmed ? 0.22 : 1;
      const stopSvg =
        item.status === 'retired'
          ? `<rect x="${(cx - 5).toFixed(1)}" y="${(cy - 5).toFixed(1)}" width="10" height="10" rx="2.5" fill="${eg.color}" stroke="${c.bg}" stroke-width="2" />`
          : `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5.5" fill="${eg.color}" stroke="${c.bg}" stroke-width="2.4" />`;
      const metaLine = `${STATUS_LABELS[item.status]} · ${item.purchaseDate} · ${formatCompactCurrency(item.purchasePrice)}${item.status === 'sold' && item.soldPrice !== null ? ` · 回血 ${formatCompactCurrency(item.soldPrice)}` : ''}`;
      const durationLine = calc.ok ? `服役 ${formatShortDuration(calc.days)}` : calc.message;
      const costText = calc.ok ? `${formatCurrency(calc.dailyCost)}/天` : '—';

      return `
        <g opacity="${op}">
          <line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${cardX - 2}" y2="${cy.toFixed(1)}" stroke="${eg.color}" stroke-width="1.3" stroke-opacity="0.45" />
          ${stopSvg}
          <rect x="${cardX}" y="${y}" width="${cardW}" height="${cardH}" rx="12" fill="${c.cardBg}" stroke="${c.grid}" />
          <text x="${cardX + 14}" y="${y + 24}" fill="${c.ink}" font-size="13.5" font-weight="600" font-family="${SANS_FONT}">${escapeXml(item.name)}</text>
          <text x="${cardX + cardW - 14}" y="${y + 24}" text-anchor="end" fill="${eg.color}" font-size="13" font-weight="700" font-family="${MONO_FONT}">${escapeXml(costText)}</text>
          <text x="${cardX + 14}" y="${y + 44}" fill="${c.muted}" font-size="11" font-family="${MONO_FONT}">${escapeXml(metaLine)}</text>
          <text x="${cardX + 14}" y="${y + 61}" fill="${c.subtle}" font-size="10.5" font-family="${MONO_FONT}">${escapeXml(durationLine)}</text>
        </g>
      `;
    })
    .join('');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${c.bg}" />
  <text x="${padX}" y="34" fill="${c.accent}" font-size="11" font-weight="700" font-family="${MONO_FONT}">DAILY COST TOOL · DIGITAL CHRONICLE</text>
  <text x="${padX}" y="58" fill="${c.ink}" font-size="19" font-weight="700" font-family="${SANS_FONT}">我的 ${items.length} 件物品换代编年史</text>
  <text x="${padX}" y="76" fill="${c.muted}" font-size="11.5" font-family="${MONO_FONT}">${enrichedGroups.length} 条连续升级线 · 导出于 ${todayString()}</text>
  <line x1="${padX}" y1="${headerH - 2}" x2="${width - padX}" y2="${headerH - 2}" stroke="${c.grid}" />
  ${linesSvg}
  ${yearsSvg}
  ${cardsAndStopsSvg}
</svg>`;
  return { svg, width, height };
}

export function buildStandaloneTimelineSvg(payload: TimelineExportPayload): {
  svg: string;
  width: number;
  height: number;
} {
  if (payload.mode === 'gantt') return buildGanttSvg(payload);
  if (payload.mode === 'tracks') return buildTracksSvg(payload);
  if (payload.mode === 'burn') return buildBurnSvg(payload);
  if (payload.mode === 'depreciation') return buildDepreciationSvg(payload);
  return buildMetroPosterSvg(payload);
}

export async function exportTimelineToPng(
  payload: TimelineExportPayload,
): Promise<'png' | 'svg'> {
  const { svg, width, height } = buildStandaloneTimelineSvg(payload);
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const suffix = payload.mode === 'metro' ? 'chronicle' : payload.mode;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('SVG 渲染失败'));
      image.src = url;
    });

    const scale = Math.min(3, Math.max(2, window.devicePixelRatio || 2));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 不可用');
    }

    ctx.scale(scale, scale);
    ctx.fillStyle = payload.isDark ? '#0D1117' : '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png'),
    );

    if (pngBlob) {
      triggerBlobDownload(pngBlob, `daily-cost-${suffix}-${todayString()}.png`);
      return 'png';
    }
    throw new Error('无法生成 PNG');
  } catch {
    triggerBlobDownload(svgBlob, `daily-cost-${suffix}-${todayString()}.svg`);
    return 'svg';
  } finally {
    URL.revokeObjectURL(url);
  }
}
