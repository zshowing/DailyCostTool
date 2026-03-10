const STORAGE_KEY = "daily-cost-tool:v1";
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
};

let items = [];
let editingId = null;

init();

function init() {
  loadItems();
  renderToday();
  bindEvents();
  renderAll();
}

function bindEvents() {
  elements.status.addEventListener("change", syncStatusFields);
  elements.form.addEventListener("submit", onSubmit);
  elements.cancelEditBtn.addEventListener("click", resetForm);
  elements.clearAllBtn.addEventListener("click", clearAllData);
  elements.itemTableBody.addEventListener("click", onTableAction);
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
  renderSummary();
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

  const rows = items.map((item) => {
    const calc = calculateCost(item);
    const replacement = formatReplacement(item);
    const statusClass = item.status === "sold" ? "sold" : item.status === "retired" ? "retired" : "";
    const costDisplay = calc.ok ? `${formatCurrency(calc.dailyCost)} / 天` : "无法计算";
    const detail = calc.ok ? escapeHtml(calc.details) : escapeHtml(calc.message);
    const formula = calc.ok ? escapeHtml(calc.formula) : "-";

    return `
      <tr>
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
  });

  elements.itemTableBody.innerHTML = rows.join("");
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

function saveItems() {
  const payload = {
    version: 1,
    items,
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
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
