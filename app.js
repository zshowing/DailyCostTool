const STORAGE_KEY = "daily-cost-tool:v1";
const GROUP_STATE_KEY = "daily-cost-tool:groups:v1";
const VIEW_STATE_KEY = "daily-cost-tool:view:v1";
const DEFAULT_TEMPLATE_URL = "./default-template.json";
const DAY_MS = 24 * 60 * 60 * 1000;

const statusText = {
  active: "使用中",
  sold: "已卖出",
  retired: "已退役",
};

const elements = {
  todayLabel: document.getElementById("todayLabel"),
  clearAllBtn: document.getElementById("clearAllBtn"),
  form: document.getElementById("itemForm"),
  formTitle: document.getElementById("formTitle"),
  submitBtn: document.getElementById("submitBtn"),
  cancelEditBtn: document.getElementById("cancelEditBtn"),
  formError: document.getElementById("formError"),
  itemId: document.getElementById("itemId"),
  name: document.getElementById("name"),
  purchaseDate: document.getElementById("purchaseDate"),
  purchasePrice: document.getElementById("purchasePrice"),
  replacementOfId: document.getElementById("replacementOfId"),
  status: document.getElementById("status"),
  soldFields: document.getElementById("soldFields"),
  soldDate: document.getElementById("soldDate"),
  soldPrice: document.getElementById("soldPrice"),
  retiredFields: document.getElementById("retiredFields"),
  retiredDate: document.getElementById("retiredDate"),
  summaryText: document.getElementById("summaryText"),
  itemTableBody: document.getElementById("itemTableBody"),
  viewTabs: document.getElementById("viewTabs"),
  listPanel: document.getElementById("listPanel"),
  timelinePanel: document.getElementById("timelinePanel"),
  timelineScroll: document.getElementById("timelineScroll"),
  timelineCanvas: document.getElementById("timelineCanvas"),
  timelineLegend: document.getElementById("timelineLegend"),
  exportTemplateBtn: document.getElementById("exportTemplateBtn"),
  importTemplateBtn: document.getElementById("importTemplateBtn"),
  saveTimelineBtn: document.getElementById("saveTimelineBtn"),
};

let items = [];
let editingId = null;
let collapsedGroups = new Set();
let currentView = "list";
let timelineLanes = [];
let activeTimelineGroupId = null;
let timelineSeriesMap = new Map();
let timelineLayout = null;
let lastPointerViewX = null;
let pointerInTimeline = false;
const morphAnimations = new Map();
let isExportingTimeline = false;

init();

async function init() {
  loadItems();
  loadGroupState();
  loadViewState();
  renderToday();
  bindEvents();
  await loadDefaultTemplateIfEmpty();
  renderAll();
}

function bindEvents() {
  elements.status.addEventListener("change", syncStatusFields);
  elements.form.addEventListener("submit", onSubmit);
  elements.cancelEditBtn.addEventListener("click", resetForm);
  elements.clearAllBtn.addEventListener("click", clearAllData);
  elements.itemTableBody.addEventListener("click", onTableAction);
  elements.viewTabs.addEventListener("click", onViewTabClick);
  elements.timelineScroll.addEventListener("pointermove", onTimelineHover);
  elements.timelineScroll.addEventListener("pointerleave", onTimelineLeave);
  elements.timelineScroll.addEventListener("scroll", onTimelineScroll, { passive: true });
  elements.exportTemplateBtn?.addEventListener("click", exportTemplateFile);
  elements.importTemplateBtn?.addEventListener("click", importTemplateFile);
  elements.saveTimelineBtn.addEventListener("click", exportTimelineImage);
}

