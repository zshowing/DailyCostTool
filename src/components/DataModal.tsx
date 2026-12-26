import { Database, Download, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Item } from '../types/item';
import { parseImportedJson } from '../utils/storage';

interface DataModalProps {
  isOpen: boolean;
  existingItems: Item[];
  onClose: () => void;
  onExportJson: () => void;
  onImportItems: (imported: Item[], mode: 'replace' | 'merge', skippedCount: number) => void;
  onLoadSample: () => void;
  onRequestClearAll: () => void;
}

export function DataModal({
  isOpen,
  existingItems,
  onClose,
  onExportJson,
  onImportItems,
  onLoadSample,
  onRequestClearAll,
}: DataModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [error, setError] = useState('');
  const itemCount = existingItems.length;

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const result = parseImportedJson(text, importMode === 'merge' ? existingItems : []);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onImportItems(result.items, importMode, result.skippedCount);
      onClose();
    } catch {
      setError('读取文件失败，请重试。');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="data-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] animate-fade-in"
      />

      <div className="relative z-10 w-full sm:max-w-md bg-white dark:bg-[#161B22] rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-sheet-up pb-safe">
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2
              id="data-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              数据备份与管理
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              数据默认保存在本机浏览器中 · 当前共 {itemCount} 件物品
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Import section */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                导入 JSON 备份
              </span>
              <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md text-xs">
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                    importMode === 'replace'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  覆盖当前
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('merge')}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                    importMode === 'merge'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  合并追加
                </button>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[46px] px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              选择 JSON 文件导入
            </button>
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3 py-2"
            >
              {error}
            </p>
          )}

          {/* Export & Sample actions */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <button
              type="button"
              onClick={() => {
                onExportJson();
                onClose();
              }}
              disabled={itemCount === 0}
              className="w-full min-h-[46px] px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-xl transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              <Download className="w-4 h-4" />
              导出数据备份 (.json)
            </button>

            <button
              type="button"
              onClick={() => {
                onLoadSample();
                onClose();
              }}
              className="w-full min-h-[44px] px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4 text-slate-500" />
              载入默认示例数据
            </button>
          </div>

          {/* Danger zone */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestClearAll();
              }}
              disabled={itemCount === 0}
              className="w-full min-h-[44px] px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              清空全部本地数据
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
