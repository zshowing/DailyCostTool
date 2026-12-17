import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DataModal } from './components/DataModal';
import { Header } from './components/Header';
import { ItemFormModal, type PredecessorUpdate } from './components/ItemFormModal';
import { ItemListView } from './components/ItemListView';
import { MobileBottomBar } from './components/MobileBottomBar';
import { SummaryStrip } from './components/SummaryStrip';
import { TimelineView, type TimelineViewHandle } from './components/TimelineView';
import { ToastContainer } from './components/ToastContainer';
import { Toolbar } from './components/Toolbar';
import type {
  Item,
  ItemDraft,
  ItemGroup,
  SortOption,
  StatusFilter,
  ToastMessage,
  ViewMode,
} from './types/item';
import {
  buildGroups,
  calculateGroupCost,
  calculatePortfolioSummary,
  getUsageDays,
} from './utils/cost';
import { todayString } from './utils/date';
import {
  THEME_STATE_KEY,
  createId,
  exportItemsToJson,
  fetchDefaultTemplate,
  hasBeenInitialized,
  loadCollapsedGroups,
  loadStoredItems,
  loadViewMode,
  saveCollapsedGroups,
  saveStoredItems,
  saveViewMode,
} from './utils/storage';
import { exportTimelineToPng } from './utils/timelineExport';