function onSubmit(event) {
  event.preventDefault();
  elements.formError.textContent = "";

  const draft = buildDraftFromForm();
  const validation = validateItem(draft);
  if (!validation.ok) {
    elements.formError.textContent = validation.message;
    return;
  }

  if (editingId) {
    const index = items.findIndex((item) => item.id === editingId);
    if (index >= 0) {
      items[index] = { ...items[index], ...draft, updatedAt: new Date().toISOString() };
    }
  } else {
    items.unshift({
      ...draft,
      id: createId(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  saveItems();
  renderAll();
  resetForm();
}

function onTableAction(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }
  const action = button.dataset.action;
  const id = button.dataset.id;
  if (!id) {
    return;
  }

  if (action === "edit") {
    startEdit(id);
    return;
  }
  if (action === "delete") {
    deleteItem(id);
  }
  if (action === "toggle-group") {
    toggleGroup(id);
  }
}

function startEdit(id) {
  const item = items.find((entry) => entry.id === id);
  if (!item) {
    return;
  }

  editingId = id;
  elements.formTitle.textContent = "编辑物品";
  elements.submitBtn.textContent = "保存修改";
  elements.cancelEditBtn.classList.remove("hidden");

  elements.itemId.value = item.id;
  elements.name.value = item.name;
  elements.purchaseDate.value = item.purchaseDate;
  elements.purchasePrice.value = item.purchasePrice;
  elements.status.value = item.status;
  refreshReplacementOptions();
  elements.replacementOfId.value = item.replacementOfId || "";
  elements.soldDate.value = item.soldDate || "";
  elements.soldPrice.value = item.soldPrice ?? "";
  elements.retiredDate.value = item.retiredDate || "";
  syncStatusFields();
  elements.formError.textContent = "";
  elements.name.focus();
}

function resetForm() {
  editingId = null;
  elements.form.reset();
  elements.itemId.value = "";
  elements.formTitle.textContent = "新增物品";
  elements.submitBtn.textContent = "新增物品";
  elements.cancelEditBtn.classList.add("hidden");
  elements.status.value = "active";
  syncStatusFields();
  elements.formError.textContent = "";
  refreshReplacementOptions();
}

function deleteItem(id) {
  const item = items.find((entry) => entry.id === id);
  if (!item) {
    return;
  }
  if (!window.confirm(`确认删除「${item.name}」吗？`)) {
    return;
  }

  items = items.filter((entry) => entry.id !== id);
  // 删除后清理已失效的接替引用，避免悬空关系。
  items = items.map((entry) =>
    entry.replacementOfId === id ? { ...entry, replacementOfId: "" } : entry,
  );
  saveItems();
  renderAll();

  if (editingId === id) {
    resetForm();
  }
}

function clearAllData() {
  if (!items.length) {
    return;
  }
  if (!window.confirm("确认清空全部数据吗？此操作不可撤销。")) {
    return;
  }
  items = [];
  saveItems();
  renderAll();
  resetForm();
}

function buildDraftFromForm() {
  const status = elements.status.value;
  const draft = {
    name: elements.name.value.trim(),
    purchaseDate: elements.purchaseDate.value,
    purchasePrice: parseNumber(elements.purchasePrice.value),
    status,
    replacementOfId: elements.replacementOfId.value || "",
    soldDate: "",
    soldPrice: null,
    retiredDate: "",
  };

  if (status === "sold") {
    draft.soldDate = elements.soldDate.value;
    draft.soldPrice = parseNumber(elements.soldPrice.value);
  }

  if (status === "retired") {
    draft.retiredDate = elements.retiredDate.value;
  }

  return draft;
}

function validateItem(item) {
  if (!item.name) {
    return { ok: false, message: "请填写物品名称。" };
  }
  if (!item.purchaseDate) {
    return { ok: false, message: "请填写买入日期。" };
  }
  if (!Number.isFinite(item.purchasePrice) || item.purchasePrice < 0) {
    return { ok: false, message: "买入价格必须是大于等于 0 的数字。" };
  }

  if (item.replacementOfId && item.replacementOfId === editingId) {
    return { ok: false, message: "物品不能接替自己，请重新选择接替对象。" };
  }

  if (item.status === "sold") {
    if (!item.soldDate) {
      return { ok: false, message: "已卖出状态需要填写卖出日期。" };
    }
    if (!Number.isFinite(item.soldPrice) || item.soldPrice < 0) {
      return { ok: false, message: "已卖出状态需要填写有效的卖出价格。" };
    }
    const days = daysBetween(item.purchaseDate, item.soldDate);
    if (days == null) {
      return { ok: false, message: "卖出日期不能早于买入日期。" };
    }
  }

  if (item.status === "retired") {
    if (!item.retiredDate) {
      return { ok: false, message: "已退役状态需要填写退役日期。" };
    }
    const days = daysBetween(item.purchaseDate, item.retiredDate);
    if (days == null) {
      return { ok: false, message: "退役日期不能早于买入日期。" };
    }
  }

  return { ok: true };
}

function renderAll() {
  refreshReplacementOptions();
  renderTable();
  renderTimeline();
  renderSummary();
  applyViewState();
}

function renderToday() {
  elements.todayLabel.textContent = `今天：${todayString()}`;
}

function renderSummary() {
  elements.summaryText.textContent = `共 ${items.length} 件`;
}

function renderTable() {
  if (!items.length) {
    elements.itemTableBody.innerHTML =
      '<tr><td colspan="6" class="empty">还没有数据，请先新增一件物品。</td></tr>';
    return;
  }

  const groups = buildGroups(items);
  const rows = [];

  for (const group of groups) {
    const groupCalc = calculateGroupCost(group.items);
    const groupTitle = getGroupTitle(group.items);
    const isCollapsed = collapsedGroups.has(group.id);
    const toggleLabel = isCollapsed ? "展开" : "收起";
    const countLabel = `包含 ${group.items.length} 件`;
    const groupCostDisplay = groupCalc.ok ? `${formatCurrency(groupCalc.dailyCost)} / 天` : "无法计算";
    const groupFormula = groupCalc.ok ? escapeHtml(groupCalc.formula) : "-";
    const groupDetail = groupCalc.ok ? escapeHtml(groupCalc.details) : escapeHtml(groupCalc.message);

    rows.push(`
      <tr class="group-row">
        <td colspan="6">
          <div class="group-header">
            <div>
              <div class="group-title">${escapeHtml(groupTitle)}</div>
              <div class="tiny">${escapeHtml(countLabel)}</div>
            </div>
            <div class="group-metrics">
              <div class="cost">${groupCostDisplay}</div>
              <div class="tiny">${groupFormula}</div>
              <div class="tiny">${groupDetail}</div>
            </div>
            <div class="group-actions">
              <button type="button" class="btn ghost" data-action="toggle-group" data-id="${group.id}" aria-expanded="${!isCollapsed}">
                ${toggleLabel}
              </button>
            </div>
          </div>
        </td>
      </tr>
    `);

    const itemRows = group.items
      .map((item) => {
        const calc = calculateCost(item);
        const replacement = formatReplacement(item);
        const statusClass =
          item.status === "sold" ? "sold" : item.status === "retired" ? "retired" : "";
        const costDisplay = calc.ok ? `${formatCurrency(calc.dailyCost)} / 天` : "无法计算";
        const detail = calc.ok ? escapeHtml(calc.details) : escapeHtml(calc.message);
        const formula = calc.ok ? escapeHtml(calc.formula) : "-";

        return `
          <tr class="item-row">
            <td>
              <strong>${escapeHtml(item.name)}</strong>
              <div class="tiny">买入：${escapeHtml(item.purchaseDate)} / ${formatCurrency(item.purchasePrice)}</div>
            </td>
            <td><span class="tag ${statusClass}">${statusText[item.status] || "未知"}</span></td>
            <td>${replacement}</td>
            <td>
              <div>${formula}</div>
              <div class="tiny">${detail}</div>
            </td>
            <td class="cost">${costDisplay}</td>
            <td>
              <div class="row-actions">
                <button type="button" class="btn ghost" data-action="edit" data-id="${item.id}">编辑</button>
                <button type="button" class="btn danger" data-action="delete" data-id="${item.id}">删除</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    const detailClass = isCollapsed ? "group-items is-collapsed" : "group-items";
    const detailStyle = isCollapsed ? 'style="height:0px;"' : "";

    rows.push(`
      <tr class="group-details">
        <td colspan="6">
          <div class="${detailClass}" data-group-items="${group.id}" ${detailStyle}>
            <table class="inner-table">
              <tbody>
                ${itemRows}
              </tbody>
            </table>
          </div>
        </td>
      </tr>
    `);
  }

  elements.itemTableBody.innerHTML = rows.join("");
}

function renderTimeline() {
  if (!elements.timelineCanvas) {
    return;
  }
  if (!items.length) {
    elements.timelineCanvas.innerHTML =
      '<div class="timeline-placeholder">还没有数据，请先新增一件物品。</div>';
    elements.timelineLegend.innerHTML = "";
    return;
  }

  const groups = buildGroups(items);
  const colors = [
    "#0f766e",
    "#2563eb",
    "#db2777",
    "#d97706",
    "#16a34a",
    "#7c3aed",
    "#0891b2",
    "#e11d48",
  ];

  const datePoints = [];
  for (const item of items) {
    if (item.purchaseDate) {
      datePoints.push(item.purchaseDate);
    }
    const endDate = getItemEndDate(item);
    if (endDate) {
      datePoints.push(endDate);
    }
  }

  const minDateString = datePoints.reduce((min, current) => (min < current ? min : current));
  const maxDateString = datePoints.reduce((max, current) => (max > current ? max : current));
  const minDate = dateAtMidnight(minDateString);
  const maxDate = dateAtMidnight(maxDateString);

  if (!minDate || !maxDate) {
    elements.timelineCanvas.innerHTML =
      '<div class="timeline-placeholder">时间线数据不完整，请检查日期。</div>';
    elements.timelineLegend.innerHTML = "";
    return;
  }

  const totalDays = Math.max(1, diffDays(minDate, maxDate));
  const minWidth = 760;
  const maxWidth = 1400;
  const pxPerDay = Math.max(0.9, Math.min(3.2, 900 / totalDays));
  const leftPadding = 100;
  const rightPadding = 120;
  const axisWidth = Math.min(maxWidth, Math.max(minWidth, totalDays * pxPerDay));
  const containerWidth = elements.listPanel?.clientWidth || elements.timelineScroll?.clientWidth || 900;
  const canvasWidth = Math.max(containerWidth, axisWidth + leftPadding + rightPadding);
  const laneGap = 72;
  const laneExpand = 90;
  const topPadding = 60 + laneExpand / 2;
  const bottomPadding = 60 + laneExpand / 2;
  const laneCount = Math.max(1, groups.length);
  const canvasHeight = topPadding + bottomPadding + (laneCount - 1) * laneGap;
  const curveOffsetBase = Math.min(14, Math.floor(laneGap / 3));

  const legendItems = [];
  const laneHtml = [];
  const svgGroups = [];
  timelineLanes = [];
  const yearLineHeight = Math.max(120, canvasHeight - 80);
  const yearTop = 20;

  timelineSeriesMap = new Map();
  timelineLayout = {
    leftPadding,
    axisWidth,
    laneGap,
    topPadding,
    laneExpand,
    minDate,
    maxDate,
    totalDays,
    canvasWidth,
    canvasHeight,
    yearTop,
    yearLineHeight,
  };
  const yearTicks = buildYearTicks(minDate, maxDate).map((tick) => {
    const offset = diffDays(minDate, tick.date);
    const x = leftPadding + (offset / totalDays) * axisWidth;
    return `<div class="year-tick" style="left:${x}px; top:${yearTop}px;">
      <span class="year-line" style="height:${yearLineHeight}px;"></span>
      <span class="year-label">${tick.label}</span>
    </div>`;
  });

  groups.forEach((group, index) => {
    const color = colors[index % colors.length];
    const title = getGroupTitle(group.items);

    legendItems.push(`
      <div class="legend-item">
        <span class="legend-dot" style="background:${color};"></span>
        <span>${escapeHtml(title)}</span>
      </div>
    `);

    const chain = [...group.items].reverse();
    const points = [];
    const axisY = topPadding + index * laneGap;
    const labelAbove = index % 2 === 0;
    const offset = -(curveOffsetBase + (index % 3) * 4);
    const lineLift = 10;

    timelineLanes.push({
      id: group.id,
      index,
      baseY: axisY,
      delta: 0,
      currentTop: axisY - laneGap / 2,
      currentBottom: axisY + laneGap / 2,
    });

    const groupNodes = [];
    chain.forEach((item, itemIndex) => {
      const itemDate = dateAtMidnight(item.purchaseDate);
      if (!itemDate) {
        return;
      }
      const offsetDays = diffDays(minDate, itemDate);
      const x = leftPadding + (offsetDays / totalDays) * axisWidth;
      points.push({ x, y: axisY });

      const statusLabel = statusText[item.status] || "未知";
      const endDate = getItemEndDate(item);
      const dateRange = endDate ? `${item.purchaseDate} ~ ${endDate}` : item.purchaseDate;
      const labelClass = labelAbove ? "above" : "below";
      const stackOffset = (itemIndex % 3) * 8;

      const cardTop = labelAbove ? -(68 + stackOffset) : 18 + stackOffset;
      groupNodes.push(`
        <div class="timeline-node ${labelClass}" style="left:${x}px; top:${axisY}px;">
          <span class="node-dot" style="background:${color};"></span>
          <div class="node-label">${escapeHtml(item.name)}</div>
          <div class="node-card" style="top:${cardTop}px;">
            <div class="node-title">${escapeHtml(item.name)}</div>
            <div class="node-meta">${escapeHtml(statusLabel)} | ${escapeHtml(dateRange)}</div>
          </div>
        </div>
      `);
    });

    let groupUpgradePath = "";
    if (points.length >= 2) {
      let path = `M ${points[0].x} ${points[0].y}`;
      for (let i = 1; i < points.length; i += 1) {
        const prev = points[i - 1];
        const curr = points[i];
        const controlY = axisY + offset;
        const delta = Math.max(24, Math.min(90, (curr.x - prev.x) * 0.4));
        const c1x = prev.x + delta;
        const c2x = curr.x - delta;
        path += ` C ${c1x} ${controlY} ${c2x} ${controlY} ${curr.x} ${curr.y}`;
      }
      groupUpgradePath = `<path class="upgrade-path" data-group-id="${group.id}" d="${path}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path>`;
    }

    let groupMorphPath = "";
    const series = buildGroupCostSeries(group.items, minDate, maxDate);
    if (series.length >= 2) {
      const costs = series.map((point) => point.cost);
      const firstCost = costs[0];
      const currentCost = costs[costs.length - 1];
      const averageCost = costs.reduce((sum, value) => sum + value, 0) / costs.length;
      const maxExcludingFirst = Math.max(...costs.slice(1));
      let minCost = currentCost * 0.8;
      let maxCost = maxExcludingFirst * 1.2;
      if (!Number.isFinite(minCost) || !Number.isFinite(maxCost)) {
        minCost = Math.min(...costs);
        maxCost = Math.max(...costs);
      }
      if (minCost > maxCost) {
        const tmp = minCost;
        minCost = maxCost;
        maxCost = tmp;
      }
      if (minCost === maxCost) {
        minCost -= 1;
        maxCost += 1;
      }
      const chartHeight = Math.min(44, laneGap / 2 - 6);
      const baseY = axisY - 8;
      const topY = baseY - chartHeight;
      let costPath = "";
      const pointsForTooltip = [];
      series.forEach((point, idx) => {
        const offsetDays = diffDays(minDate, point.date);
        const x = leftPadding + (offsetDays / totalDays) * axisWidth;
        let y = baseY - chartHeight * 0.5;
        if (maxCost > minCost) {
          const t = (point.cost - minCost) / (maxCost - minCost);
          const clamped = Math.min(1, Math.max(0, t));
          const eased = Math.log1p(clamped * 9) / Math.log1p(9);
          y = baseY - eased * chartHeight;
        }
        pointsForTooltip.push({ x, y, cost: point.cost, date: point.date });
        costPath += `${idx === 0 ? "M" : " L"} ${x} ${y}`;
      });
      groupCostPath = `<path class="cost-path" data-group-id="${group.id}" d="${costPath}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path>`;
      const morphUpgrade = pointsForTooltip.map((point) => ({ x: point.x, y: axisY - lineLift }));
      const morphCost = pointsForTooltip.map((point) => ({ x: point.x, y: point.y }));
      const morphPath = buildPathFromPoints(morphUpgrade);
      groupMorphPath = `<path class="morph-path" data-group-id="${group.id}" d="${morphPath}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path>`;

      timelineSeriesMap.set(group.id, {
        points: pointsForTooltip,
        minCost,
        maxCost,
        averageCost,
        firstCost,
        currentCost,
        maxExcludingFirst,
        baseY,
        topY,
        axisY,
        color,
        title,
        morphUpgrade,
        morphCost,
        morphState: "upgrade",
      });
    }

    laneHtml.push(`
      <div class="timeline-lane-wrap" data-group-id="${group.id}">
        <div class="axis-line axis-lane" style="left:${leftPadding}px; width:${axisWidth}px; top:${axisY}px;"></div>
        <div class="axis-type axis-left" style="left:${leftPadding}px; top:${axisY - 14}px;">
          ${escapeHtml(title)}
        </div>
        <div class="axis-type axis-right" style="left:${leftPadding + axisWidth}px; top:${axisY - 14}px;">
          ${escapeHtml(title)}
        </div>
        ${groupNodes.join("")}
      </div>
    `);

    svgGroups.push(`
      <g class="lane-group" data-group-id="${group.id}">
        ${groupUpgradePath}
        ${groupMorphPath}
      </g>
    `);
  });

  elements.timelineLegend.innerHTML = legendItems.join("");
  elements.timelineCanvas.style.height = `${canvasHeight}px`;
  elements.timelineCanvas.style.width = `${canvasWidth}px`;
  elements.timelineCanvas.innerHTML = `
    <div class="axis-label axis-start" style="left:${leftPadding}px; top:${topPadding - 28}px;">${escapeHtml(minDateString)}</div>
    <div class="axis-label axis-end" style="left:${leftPadding + axisWidth}px; top:${topPadding - 28}px;">${escapeHtml(maxDateString)}</div>
    ${yearTicks.join("")}
    <svg class="timeline-svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}">
      ${svgGroups.join("")}
    </svg>
    ${laneHtml.join("")}
    <div class="lane-spotlight" id="laneSpotlight"></div>
    <div class="cost-marker" id="costMarker"></div>
    <div class="cost-tooltip" id="costTooltip"></div>
  `;
  updateTimelinePaths();
}

function formatReplacement(item) {
  if (!item.replacementOfId) {
    return '<span class="tiny">无</span>';
  }
  const source = items.find((entry) => entry.id === item.replacementOfId);
  if (!source) {
    return '<span class="tiny">旧物已删除</span>';
  }

  const soldPrice = Number.isFinite(source.soldPrice) ? source.soldPrice : 0;
  return `
    <div>${escapeHtml(source.name)}</div>
    <div class="tiny">买入价会减去该旧物卖出价：${formatCurrency(soldPrice)}</div>
  `;
}

function onViewTabClick(event) {
  const button = event.target.closest("button[data-view]");
  if (!button) {
    return;
  }
  const view = button.dataset.view;
  if (!view || (view !== "list" && view !== "timeline")) {
    return;
  }
  setView(view);
}

function onTimelineHover(event) {
  if (currentView !== "timeline" || !elements.timelineCanvas) {
    return;
  }
  if (!timelineLayout) {
    return;
  }
  const rect = elements.timelineScroll.getBoundingClientRect();
  if (!rect.height) {
    return;
  }
  const scrollLeft = elements.timelineScroll?.scrollLeft || 0;
  const scrollTop = elements.timelineScroll?.scrollTop || 0;
  const viewX = event.clientX - rect.left;
  const y = event.clientY - rect.top + scrollTop;
  const x = viewX + scrollLeft;
  lastPointerViewX = viewX;
  pointerInTimeline = true;
  const expand = 70;
  const getLaneBounds = (lane) => {
    const series = timelineSeriesMap.get(lane.id);
    const curveTop = series ? series.topY - 16 : lane.currentTop;
    const top = Math.min(lane.currentTop, curveTop);
    const bottom = Math.max(lane.currentBottom, lane.baseY + timelineLayout.laneGap / 2) + 12;
    return { top, bottom };
  };
  const activeLane = timelineLanes.find((entry) => entry.id === activeTimelineGroupId);
  const activeBounds = activeLane ? getLaneBounds(activeLane) : null;
  const lane = activeBounds && y >= activeBounds.top - expand / 2 && y <= activeBounds.bottom + expand / 2
    ? activeLane
    : timelineLanes.find((entry) => {
      const bounds = getLaneBounds(entry);
      return y >= bounds.top && y <= bounds.bottom;
    });
  if (lane) {
    setActiveTimelineGroup(lane.id);
    updateCostTooltip(x);
  } else {
    hideCostTooltip();
  }
}

function onTimelineLeave() {
  pointerInTimeline = false;
  lastPointerViewX = null;
  clearTimelineHover();
}

function onTimelineScroll() {
  if (!pointerInTimeline || !activeTimelineGroupId || lastPointerViewX == null) {
    return;
  }
  const scrollLeft = elements.timelineScroll?.scrollLeft || 0;
  const x = lastPointerViewX + scrollLeft;
  updateCostTooltip(x);
}

function setActiveTimelineGroup(groupId) {
  if (activeTimelineGroupId === groupId) {
    return;
  }
  activeTimelineGroupId = groupId;
  updateTimelinePaths();
}

function clearTimelineHover() {
  if (!activeTimelineGroupId) {
    return;
  }
  activeTimelineGroupId = null;
  updateTimelinePaths();
  hideCostTooltip();
}

function updateTimelinePaths() {
  if (!elements.timelineCanvas) {
    return;
  }
  const upgradePaths = elements.timelineCanvas.querySelectorAll(".upgrade-path");
  const morphPaths = elements.timelineCanvas.querySelectorAll(".morph-path");
  for (const path of upgradePaths) {
    const isActive = path.dataset.groupId === activeTimelineGroupId;
    path.classList.toggle("is-hidden", Boolean(activeTimelineGroupId) && isActive);
    path.classList.toggle("is-dimmed", Boolean(activeTimelineGroupId) && !isActive);
  }
  for (const path of morphPaths) {
    const groupId = path.dataset.groupId;
    if (!groupId) {
      continue;
    }
    const isActive = groupId === activeTimelineGroupId;
    if (isActive) {
      animateMorph(groupId, "cost");
    } else {
      animateMorph(groupId, "upgrade");
    }
  }

  applyLaneOffsets();
  updateActiveLaneOverlay();
}

function applyLaneOffsets() {
  if (!elements.timelineCanvas || !timelineLayout) {
    return;
  }
  const expand = timelineLayout.laneExpand || 0;
  const activeIndex = timelineLanes.findIndex((entry) => entry.id === activeTimelineGroupId);
  for (const lane of timelineLanes) {
    let delta = 0;
    if (activeIndex >= 0) {
      if (lane.index < activeIndex) {
        delta = -expand / 2;
      } else if (lane.index > activeIndex) {
        delta = expand / 2;
      }
    }
    lane.delta = delta;
    const axisY = lane.baseY + delta;
    lane.currentTop = axisY - timelineLayout.laneGap / 2;
    lane.currentBottom = axisY + timelineLayout.laneGap / 2;

    const wrap = elements.timelineCanvas.querySelector(
      `.timeline-lane-wrap[data-group-id="${lane.id}"]`,
    );
    if (wrap) {
      wrap.style.transform = `translateY(${delta}px)`;
    }
    const g = elements.timelineCanvas.querySelector(
      `.lane-group[data-group-id="${lane.id}"]`,
    );
    if (g) {
      g.style.transform = `translateY(${delta}px)`;
    }
  }
}

function animateMorph(groupId, target) {
  const series = timelineSeriesMap.get(groupId);
  if (!series) {
    return;
  }
  const path = elements.timelineCanvas.querySelector(`.morph-path[data-group-id="${groupId}"]`);
  if (!path) {
    return;
  }

  if (series.morphState === target) {
    if (target === "cost") {
      path.classList.add("is-visible");
    } else {
      path.classList.remove("is-visible");
    }
    return;
  }

  if (morphAnimations.has(groupId)) {
    cancelAnimationFrame(morphAnimations.get(groupId));
    morphAnimations.delete(groupId);
  }

  const fromPoints = series.morphState === "cost" ? series.morphCost : series.morphUpgrade;
  const toPoints = target === "cost" ? series.morphCost : series.morphUpgrade;
  const duration = 320;
  const start = performance.now();

  path.classList.add("is-visible");

  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    const current = fromPoints.map((pt, idx) => {
      const to = toPoints[idx] || pt;
      return {
        x: pt.x + (to.x - pt.x) * eased,
        y: pt.y + (to.y - pt.y) * eased,
      };
    });
    path.setAttribute("d", buildPathFromPoints(current));
    if (t < 1) {
      const raf = requestAnimationFrame(step);
      morphAnimations.set(groupId, raf);
    } else {
      series.morphState = target;
      if (target === "upgrade") {
        path.classList.remove("is-visible");
      }
      morphAnimations.delete(groupId);
    }
  };

  const raf = requestAnimationFrame(step);
  morphAnimations.set(groupId, raf);
}

function updateActiveLaneOverlay() {
  const spotlight = elements.timelineCanvas.querySelector("#laneSpotlight");
  if (!spotlight || !timelineLayout) {
    return;
  }
  if (!activeTimelineGroupId) {
    spotlight.classList.remove("is-active");
    return;
  }
  const lane = timelineLanes.find((entry) => entry.id === activeTimelineGroupId);
  const series = timelineSeriesMap.get(activeTimelineGroupId);
  if (!lane || !series) {
    spotlight.classList.remove("is-active");
    return;
  }

  const expand = 90;
  const height = timelineLayout.laneGap + expand;
  const axisY = lane.baseY + (lane.delta || 0);
  spotlight.style.top = `${axisY - height / 2}px`;
  spotlight.style.height = `${height}px`;
  spotlight.classList.add("is-active");
}

function updateCostTooltip(x) {
  const series = timelineSeriesMap.get(activeTimelineGroupId);
  const tooltip = elements.timelineCanvas.querySelector("#costTooltip");
  const marker = elements.timelineCanvas.querySelector("#costMarker");
  if (!series || !tooltip || !marker) {
    return;
  }
  const lane = timelineLanes.find((entry) => entry.id === activeTimelineGroupId);
  const deltaY = lane ? lane.delta || 0 : 0;
  const points = series.points;
  if (!points.length) {
    hideCostTooltip();
    return;
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (x < first.x || x > last.x) {
    hideCostTooltip();
    return;
  }
  let leftIndex = 0;
  let rightIndex = points.length - 1;
  if (x <= points[0].x) {
    leftIndex = 0;
    rightIndex = 0;
  } else if (x >= points[rightIndex].x) {
    leftIndex = rightIndex;
    rightIndex = rightIndex;
  } else {
    for (let i = 0; i < points.length - 1; i += 1) {
      if (x >= points[i].x && x <= points[i + 1].x) {
        leftIndex = i;
        rightIndex = i + 1;
        break;
      }
    }
  }

  const left = points[leftIndex];
  const right = points[rightIndex];
  let t = 0;
  if (right && left && right.x !== left.x) {
    t = (x - left.x) / (right.x - left.x);
  }
  const interpY = (right ? left.y + t * (right.y - left.y) : left.y) + deltaY;
  const interpCost = right ? left.cost + t * (right.cost - left.cost) : left.cost;

  marker.style.left = `${x}px`;
  marker.style.top = `${interpY}px`;
  marker.style.background = series.color;
  marker.classList.add("is-active");

  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${interpY}px`;
  tooltip.textContent = `${formatCurrency(interpCost)} / 天`;
  tooltip.classList.add("is-active");
}

function hideCostTooltip() {
  const tooltip = elements.timelineCanvas.querySelector("#costTooltip");
  const marker = elements.timelineCanvas.querySelector("#costMarker");
  if (tooltip) {
    tooltip.classList.remove("is-active");
  }
  if (marker) {
    marker.classList.remove("is-active");
  }
}

function exportTimelineImage() {
  if (isExportingTimeline) {
    return;
  }
  if (!timelineLayout || !items.length || !elements.timelineCanvas) {
    window.alert("暂无可导出的时间线数据。");
    return;
  }
  const svgString = buildTimelineSnapshotSvg();
  if (!svgString.trim()) {
    window.alert("导出失败：无法生成时间线快照。");
    return;
  }
  const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.crossOrigin = "anonymous";
  isExportingTimeline = true;
  elements.saveTimelineBtn?.setAttribute("disabled", "true");
  img.onload = () => {
    const scale = window.devicePixelRatio || 1;
    const canvas = document.createElement("canvas");
    canvas.width = timelineLayout.canvasWidth * scale;
    canvas.height = timelineLayout.canvasHeight * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      URL.revokeObjectURL(url);
      return;
    }
    ctx.scale(scale, scale);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, timelineLayout.canvasWidth, timelineLayout.canvasHeight);
    ctx.drawImage(img, 0, 0);
    const filename = `timeline-${todayString()}.png`;
    try {
      canvas.toBlob((blob) => {
        if (blob) {
          triggerDownloadFromBlob(blob, filename);
        } else {
          try {
            const dataUrl = canvas.toDataURL("image/png");
            triggerDownloadFromDataUrl(dataUrl, filename);
          } catch (error) {
            const svgFilename = `timeline-${todayString()}.svg`;
            triggerDownloadFromSvg(svgString, svgFilename);
            window.alert("浏览器限制导致无法导出 PNG，已改为导出 SVG。");
          }
        }
        URL.revokeObjectURL(url);
        isExportingTimeline = false;
        elements.saveTimelineBtn?.removeAttribute("disabled");
      });
    } catch (error) {
      const svgFilename = `timeline-${todayString()}.svg`;
      triggerDownloadFromSvg(svgString, svgFilename);
      window.alert("浏览器限制导致无法导出 PNG，已改为导出 SVG。");
      URL.revokeObjectURL(url);
      isExportingTimeline = false;
      elements.saveTimelineBtn?.removeAttribute("disabled");
    }
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    window.alert("导出失败，请重试。");
    isExportingTimeline = false;
    elements.saveTimelineBtn?.removeAttribute("disabled");
  };
  img.src = url;
}

async function exportTemplateFile() {
  if (!items.length) {
    window.alert("暂无可导出的模板数据。");
    return;
  }
  const payload = {
    version: 1,
    items,
    exportedAt: new Date().toISOString(),
  };
  const content = JSON.stringify(payload, null, 2);
  const filename = "default-template.json";

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: "JSON 文件",
            accept: { "application/json": [".json"] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      window.alert("已保存为默认模板。");
      return;
    } catch (error) {
      if (error && error.name === "AbortError") {
        return;
      }
      console.error("保存模板失败:", error);
    }
  }

  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  triggerDownloadFromBlob(blob, filename);
  window.alert("已导出模板文件，请将其放入项目目录以便下次默认加载。");
}

async function importTemplateFile() {
  const file = await pickJsonFile();
  if (!file) {
    return;
  }
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (error) {
    window.alert("模板文件解析失败，请确认是有效的 JSON。");
    return;
  }
  const templateItems = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [];
  if (!templateItems.length) {
    window.alert("模板文件中没有可用数据。");
    return;
  }
  if (items.length) {
    const ok = window.confirm("导入模板会覆盖当前数据，是否继续？");
    if (!ok) {
      return;
    }
  }
  items = templateItems;
  saveItems();
  renderAll();
}

async function pickJsonFile() {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [
          {
            description: "JSON 文件",
            accept: { "application/json": [".json"] },
          },
        ],
        multiple: false,
      });
      if (!handle) {
        return null;
      }
      return await handle.getFile();
    } catch (error) {
      if (error && error.name === "AbortError") {
        return null;
      }
      console.error("选择模板文件失败:", error);
      window.alert("选择模板文件失败。");
      return null;
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json";
    input.style.display = "none";
    input.addEventListener("change", () => {
      resolve(input.files && input.files[0] ? input.files[0] : null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

function triggerDownloadFromBlob(blob, filename) {
  const link = document.createElement("a");
  link.download = filename;
  link.href = URL.createObjectURL(blob);
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(link.href);
    link.remove();
  }, 0);
}

function triggerDownloadFromDataUrl(dataUrl, filename) {
  const link = document.createElement("a");
  link.download = filename;
  link.href = dataUrl;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
  }, 0);
}

function triggerDownloadFromSvg(svgString, filename) {
  const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  triggerDownloadFromBlob(svgBlob, filename);
}

function buildTimelineSnapshotSvg() {
  const root = elements.timelineCanvas;
  if (!root) {
    return "";
  }
  const clone = cloneWithInlineStyles(root);
  clone.style.width = `${timelineLayout.canvasWidth}px`;
  clone.style.height = `${timelineLayout.canvasHeight}px`;
  clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");

  const wrapper = document.createElement("div");
  wrapper.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  wrapper.appendChild(clone);

  const serializer = new XMLSerializer();
  const html = serializer.serializeToString(wrapper);
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${timelineLayout.canvasWidth}" height="${timelineLayout.canvasHeight}" viewBox="0 0 ${timelineLayout.canvasWidth} ${timelineLayout.canvasHeight}">
      <foreignObject width="100%" height="100%">${html}</foreignObject>
    </svg>
  `;
}

function cloneWithInlineStyles(source) {
  const clone = source.cloneNode(true);
  const sourceNodes = [source, ...source.querySelectorAll("*")];
  const cloneNodes = [clone, ...clone.querySelectorAll("*")];
  sourceNodes.forEach((node, index) => {
    const target = cloneNodes[index];
    if (!target) {
      return;
    }
    const computed = getComputedStyle(node);
    let cssText = "";
    for (const prop of computed) {
      cssText += `${prop}:${computed.getPropertyValue(prop)};`;
    }
    target.setAttribute("style", cssText);
  });
  return clone;
}

function setView(view) {
  const prevView = currentView;
  currentView = view;
  saveViewState();
  applyViewState();
  if (prevView === "timeline" && view !== "timeline") {
    clearTimelineHover();
  }
  if (currentView === "timeline") {
    renderTimeline();
  }
}

function applyViewState() {
  const isTimeline = currentView === "timeline";
  elements.listPanel.classList.toggle("hidden", isTimeline);
  elements.timelinePanel.classList.toggle("hidden", !isTimeline);
  elements.saveTimelineBtn.classList.toggle("hidden", !isTimeline);

  for (const tab of elements.viewTabs.querySelectorAll(".tab")) {
    tab.classList.toggle("active", tab.dataset.view === currentView);
  }
}

function calculateCost(item) {
  const adjustedPurchasePrice = getAdjustedPurchasePrice(item);
  const purchaseDate = item.purchaseDate;

  if (!purchaseDate) {
    return { ok: false, message: "买入日期缺失" };
  }

  if (item.status === "active") {
    const endDate = todayString();
    const days = daysBetween(purchaseDate, endDate);
    if (days == null) {
      return { ok: false, message: "买入日期晚于今天" };
    }
    const dailyCost = adjustedPurchasePrice / days;
    return {
      ok: true,
      formula: `(${formatNumber(adjustedPurchasePrice)}) / ${days}`,
      details: `使用中：按买入日至今天（${purchaseDate} ~ ${endDate}）`,
      dailyCost,
    };
  }

  if (item.status === "sold") {
    if (!item.soldDate || !Number.isFinite(item.soldPrice)) {
      return { ok: false, message: "缺少卖出日期或卖出价格" };
    }
    const days = daysBetween(purchaseDate, item.soldDate);
    if (days == null) {
      return { ok: false, message: "卖出日期早于买入日期" };
    }
    const dailyCost = (adjustedPurchasePrice - item.soldPrice) / days;
    return {
      ok: true,
      formula: `(${formatNumber(adjustedPurchasePrice)} - ${formatNumber(item.soldPrice)}) / ${days}`,
      details: `已卖出：按买入到卖出（${purchaseDate} ~ ${item.soldDate}）`,
      dailyCost,
    };
  }

  if (item.status === "retired") {
    if (!item.retiredDate) {
      return { ok: false, message: "缺少退役日期" };
    }
    const days = daysBetween(purchaseDate, item.retiredDate);
    if (days == null) {
      return { ok: false, message: "退役日期早于买入日期" };
    }
    const dailyCost = adjustedPurchasePrice / days;
    return {
      ok: true,
      formula: `(${formatNumber(adjustedPurchasePrice)}) / ${days}`,
      details: `已退役：按买入到退役（${purchaseDate} ~ ${item.retiredDate}）`,
      dailyCost,
    };
  }

  return { ok: false, message: "未知状态" };
}

function calculateGroupCost(groupItems) {
  if (!groupItems.length) {
    return { ok: false, message: "没有可用数据" };
  }

  let totalPurchase = 0;
  let totalSold = 0;
  let totalDays = 0;

  for (const item of groupItems) {
    if (!Number.isFinite(item.purchasePrice)) {
      return { ok: false, message: `买入价格缺失：${item.name}` };
    }
    const days = getUsageDays(item);
    if (days == null) {
      return { ok: false, message: `日期信息不完整：${item.name}` };
    }
    totalPurchase += item.purchasePrice;
    totalSold += Number.isFinite(item.soldPrice) ? item.soldPrice : 0;
    totalDays += days;
  }

  if (totalDays <= 0) {
    return { ok: false, message: "使用时长为 0" };
  }

  const dailyCost = (totalPurchase - totalSold) / totalDays;
  return {
    ok: true,
    dailyCost,
    formula: `(${formatNumber(totalPurchase)} - ${formatNumber(totalSold)}) / ${totalDays}`,
    details: `总买入 ${formatCurrency(totalPurchase)} - 总卖出 ${formatCurrency(totalSold)}，总时长 ${totalDays} 天`,
  };
}

function getUsageDays(item) {
  if (!item.purchaseDate) {
    return null;
  }
  if (item.status === "active") {
    return daysBetween(item.purchaseDate, todayString());
  }
  if (item.status === "sold") {
    if (!item.soldDate) {
      return null;
    }
    return daysBetween(item.purchaseDate, item.soldDate);
  }
  if (item.status === "retired") {
    if (!item.retiredDate) {
      return null;
    }
    return daysBetween(item.purchaseDate, item.retiredDate);
  }
  return null;
}

function getItemEndDate(item) {
  if (item.status === "sold") {
    return item.soldDate || null;
  }
  if (item.status === "retired") {
    return item.retiredDate || null;
  }
  return todayString();
}

function getAdjustedPurchasePrice(item) {
  if (!item.replacementOfId) {
    return item.purchasePrice;
  }
  const source = items.find((entry) => entry.id === item.replacementOfId);
  if (!source || !Number.isFinite(source.soldPrice)) {
    return item.purchasePrice;
  }
  return item.purchasePrice - source.soldPrice;
}

function buildGroups(itemsList) {
  const byId = new Map(itemsList.map((item) => [item.id, item]));
  const indexMap = new Map(itemsList.map((item, index) => [item.id, index]));
  const replacedSet = new Set(
    itemsList.map((item) => item.replacementOfId).filter((id) => id),
  );

  let heads = itemsList.filter((item) => !replacedSet.has(item.id));
  if (!heads.length) {
    heads = [...itemsList];
  }

  heads.sort((a, b) => (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0));

  const groups = [];
  const seen = new Set();

  for (const head of heads) {
    if (seen.has(head.id)) {
      continue;
    }
    const chain = [];
    let current = head;
    const loopGuard = new Set();
    while (current && !loopGuard.has(current.id)) {
      chain.push(current);
      loopGuard.add(current.id);
      seen.add(current.id);
      current = current.replacementOfId ? byId.get(current.replacementOfId) : null;
    }
    groups.push({ id: head.id, head, items: chain });
  }

  for (const item of itemsList) {
    if (!seen.has(item.id)) {
      groups.push({ id: item.id, head: item, items: [item] });
    }
  }

  return groups;
}

function getGroupTitle(groupItems) {
  const names = groupItems.map((item) => (item.name || "").trim()).filter(Boolean);
  if (!names.length) {
    return "未命名设备";
  }
  let prefix = names[0];
  for (let i = 1; i < names.length; i += 1) {
    prefix = commonPrefix(prefix, names[i]);
    if (!prefix) {
      break;
    }
  }
  const cleaned = prefix.replace(/[\s\-–—_\/|·]+$/g, "").trim();
  if (cleaned.length >= 2) {
    return cleaned;
  }
  return groupItems[0].name || "未命名设备";
}

function commonPrefix(a, b) {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i] === b[i]) {
    i += 1;
  }
  return a.slice(0, i);
}

function toggleGroup(groupId) {
  if (!groupId) {
    return;
  }
  const wasCollapsed = collapsedGroups.has(groupId);
  if (wasCollapsed) {
    collapsedGroups.delete(groupId);
  } else {
    collapsedGroups.add(groupId);
  }
  saveGroupState();

  const wrapper = document.querySelector(`.group-items[data-group-items="${groupId}"]`);
  if (!wrapper) {
    renderTable();
    return;
  }

  if (wasCollapsed) {
    wrapper.classList.remove("is-collapsed");
    wrapper.style.height = "0px";
    requestAnimationFrame(() => {
      const targetHeight = wrapper.scrollHeight;
      wrapper.style.height = `${targetHeight}px`;
    });
    const onExpandEnd = (event) => {
      if (event.propertyName !== "height") {
        return;
      }
      wrapper.style.height = "auto";
      wrapper.removeEventListener("transitionend", onExpandEnd);
    };
    wrapper.addEventListener("transitionend", onExpandEnd);
  } else {
    const currentHeight = wrapper.scrollHeight;
    wrapper.style.height = `${currentHeight}px`;
    requestAnimationFrame(() => {
      wrapper.style.height = "0px";
      wrapper.classList.add("is-collapsed");
    });
  }

  const toggleBtn = document.querySelector(
    `button[data-action="toggle-group"][data-id="${groupId}"]`,
  );
  if (toggleBtn) {
    toggleBtn.textContent = wasCollapsed ? "收起" : "展开";
    toggleBtn.setAttribute("aria-expanded", String(wasCollapsed));
  }
}

function loadGroupState() {
  const raw = localStorage.getItem(GROUP_STATE_KEY);
  if (!raw) {
    collapsedGroups = new Set();
    return;
  }
  try {
    const data = JSON.parse(raw);
    if (Array.isArray(data.collapsed)) {
      collapsedGroups = new Set(data.collapsed);
    } else {
      collapsedGroups = new Set();
    }
  } catch (error) {
    console.error("读取分组状态失败:", error);
    collapsedGroups = new Set();
  }
}

function saveGroupState() {
  const payload = {
    collapsed: Array.from(collapsedGroups),
  };
  localStorage.setItem(GROUP_STATE_KEY, JSON.stringify(payload));
}

function refreshReplacementOptions() {
  const previousValue = elements.replacementOfId.value;
  const currentEditId = editingId;

  const options = ['<option value="">不接替</option>'];
  for (const item of items) {
    if (item.id === currentEditId) {
      continue;
    }
    options.push(`<option value="${item.id}">${escapeHtml(item.name)}</option>`);
  }
  elements.replacementOfId.innerHTML = options.join("");

  if (previousValue && items.some((item) => item.id === previousValue)) {
    elements.replacementOfId.value = previousValue;
  }
}

function syncStatusFields() {
  const status = elements.status.value;
  const sold = status === "sold";
  const retired = status === "retired";
  elements.soldFields.classList.toggle("hidden", !sold);
  elements.retiredFields.classList.toggle("hidden", !retired);
}

function loadItems() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    items = [];
    return;
  }

  try {
    const data = JSON.parse(raw);
    items = Array.isArray(data.items) ? data.items : [];
  } catch (error) {
    console.error("读取本地数据失败:", error);
    items = [];
  }
}

