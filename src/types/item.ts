export type ItemStatus = 'active' | 'sold' | 'retired';

export interface Item {
  id: string;
  name: string;
  purchaseDate: string;
  purchasePrice: number;
  status: ItemStatus;
  replacementOfId: string;
  soldDate: string;
  soldPrice: number | null;
  retiredDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItemDraft {
  name: string;
  purchaseDate: string;
  purchasePrice: number | null;
  status: ItemStatus;
  replacementOfId: string;
  soldDate: string;
  soldPrice: number | null;
  retiredDate: string;
}

export interface ItemGroup {
  id: string;
  head: Item;
  items: Item[];
  title: string;
}

export interface DisplayItemGroup extends ItemGroup {
  fullItems: Item[];
}

export type CostCalculation =
  | {
      ok: true;
      dailyCost: number;
      netCost: number;
      adjustedPurchasePrice: number;
      days: number;
      formula: string;
      details: string;
      endDate: string;
    }
  | {
      ok: false;
      message: string;
    };

export type GroupCostCalculation =
  | {
      ok: true;
      dailyCost: number;
      totalPurchase: number;
      totalSold: number;
      netCost: number;
      totalDays: number;
      formula: string;
      details: string;
    }
  | {
      ok: false;
      message: string;
    };

export interface GroupCostSeriesPoint {
  date: Date;
  dateStr: string;
  timestamp: number;
  cost: number;
}

export interface PortfolioSummary {
  totalItems: number;
  activeCount: number;
  soldCount: number;
  retiredCount: number;
  groupCount: number;
  activeDailyTotal: number;
  totalPurchase: number;
  totalRecovered: number;
  totalNetSpend: number;
  bestValueItem: {
    name: string;
    dailyCost: number;
    days: number;
  } | null;
}

export type ViewMode = 'list' | 'timeline';

export type StatusFilter = 'all' | ItemStatus;

export type SortOption =
  | 'default'
  | 'daily-desc'
  | 'daily-asc'
  | 'newest'
  | 'longest';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: string;
  message: string;
  tone?: 'neutral' | 'success' | 'danger';
  action?: ToastAction;
}
