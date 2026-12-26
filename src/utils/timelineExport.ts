import type { ItemGroup } from '../types/item';
import { formatCurrency } from './cost';
import { buildYearTicks, diffDays, parseDateAtMidnight, todayString } from './date';
import { triggerBlobDownload } from './storage';

export interface TimelineLaneExportData {
  group: ItemGroup;
  color: string;
  dailyCost: number | null;
  spanStartDate: string | null;
  spanEndDate: string | null;
  nodes: Array<{
    name: string;
    purchaseDate: string;
  }>;
}

export interface TimelineExportPayload {
  lanes: TimelineLaneExportData[];
  minDate: Date;
  maxDate: Date;
  minDateStr: string;
  maxDateStr: string;
  totalDays: number;
  axisWidth: number;
  laneGap: number;
  isDark: boolean;
}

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
    // Full-width / CJK characters are roughly 1em; ASCII roughly 0.6em
    width += ch.charCodeAt(0) > 0x2e80 ? fontSize * 1.05 : fontSize * 0.62;
  }
  return width;
}

/**
 * Builds a clean, standalone pure SVG (no foreignObject) so it never taints canvas
 * and renders sharply on Safari, iOS, Chrome, and Firefox.
 */
export function buildStandaloneTimelineSvg(payload: TimelineExportPayload): {
  svg: string;
  width: number;
  height: number;
} {
  const {
    lanes,
    minDate,
    maxDate,
    minDateStr,
    maxDateStr,
    totalDays,
    axisWidth: requestedAxisWidth,
    laneGap,
    isDark,
  } = payload;

  const maxTitleWidth = lanes.reduce(
    (max, lane) => Math.max(max, estimateTextWidth(lane.group.title, 12)),
    0,
  );
  const maxCostWidth = lanes.reduce((max, lane) => {
    const label = lane.dailyCost !== null ? `${formatCurrency(lane.dailyCost)}/天` : '';
    return Math.max(max, estimateTextWidth(label, 11.5));
  }, 0);

  const leftPadding = Math.round(Math.max(132, Math.min(260, maxTitleWidth + 30)));
  const rightPadding = Math.round(Math.max(112, Math.min(200, maxCostWidth + 30)));
  const axisWidth = Math.max(640, Math.round(requestedAxisWidth));

  const headerHeight = 76;
  const topOffset = headerHeight + 40;
  const bottomPadding = 68;
  const width = Math.max(960, Math.round(leftPadding + axisWidth + rightPadding));
  const height = Math.round(topOffset + Math.max(0, lanes.length - 1) * laneGap + bottomPadding);

  const bg = isDark ? '#0D1117' : '#FFFFFF';
  const ink = isDark ? '#F1F5F9' : '#0F172A';
  const muted = isDark ? '#94A3B8' : '#64748B';
  const grid = isDark ? '#1E293B' : '#E2E8F0';
  const axisLine = isDark ? '#334155' : '#CBD5E1';
  const dotRing = isDark ? '#0D1117' : '#FFFFFF';

  const toX = (date: Date) => leftPadding + (diffDays(minDate, date) / totalDays) * axisWidth;

  const yearTicks = buildYearTicks(minDate, maxDate)
    .map((tick) => {
      const x = toX(tick.date);
      return `
        <line x1="${x.toFixed(1)}" y1="${headerHeight + 8}" x2="${x.toFixed(1)}" y2="${height - 28}" stroke="${grid}" stroke-width="1" stroke-dasharray="3 3" />
        <text x="${x.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="${muted}" font-size="11" font-family="${MONO_FONT}">${tick.label}</text>
      `;
    })
    .join('');

  const lanesSvg = lanes
    .map((lane, index) => {
      const y = topOffset + index * laneGap;
      const costText = lane.dailyCost !== null ? `${formatCurrency(lane.dailyCost)}/天` : '';

      const shiftedNodes = lane.nodes
        .map((node) => {
          const itemDate = parseDateAtMidnight(node.purchaseDate);
          if (!itemDate) return null;
          return { ...node, x: toX(itemDate), y };
        })
        .filter((node): node is NonNullable<typeof node> => node !== null)
        .sort((a, b) => a.x - b.x);

      let spanSvg = '';
      const spanStart = parseDateAtMidnight(lane.spanStartDate);
      const spanEnd = parseDateAtMidnight(lane.spanEndDate);
      if (spanStart && spanEnd) {
        const x1 = toX(spanStart);
        const x2 = Math.max(x1 + 2, toX(spanEnd));
        spanSvg = `<line x1="${x1.toFixed(1)}" y1="${y}" x2="${x2.toFixed(1)}" y2="${y}" stroke="${lane.color}" stroke-width="4" stroke-linecap="round" opacity="0.24" />`;
      }

      let pathSvg = '';
      if (shiftedNodes.length >= 2) {
        const arcLift = -(20 + (index % 3) * 5);
        let d = `M ${shiftedNodes[0].x.toFixed(1)} ${y.toFixed(1)}`;
        for (let i = 1; i < shiftedNodes.length; i += 1) {
          const prev = shiftedNodes[i - 1];
          const curr = shiftedNodes[i];
          const delta = Math.max(20, Math.min(85, (curr.x - prev.x) * 0.4));
          const cy = y + arcLift;
          d += ` C ${(prev.x + delta).toFixed(1)} ${cy.toFixed(1)} ${(curr.x - delta).toFixed(1)} ${cy.toFixed(1)} ${curr.x.toFixed(1)} ${y.toFixed(1)}`;
        }
        pathSvg = `<path d="${d}" fill="none" stroke="${lane.color}" stroke-width="2.2" stroke-linecap="round" opacity="0.9" />`;
      }

      let lastX = -Infinity;
      let staggerStep = 0;
      const nodesSvg = shiftedNodes
        .map((node) => {
          if (node.x - lastX < 74) {
            staggerStep = (staggerStep + 1) % 3;
          } else {
            staggerStep = 0;
          }
          lastX = node.x;
          const labelY = y + 19 + staggerStep * 13;
          return `
            <circle cx="${node.x.toFixed(1)}" cy="${y.toFixed(1)}" r="5.5" fill="${lane.color}" stroke="${dotRing}" stroke-width="2.5" />
            <text x="${node.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" fill="${muted}" font-size="10.5" font-family="${SANS_FONT}">${escapeXml(node.name)}</text>
          `;
        })
        .join('');

      return `
        <line x1="${leftPadding}" y1="${y}" x2="${leftPadding + axisWidth}" y2="${y}" stroke="${axisLine}" stroke-width="1.5" />
        ${spanSvg}
        <text x="${leftPadding - 14}" y="${y + 4}" text-anchor="end" fill="${ink}" font-size="12" font-weight="600" font-family="${SANS_FONT}">${escapeXml(lane.group.title)}</text>
        <text x="${leftPadding + axisWidth + 14}" y="${y + 4}" text-anchor="start" fill="${lane.color}" font-size="11.5" font-weight="600" font-family="${MONO_FONT}">${escapeXml(costText)}</text>
        ${pathSvg}
        ${nodesSvg}
      `;
    })
    .join('');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${bg}" />
  <text x="32" y="34" fill="${ink}" font-size="18" font-weight="700" font-family="${SANS_FONT}">Daily Cost Tool · 物品升级时间线</text>
  <text x="32" y="54" fill="${muted}" font-size="12" font-family="${MONO_FONT}">${escapeXml(minDateStr)} ~ ${escapeXml(maxDateStr)} · 导出于 ${todayString()}</text>
  <line x1="32" y1="${headerHeight - 6}" x2="${width - 32}" y2="${headerHeight - 6}" stroke="${grid}" stroke-width="1" />
  ${yearTicks}
  ${lanesSvg}
</svg>`;

  return { svg, width, height };
}

export async function exportTimelineToPng(
  payload: TimelineExportPayload,
): Promise<'png' | 'svg'> {
  const { svg, width, height } = buildStandaloneTimelineSvg(payload);
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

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
      triggerBlobDownload(pngBlob, `daily-cost-timeline-${todayString()}.png`);
      return 'png';
    }
    throw new Error('无法生成 PNG');
  } catch {
    triggerBlobDownload(svgBlob, `daily-cost-timeline-${todayString()}.svg`);
    return 'svg';
  } finally {
    URL.revokeObjectURL(url);
  }
}