async function loadDefaultTemplateIfEmpty() {
  if (items.length) {
    return;
  }
  try {
    const response = await fetch(DEFAULT_TEMPLATE_URL, { cache: "no-store" });
    if (!response.ok) {
      return;
    }
    const data = await response.json();
    const templateItems = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [];
    if (!templateItems.length) {
      return;
    }
    items = templateItems;
    saveItems();
  } catch (error) {
    console.warn("默认模板加载失败:", error);
  }
}

function saveItems() {
  const payload = {
    version: 1,
    items,
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

function loadViewState() {
  const raw = localStorage.getItem(VIEW_STATE_KEY);
  if (!raw) {
    currentView = "list";
    return;
  }
  try {
    const data = JSON.parse(raw);
    if (data && (data.view === "list" || data.view === "timeline")) {
      currentView = data.view;
    }
  } catch (error) {
    console.error("读取视图状态失败:", error);
  }
}

function saveViewState() {
  localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ view: currentView }));
}

function parseNumber(value) {
  if (value == null || value === "") {
    return null;
  }
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function daysBetween(startDateString, endDateString) {
  const start = dateAtMidnight(startDateString);
  const end = dateAtMidnight(endDateString);
  if (!start || !end) {
    return null;
  }
  const days = Math.floor((end - start) / DAY_MS);
  if (days < 0) {
    return null;
  }
  return Math.max(1, days);
}

function diffDays(startDate, endDate) {
  const diff = Math.floor((endDate - startDate) / DAY_MS);
  return Math.max(0, diff);
}

function buildPathFromPoints(points) {
  if (!points.length) {
    return "";
  }
  const parts = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length; i += 1) {
    parts.push(`L ${points[i].x} ${points[i].y}`);
  }
  return parts.join(" ");
}