export function App() {
  const [items, setItems] = useState<Item[]>(() => loadStoredItems().items);
  const [currentView, setCurrentView] = useState<ViewMode>(() => loadViewMode());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => loadCollapsedGroups());
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );

  // Filters, sorting & display preferences
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('default');
  const [showFormula, setShowFormula] = useState<boolean>(() => {
    try {
      return localStorage.getItem('daily-cost-tool:show-formula:v1') === '1';
    } catch {
      return false;
    }
  });

  const handleToggleFormula = useCallback(() => {
    setShowFormula((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('daily-cost-tool:show-formula:v1', next ? '1' : '0');
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  // Modals & drawers
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [initialReplacementOfId, setInitialReplacementOfId] = useState('');
  const [dataModalOpen, setDataModalOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Export & notifications
  const [isExportingTimeline, setIsExportingTimeline] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const timelineRef = useRef<TimelineViewHandle | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const todayStr = todayString();

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = createId();
    setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((entry) => entry.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((entry) => entry.id !== id));
  }, []);

  // Load default template once on genuine first visit
  useEffect(() => {
    if (hasBeenInitialized()) return;
    let active = true;
    fetchDefaultTemplate()
      .then((templateItems) => {
        if (!active || !templateItems.length) return;
        setItems(templateItems);
        saveStoredItems(templateItems);
      })
      .catch(() => {
        // Ignore if template file is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  // Global "/" shortcut to focus search in List view
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        currentView === 'list' &&
        !formOpen &&
        !dataModalOpen &&
        !confirmState
      ) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentView, formOpen, dataModalOpen, confirmState]);

  const updateItems = useCallback((nextItems: Item[]) => {
    setItems(nextItems);
    saveStoredItems(nextItems);
  }, []);

  const handleChangeView = useCallback((view: ViewMode) => {
    setCurrentView(view);
    saveViewMode(view);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem(THEME_STATE_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  // Derived data (memoized O(1) lookups & groups)
  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const allGroups = useMemo(() => buildGroups(items), [items]);
  const summary = useMemo(
    () => calculatePortfolioSummary(items, allGroups, itemsById, todayStr),
    [items, allGroups, itemsById, todayStr],
  );

  // Filtered and sorted groups for List View
  const filteredGroups = useMemo<ItemGroup[]>(() => {
    const query = searchQuery.trim().toLowerCase();

    const filtered = allGroups
      .map((group) => {
        const titleMatches = query ? group.title.toLowerCase().includes(query) : true;
        const matchingItems = group.items.filter((item) => {
          const statusMatches = statusFilter === 'all' || item.status === statusFilter;
          const queryMatches =
            !query || titleMatches || item.name.toLowerCase().includes(query);
          return statusMatches && queryMatches;
        });
        if (!matchingItems.length) return null;
        return {
          ...group,
          items: matchingItems,
        };
      })
      .filter((group): group is ItemGroup => group !== null);

    if (sortBy === 'default') {
      return filtered;
    }

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      const calcA = calculateGroupCost(a.items, todayStr);
      const calcB = calculateGroupCost(b.items, todayStr);

      if (sortBy === 'daily-desc') {
        const valA = calcA.ok ? calcA.dailyCost : -Infinity;
        const valB = calcB.ok ? calcB.dailyCost : -Infinity;
        return valB - valA;
      }
      if (sortBy === 'daily-asc') {
        const valA = calcA.ok ? calcA.dailyCost : Infinity;
        const valB = calcB.ok ? calcB.dailyCost : Infinity;
        return valA - valB;
      }
      if (sortBy === 'newest') {
        const dateA = a.items[0]?.purchaseDate ?? '';
        const dateB = b.items[0]?.purchaseDate ?? '';
        return dateB.localeCompare(dateA);
      }
      if (sortBy === 'longest') {
        const daysA = a.items.reduce((sum, item) => sum + (getUsageDays(item, todayStr) ?? 0), 0);
        const daysB = b.items.reduce((sum, item) => sum + (getUsageDays(item, todayStr) ?? 0), 0);
        return daysB - daysA;
      }
      return 0;
    });

    return sorted;
  }, [allGroups, searchQuery, statusFilter, sortBy, todayStr]);

  const allCollapsed =
    filteredGroups.length > 0 && filteredGroups.every((g) => collapsedGroups.has(g.id));

  const handleToggleGroup = useCallback((groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      saveCollapsedGroups(next);
      return next;
    });
  }, []);

  const handleToggleAllGroups = useCallback(() => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (allCollapsed) {
        filteredGroups.forEach((g) => next.delete(g.id));
      } else {
        filteredGroups.forEach((g) => next.add(g.id));
      }
      saveCollapsedGroups(next);
      return next;
    });
  }, [allCollapsed, filteredGroups]);

  // CRUD handlers
  const handleOpenAdd = useCallback(() => {
    setEditingItem(null);
    setInitialReplacementOfId('');
    setFormOpen(true);
  }, []);

  const handleReplaceItem = useCallback((item: Item) => {
    setEditingItem(null);
    setInitialReplacementOfId(item.id);
    setFormOpen(true);
  }, []);

  const handleEditItem = useCallback((item: Item) => {
    setEditingItem(item);
    setInitialReplacementOfId('');
    setFormOpen(true);
  }, []);

  const handleSaveItem = useCallback(
    (draft: ItemDraft, editingId: string | null, predecessorUpdate?: PredecessorUpdate) => {
      const nowIso = new Date().toISOString();
      let nextItems = [...items];

      // Optional quick update for the replaced predecessor
      if (predecessorUpdate) {
        nextItems = nextItems.map((entry) => {
          if (entry.id !== predecessorUpdate.id) return entry;
          return {
            ...entry,
            status: predecessorUpdate.status,
            soldDate: predecessorUpdate.status === 'sold' ? predecessorUpdate.date : '',
            soldPrice: predecessorUpdate.status === 'sold' ? predecessorUpdate.soldPrice : null,
            retiredDate: predecessorUpdate.status === 'retired' ? predecessorUpdate.date : '',
            updatedAt: nowIso,
          };
        });
      }

      if (editingId) {
        nextItems = nextItems.map((entry) =>
          entry.id === editingId
            ? {
                ...entry,
                name: draft.name,
                purchaseDate: draft.purchaseDate,
                purchasePrice: draft.purchasePrice ?? 0,
                status: draft.status,
                replacementOfId: draft.replacementOfId,
                soldDate: draft.soldDate,
                soldPrice: draft.soldPrice,
                retiredDate: draft.retiredDate,
                updatedAt: nowIso,
              }
            : entry,
        );
        pushToast({ message: `已更新「${draft.name}」` });
      } else {
        const newItem: Item = {
          id: createId(),
          name: draft.name,
          purchaseDate: draft.purchaseDate,
          purchasePrice: draft.purchasePrice ?? 0,
          status: draft.status,
          replacementOfId: draft.replacementOfId,
          soldDate: draft.soldDate,
          soldPrice: draft.soldPrice,
          retiredDate: draft.retiredDate,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        nextItems = [newItem, ...nextItems];
        pushToast({ message: `已新增「${draft.name}」` });
      }

      updateItems(nextItems);
      setFormOpen(false);
      setEditingItem(null);
      setInitialReplacementOfId('');
    },
    [items, updateItems, pushToast],
  );

  const handleDeleteItem = useCallback(
    (item: Item) => {
      setConfirmState({
        title: `删除「${item.name}」？`,
        description: '删除后若存在接替该物品的记录，其接替关联将被自动解除。',
        confirmLabel: '确认删除',
        onConfirm: () => {
          const snapshot = items;
          const next = items
            .filter((entry) => entry.id !== item.id)
            .map((entry) =>
              entry.replacementOfId === item.id ? { ...entry, replacementOfId: '' } : entry,
            );
          updateItems(next);
          setConfirmState(null);
          pushToast({
            message: `已删除「${item.name}」`,
            action: {
              label: '撤销',
              onClick: () => updateItems(snapshot),
            },
          });
        },
      });
    },
    [items, updateItems, pushToast],
  );

  const handleRequestClearAll = useCallback(() => {
    if (!items.length) return;
    setConfirmState({
      title: '清空全部本地数据？',
      description: `将移除当前全部 ${items.length} 件物品记录。删除后可短时间内点击通知栏撤销。`,
      confirmLabel: '确认清空',
      onConfirm: () => {
        const snapshot = items;
        updateItems([]);
        setConfirmState(null);
        pushToast({
          message: '已清空全部数据',
          action: {
            label: '撤销',
            onClick: () => updateItems(snapshot),
          },
        });
      },
    });
  }, [items, updateItems, pushToast]);

  const handleImportItems = useCallback(
    (imported: Item[], mode: 'replace' | 'merge') => {
      const snapshot = items;
      if (mode === 'replace') {
        updateItems(imported);
        pushToast({
          message: `已导入 ${imported.length} 件物品（覆盖原有数据）`,
          action: snapshot.length
            ? { label: '撤销', onClick: () => updateItems(snapshot) }
            : undefined,
        });
        return;
      }

      const existingIds = new Set(items.map((item) => item.id));
      const newOnes = imported.filter((item) => !existingIds.has(item.id));
      updateItems([...newOnes, ...items]);
      pushToast({
        message: `已合并新增 ${newOnes.length} 件物品`,
        action: { label: '撤销', onClick: () => updateItems(snapshot) },
      });
    },
    [items, updateItems, pushToast],
  );

  const handleLoadSample = useCallback(async () => {
    try {
      const sample = await fetchDefaultTemplate();
      if (!sample.length) {
        pushToast({ message: '示例模板为空' });
        return;
      }
      const snapshot = items;
      updateItems(sample);
      pushToast({
        message: `已载入 ${sample.length} 件示例数据`,
        action: snapshot.length
          ? { label: '撤销', onClick: () => updateItems(snapshot) }
          : undefined,
      });
    } catch {
      pushToast({ message: '载入示例数据失败' });
    }
  }, [items, updateItems, pushToast]);

  const handleExportJson = useCallback(() => {
    if (!items.length) return;
    exportItemsToJson(items);
    pushToast({ message: '已导出 JSON 备份文件' });
  }, [items, pushToast]);

  const handleExportTimeline = useCallback(async () => {
    if (isExportingTimeline || !timelineRef.current) return;
    const payload = timelineRef.current.getExportPayload(isDark);
    if (!payload) {
      pushToast({ message: '暂无可导出的时间线数据' });
      return;
    }
    setIsExportingTimeline(true);
    try {
      const format = await exportTimelineToPng(payload);
      pushToast({
        message: format === 'png' ? '已保存高清时间线 PNG 图片' : '已保存时间线 SVG 矢量图',
      });
    } catch {
      pushToast({ message: '导出时间线失败，请重试' });
    } finally {
      setIsExportingTimeline(false);
    }
  }, [isExportingTimeline, isDark, pushToast]);

  const handleResetFilters = useCallback(() => {
    setSearchQuery('');
    setStatusFilter('all');
    setSortBy('default');
  }, []);

  return (
    <div id="top" className="min-h-dvh flex flex-col">
      <Header
        currentView={currentView}
        onChangeView={handleChangeView}
        onOpenAdd={handleOpenAdd}
        onOpenDataModal={() => setDataModalOpen(true)}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-7 pb-24 md:pb-12 space-y-6">
        <SummaryStrip summary={summary} todayStr={todayStr} />

        <section aria-label="物品工作区" className="space-y-4">
          <Toolbar
            currentView={currentView}
            onChangeView={handleChangeView}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchInputRef={searchInputRef}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            sortBy={sortBy}
            onSortChange={setSortBy}
            allCollapsed={allCollapsed}
            onToggleAllGroups={handleToggleAllGroups}
            showFormula={showFormula}
            onToggleFormula={handleToggleFormula}
            hasGroups={filteredGroups.length > 0}
            onExportTimeline={handleExportTimeline}
            isExportingTimeline={isExportingTimeline}
            hasItems={items.length > 0}
          />

          {currentView === 'list' ? (
            <ItemListView
              groups={filteredGroups}
              totalItemCount={items.length}
              itemsById={itemsById}
              collapsedGroups={collapsedGroups}
              showFormula={showFormula}
              todayStr={todayStr}
              onToggleGroup={handleToggleGroup}
              onEditItem={handleEditItem}
              onDeleteItem={handleDeleteItem}
              onReplaceItem={handleReplaceItem}
              onOpenAdd={handleOpenAdd}
              onLoadSample={handleLoadSample}
              onResetFilters={handleResetFilters}
            />
          ) : (
            <TimelineView
              ref={timelineRef}
              groups={allGroups}
              items={items}
              itemsById={itemsById}
              todayStr={todayStr}
              onEditItem={handleEditItem}
              onOpenAdd={handleOpenAdd}
              onLoadSample={handleLoadSample}
            />
          )}
        </section>
      </main>

      <footer className="hidden md:block border-t border-slate-200/80 dark:border-slate-800/80 py-5">
        <div className="max-w-6xl mx-auto px-6 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
          <span>Daily Cost Tool · 所有数据仅保存在本地浏览器</span>
          <span>快捷键：按 / 搜索 · Esc 关闭弹窗</span>
        </div>
      </footer>

      <MobileBottomBar
        currentView={currentView}
        onChangeView={handleChangeView}
        onOpenAdd={handleOpenAdd}
        onOpenDataModal={() => setDataModalOpen(true)}
      />

      <ItemFormModal
        isOpen={formOpen}
        editingItem={editingItem}
        initialReplacementOfId={initialReplacementOfId}
        items={items}
        itemsById={itemsById}
        onClose={() => {
          setFormOpen(false);
          setEditingItem(null);
          setInitialReplacementOfId('');
        }}
        onSave={handleSaveItem}
      />

      <DataModal
        isOpen={dataModalOpen}
        itemCount={items.length}
        onClose={() => setDataModalOpen(false)}
        onExportJson={handleExportJson}
        onImportItems={handleImportItems}
        onLoadSample={handleLoadSample}
        onRequestClearAll={handleRequestClearAll}
      />

      <ConfirmDialog
        isOpen={confirmState !== null}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
