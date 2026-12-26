import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item, ItemDraft, ItemStatus } from '../types/item';
import {
  calculateItemCost,
  formatCompactCurrency,
  formatCurrency,
  validateItemDraft,
  wouldCreateCycle,
} from '../utils/cost';
import { daysBetween, formatDuration, parseDateAtMidnight, todayString } from '../utils/date';

export interface PredecessorUpdate {
  id: string;
  status: 'sold' | 'retired';
  date: string;
  soldPrice: number | null;
}

interface ItemFormModalProps {
  isOpen: boolean;
  editingItem: Item | null;
  initialReplacementOfId: string;
  items: Item[];
  itemsById: Map<string, Item>;
  todayStr: string;
  onClose: () => void;
  onSave: (draft: ItemDraft, editingId: string | null, predecessorUpdate?: PredecessorUpdate) => void;
}

export function ItemFormModal({
  isOpen,
  editingItem,
  initialReplacementOfId,
  items,
  itemsById,
  todayStr,
  onClose,
  onSave,
}: ItemFormModalProps) {
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => todayString());
  const [purchasePrice, setPurchasePrice] = useState('');
  const [status, setStatus] = useState<ItemStatus>('active');
  const [replacementOfId, setReplacementOfId] = useState('');
  const [soldDate, setSoldDate] = useState('');
  const [soldPrice, setSoldPrice] = useState('');
  const [retiredDate, setRetiredDate] = useState('');
  const [error, setError] = useState('');

  // Optional convenience update when replacing a currently-active old item
  const [predecessorAction, setPredecessorAction] = useState<'none' | 'sold' | 'retired'>('none');
  const [predecessorDate, setPredecessorDate] = useState('');
  const [predecessorDateTouched, setPredecessorDateTouched] = useState(false);
  const [predecessorSoldPrice, setPredecessorSoldPrice] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const initialDate = todayString();
    setError('');
    setPredecessorAction('none');
    setPredecessorSoldPrice('');
    setPredecessorDateTouched(false);

    if (editingItem) {
      setName(editingItem.name);
      setPurchaseDate(editingItem.purchaseDate);
      setPurchasePrice(String(editingItem.purchasePrice));
      setStatus(editingItem.status);
      setReplacementOfId(editingItem.replacementOfId || '');
      setSoldDate(editingItem.soldDate || '');
      setSoldPrice(editingItem.soldPrice !== null ? String(editingItem.soldPrice) : '');
      setRetiredDate(editingItem.retiredDate || '');
      setPredecessorDate(editingItem.purchaseDate);
    } else {
      setName('');
      setPurchaseDate(initialDate);
      setPurchasePrice('');
      setStatus('active');
      setReplacementOfId(initialReplacementOfId || '');
      setSoldDate('');
      setSoldPrice('');
      setRetiredDate('');
      setPredecessorDate(initialDate);
    }

    const timer = window.setTimeout(() => {
      nameInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, editingItem, initialReplacementOfId]);

  // Prevent background body scroll when open
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const replacementCandidates = useMemo(() => {
    const editingId = editingItem?.id ?? null;
    const alreadyReplacedIds = new Set(
      items
        .filter((item) => item.id !== editingId && item.replacementOfId)
        .map((item) => item.replacementOfId),
    );
    return items
      .filter((item) => !wouldCreateCycle(itemsById, editingId, item.id))
      .map((item) => ({
        item,
        alreadyReplaced: alreadyReplacedIds.has(item.id),
      }));
  }, [items, itemsById, editingItem]);

  const selectedPredecessor = replacementOfId ? itemsById.get(replacementOfId) ?? null : null;
  const canQuickUpdatePredecessor =
    !editingItem && selectedPredecessor !== null && selectedPredecessor.status === 'active';

  // Build simulated Map so live preview reflects quick predecessor sold price
  const previewItemsById = useMemo(() => {
    if (!canQuickUpdatePredecessor || predecessorAction !== 'sold' || !selectedPredecessor) {
      return itemsById;
    }
    const parsedPredSold = Number.parseFloat(predecessorSoldPrice);
    if (!Number.isFinite(parsedPredSold) || parsedPredSold < 0) {
      return itemsById;
    }
    const next = new Map(itemsById);
    next.set(selectedPredecessor.id, {
      ...selectedPredecessor,
      status: 'sold',
      soldDate: predecessorDate || purchaseDate || todayStr,
      soldPrice: parsedPredSold,
    });
    return next;
  }, [
    canQuickUpdatePredecessor,
    predecessorAction,
    predecessorDate,
    predecessorSoldPrice,
    selectedPredecessor,
    itemsById,
    purchaseDate,
    todayStr,
  ]);

  const livePreview = useMemo(() => {
    const parsedPurchase = Number.parseFloat(purchasePrice);
    if (!purchaseDate || !Number.isFinite(parsedPurchase) || parsedPurchase < 0) {
      return null;
    }
    const parsedSold = soldPrice === '' ? null : Number.parseFloat(soldPrice);
    return calculateItemCost(
      {
        purchaseDate,
        purchasePrice: parsedPurchase,
        status,
        replacementOfId,
        soldDate: status === 'sold' ? soldDate : '',
        soldPrice: status === 'sold' && parsedSold !== null && Number.isFinite(parsedSold) ? parsedSold : null,
        retiredDate: status === 'retired' ? retiredDate : '',
      },
      previewItemsById,
      todayStr,
    );
  }, [
    purchaseDate,
    purchasePrice,
    status,
    replacementOfId,
    soldDate,
    soldPrice,
    retiredDate,
    previewItemsById,
    todayStr,
  ]);

  if (!isOpen) return null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    const parsedPurchase = purchasePrice === '' ? null : Number.parseFloat(purchasePrice);
    const parsedSold = soldPrice === '' ? null : Number.parseFloat(soldPrice);

    const draft: ItemDraft = {
      name: name.trim(),
      purchaseDate,
      purchasePrice: parsedPurchase !== null && Number.isFinite(parsedPurchase) ? parsedPurchase : null,
      status,
      replacementOfId,
      soldDate: status === 'sold' ? soldDate : '',
      soldPrice:
        status === 'sold' && parsedSold !== null && Number.isFinite(parsedSold) ? parsedSold : null,
      retiredDate: status === 'retired' ? retiredDate : '',
    };

    const validation = validateItemDraft(draft, editingItem?.id ?? null, itemsById, todayStr);
    if (!validation.ok) {
      setError(validation.message);
      return;
    }

    let predecessorUpdate: PredecessorUpdate | undefined;
    if (canQuickUpdatePredecessor && selectedPredecessor && predecessorAction !== 'none') {
      const effectivePredDate = predecessorDate || purchaseDate;
      const actionLabel = predecessorAction === 'sold' ? '卖出' : '退役';
      if (!effectivePredDate || !parseDateAtMidnight(effectivePredDate)) {
        setError(`请填写旧物「${selectedPredecessor.name}」的有效${actionLabel}日期。`);
        return;
      }
      if (daysBetween(selectedPredecessor.purchaseDate, effectivePredDate) == null) {
        setError(
          `旧物「${selectedPredecessor.name}」的${actionLabel}日期不能早于其买入日期（${selectedPredecessor.purchaseDate}）。`,
        );
        return;
      }

      if (predecessorAction === 'sold') {
        const predSold = Number.parseFloat(predecessorSoldPrice);
        if (!Number.isFinite(predSold) || predSold < 0) {
          setError(`请填写旧物「${selectedPredecessor.name}」的有效卖出价格。`);
          return;
        }
        predecessorUpdate = {
          id: selectedPredecessor.id,
          status: 'sold',
          date: effectivePredDate,
          soldPrice: predSold,
        };
      } else {
        predecessorUpdate = {
          id: selectedPredecessor.id,
          status: 'retired',
          date: effectivePredDate,
          soldPrice: null,
        };
      }
    }

    onSave(draft, editingItem?.id ?? null, predecessorUpdate);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-modal-title"
      className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] animate-fade-in"
      />

      {/* Mobile Bottom Sheet / Desktop Slide-over Drawer */}
      <div className="relative z-10 w-full md:max-w-lg max-h-[92dvh] md:max-h-none md:h-full bg-white dark:bg-[#161B22] rounded-t-3xl md:rounded-none md:border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col animate-sheet-up md:animate-drawer-in">
        {/* Mobile grab handle */}
        <div className="md:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-5 sm:px-6 py-3.5 md:py-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h2
              id="item-modal-title"
              className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {editingItem ? '编辑物品' : '新增物品'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {editingItem ? '修改记录后会立即重新计算日均成本' : '录入购入信息，支持关联旧物换新抵扣'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          id="item-drawer-form"
          onSubmit={handleSubmit}
          noValidate
          className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5 custom-scrollbar"
        >
          {/* Live Cost Preview Banner */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-slate-500 dark:text-slate-400">实时预估日均成本</div>
              {livePreview?.ok ? (
                <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 font-mono-num truncate">
                  {livePreview.formula} · {formatDuration(livePreview.days)}
                </div>
              ) : (
                <div className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                  {livePreview ? livePreview.message : '填写买入日期与价格后自动预览'}
                </div>
              )}
            </div>
            <div className="text-right shrink-0 font-mono-num">
              {livePreview?.ok ? (
                <span className="text-lg font-semibold text-teal-700 dark:text-teal-400">
                  {formatCurrency(livePreview.dailyCost)}
                  <span className="text-xs font-normal text-slate-400 ml-0.5">/天</span>
                </span>
              ) : (
                <span className="text-base font-medium text-slate-300 dark:text-slate-600">—</span>
              )}
            </div>
          </div>

          <div className="space-y-4">
            {/* Name */}
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                物品名称 <span className="text-rose-500">*</span>
              </span>
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="例如：iPhone 17 Pro"
                required
                className="w-full min-h-[44px] px-3.5 text-sm bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
              />
            </label>

            {/* Purchase Date & Price */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  买入日期 <span className="text-rose-500">*</span>
                </span>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(event) => {
                    const nextDate = event.target.value;
                    setPurchaseDate(nextDate);
                    if (!predecessorDateTouched) {
                      setPredecessorDate(nextDate);
                    }
                  }}
                  required
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono-num bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  买入价格（元） <span className="text-rose-500">*</span>
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={purchasePrice}
                  onChange={(event) => setPurchasePrice(event.target.value)}
                  placeholder="0.00"
                  required
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono-num bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                />
              </label>
            </div>

            {/* Replacement Of */}
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                接替哪件旧物（可选）
              </span>
              <select
                value={replacementOfId}
                onChange={(event) => {
                  setReplacementOfId(event.target.value);
                  setPredecessorAction('none');
                }}
                className="w-full min-h-[44px] px-3.5 text-sm bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
              >
                <option value="">不接替（独立物品）</option>
                {replacementCandidates.map(({ item, alreadyReplaced }) => (
                  <option
                    key={item.id}
                    value={item.id}
                    disabled={alreadyReplaced && item.id !== editingItem?.replacementOfId}
                  >
                    {item.name}（{item.purchaseDate}
                    {item.status === 'sold' && item.soldPrice !== null
                      ? ` · 卖出 ${formatCompactCurrency(item.soldPrice)}`
                      : ''}
                    {alreadyReplaced ? ' · 已被接替' : ''}）
                  </option>
                ))}
              </select>
              {selectedPredecessor &&
                selectedPredecessor.status === 'sold' &&
                selectedPredecessor.soldPrice !== null && (
                  <p className="text-xs text-teal-700 dark:text-teal-400 font-mono-num">
                    计算时将自动减去旧物卖出价 {formatCompactCurrency(selectedPredecessor.soldPrice)}
                  </p>
                )}
            </label>

            {/* Optional quick status update for predecessor */}
            {canQuickUpdatePredecessor && selectedPredecessor && (
              <div className="p-3.5 rounded-xl border border-teal-700/25 dark:border-teal-500/25 bg-teal-50/40 dark:bg-teal-950/20 space-y-3">
                <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  旧物「{selectedPredecessor.name}」当前仍为使用中，是否顺便更新状态？
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { value: 'none', label: '保持不变' },
                      { value: 'sold', label: '标记已卖出' },
                      { value: 'retired', label: '标记已退役' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPredecessorAction(opt.value)}
                      className={`min-h-[38px] px-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        predecessorAction === opt.value
                          ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-600 dark:border-teal-600'
                          : 'bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {predecessorAction !== 'none' && (
                  <div className={`grid grid-cols-1 ${predecessorAction === 'sold' ? 'sm:grid-cols-2' : ''} gap-3`}>
                    <label className="block space-y-1">
                      <span className="text-xs text-slate-600 dark:text-slate-400">
                        旧物{predecessorAction === 'sold' ? '卖出' : '退役'}日期（不早于 {selectedPredecessor.purchaseDate}）
                      </span>
                      <input
                        type="date"
                        min={selectedPredecessor.purchaseDate}
                        value={predecessorDate}
                        onChange={(event) => {
                          setPredecessorDate(event.target.value);
                          setPredecessorDateTouched(true);
                        }}
                        className="w-full min-h-[42px] px-3 text-sm font-mono-num bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                      />
                    </label>
                    {predecessorAction === 'sold' && (
                      <label className="block space-y-1">
                        <span className="text-xs text-slate-600 dark:text-slate-400">
                          旧物卖出价格（元）
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          value={predecessorSoldPrice}
                          onChange={(event) => setPredecessorSoldPrice(event.target.value)}
                          placeholder="输入旧物回血金额"
                          className="w-full min-h-[42px] px-3 text-sm font-mono-num bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                        />
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Status Segmented Control */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                当前状态
              </span>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
                {(
                  [
                    { value: 'active', label: '使用中' },
                    { value: 'sold', label: '已卖出' },
                    { value: 'retired', label: '已退役' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStatus(opt.value)}
                    className={`min-h-[40px] text-xs sm:text-sm font-medium rounded-md transition-colors cursor-pointer ${
                      status === opt.value
                        ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Conditional Sold Fields */}
            {status === 'sold' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    卖出日期 <span className="text-rose-500">*</span>
                  </span>
                  <input
                    type="date"
                    value={soldDate}
                    onChange={(event) => setSoldDate(event.target.value)}
                    className="w-full min-h-[44px] px-3.5 text-sm font-mono-num bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    卖出价格（元） <span className="text-rose-500">*</span>
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={soldPrice}
                    onChange={(event) => setSoldPrice(event.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-[44px] px-3.5 text-sm font-mono-num bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                  />
                </label>
              </div>
            )}

            {/* Conditional Retired Fields */}
            {status === 'retired' && (
              <label className="block space-y-1.5 pt-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  退役日期 <span className="text-rose-500">*</span>
                </span>
                <input
                  type="date"
                  value={retiredDate}
                  onChange={(event) => setRetiredDate(event.target.value)}
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono-num bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                />
              </label>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs sm:text-sm font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3.5 py-2.5"
            >
              {error}
            </p>
          )}
        </form>

        {/* Sticky Footer Actions */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] flex items-center gap-3 shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[46px] px-5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            form="item-drawer-form"
            className="flex-1 min-h-[46px] px-5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-xl transition-colors cursor-pointer"
          >
            {editingItem ? '保存修改' : '确认新增'}
          </button>
        </div>
      </div>
    </div>
  );
}