function buildYearTicks(minDate, maxDate) {
  const ticks = [];
  const startYear = minDate.getFullYear();
  const endYear = maxDate.getFullYear();
  for (let year = startYear; year <= endYear; year += 1) {
    const date = new Date(`${year}-01-01T00:00:00`);
    if (date >= minDate && date <= maxDate) {
      ticks.push({ date, label: String(year) });
    }
  }
  return ticks;
}

function buildMonthlyTicks(minDate, maxDate) {
  const ticks = [];
  const cursor = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
  while (cursor <= maxDate) {
    ticks.push(formatDate(cursor));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return ticks;
}

function buildGroupCostSeries(groupItems, minDate, maxDate) {
  const groupEndDate = getGroupSeriesEndDate(groupItems);
  if (!groupEndDate) {
    return [];
  }
  const dateSet = new Set();
  for (const item of groupItems) {
    if (item.purchaseDate) {
      dateSet.add(item.purchaseDate);
    }
    if (item.soldDate) {
      dateSet.add(item.soldDate);
    }
    if (item.retiredDate) {
      dateSet.add(item.retiredDate);
    }
  }
  for (const tick of buildMonthlyTicks(minDate, maxDate)) {
    dateSet.add(tick);
  }

  const dates = Array.from(dateSet).sort();
  const series = [];

  for (const dateStr of dates) {
    const t = dateAtMidnight(dateStr);
    if (!t || t < minDate || t > maxDate) {
      continue;
    }
    if (t > groupEndDate) {
      break;
    }
    let totalPurchase = 0;
    let totalSold = 0;
    let totalDays = 0;

    for (const item of groupItems) {
      if (!item.purchaseDate || !Number.isFinite(item.purchasePrice)) {
        continue;
      }
      const purchase = dateAtMidnight(item.purchaseDate);
      if (!purchase || t < purchase) {
        continue;
      }

      totalPurchase += item.purchasePrice;

      let usageEnd = t;
      if (item.status === "sold" && item.soldDate) {
        const soldDate = dateAtMidnight(item.soldDate);
        if (soldDate && t >= soldDate) {
          totalSold += Number.isFinite(item.soldPrice) ? item.soldPrice : 0;
          usageEnd = soldDate;
        }
      }
      if (item.status === "retired" && item.retiredDate) {
        const retiredDate = dateAtMidnight(item.retiredDate);
        if (retiredDate && t >= retiredDate) {
          usageEnd = retiredDate;
        }
      }

      const days = diffDays(purchase, usageEnd);
      totalDays += days;
    }

    if (totalDays <= 0) {
      continue;
    }

    const cost = (totalPurchase - totalSold) / totalDays;
    if (Number.isFinite(cost)) {
      series.push({ date: t, cost });
    }
  }

  return series;
}

function getGroupSeriesEndDate(groupItems) {
  let endDate = null;
  for (const item of groupItems) {
    const endStr = getItemEndDate(item);
    if (!endStr) {
      continue;
    }
    const end = dateAtMidnight(endStr);
    if (!end) {
      continue;
    }
    if (!endDate || end > endDate) {
      endDate = end;
    }
  }
  return endDate;
}

function dateAtMidnight(dateString) {
  if (!dateString) {
    return null;
  }
  const date = new Date(`${dateString}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date;
}

function todayString() {
  return formatDate(new Date());
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatCurrency(value) {
  if (!Number.isFinite(value)) {
    return "-";
  }
  return `¥${value.toFixed(2)}`;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) {
    return "0";
  }
  const rounded = Math.round(value * 100) / 100;
  return rounded.toString();
}

function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `item_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
