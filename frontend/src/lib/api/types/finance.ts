export type FinanceHealth = "GREEN" | "AMBER" | "RED";

export type AdminOverviewDto = {
  headline: {
    totalSalesGhs?: string;
    vendorShareGhs?: string;
    adminRevenueGhs?: string;
    expensesGhs?: string;
    netGhs?: string;
    netHealth?: FinanceHealth;
    paidOrders?: number;
    remaining?: { since: string; ghs: string; health: FinanceHealth };
  };
  attention: {
    label: string;
    count: number;
    amountGhs?: string;
    severity: "high" | "normal" | "info";
    href?: string | null;
  }[];
  moneyPosition: {
    owedByStores?: string;
    owedByStoresGhs?: string;
    refundsAwaitingApproval?: number | string;
    refundsAwaitingApprovalGhs?: string;
    expensesAwaitingApproval?: number | string;
    expensesAwaitingApprovalGhs?: string;
    note?: string | null;
  };
};

export type FinancePeriodDto = {
  revenue: {
    totalGhs: string;
    vendorShareGhs: string;
    adminRevenueGhs: string;
    salesGhs: string;
    commissionGhs: string;
    serviceFeesGhs: string;
    paystackFeesGhs: string;
    paidOrders: number;
  };
  expenses: {
    totalGhs: string;
    byCategory: { category: string; amountGhs: string }[];
  };
  netGhs: string;
  health: FinanceHealth;
};

export type FinanceSummaryDto = {
  remaining: { ghs: string; health: FinanceHealth; since: string; note?: string | null };
  safetyThresholdGhs: string;
  periods: { month: FinancePeriodDto; year: FinancePeriodDto; all: FinancePeriodDto };
  pendingExpenses: { count: number; amountGhs: string; awaitingYourVote: number };
};

export type FinanceMonthlyDto = {
  months: {
    month: string;
    revenueGhs: string;
    expensesGhs: string;
    netGhs: string;
  }[];
};

export type ExpenseCategoryDto =
  | string
  | {
      key?: string;
      value?: string;
      code?: string;
      name?: string;
      label?: string;
    };

export type AdminExpenseDto = {
  id: string;
  incurredOn: string;
  description: string;
  category: string;
  categoryLabel?: string;
  supplier: string | null;
  amountGhs: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "CANCELLED";
  kind: "EXPENSE" | "REVERSAL";
  recordedBy: string;
  approvals: {
    received: number;
    needed: number;
    waitingFor: string[];
  };
  canVote?: boolean;
  canCancel?: boolean;
  canReverse?: boolean;
  receiptUrl?: string | null;
  decisionNote?: string | null;
  reversalId?: string | null;
  reason?: string | null;
  votes?: {
    name: string;
    decision: string;
    note: string | null;
    createdAt: string;
    isYou?: boolean;
  }[];
  createdAt?: string;
};

export type AdminExpensesDto = { items: AdminExpenseDto[] };

export type ExpenseRecordDto = {
  id: string;
  status: AdminExpenseDto["status"];
  selfApproved?: boolean;
  replay?: boolean;
  expiresInDays?: number;
  approvalExpiresInDays?: number;
};

export type ProtectedSettingChangeDto = {
  id: string;
  setting: string;
  oldValue: unknown;
  newValue: unknown;
  askedBy: string;
  askedAt: string;
  expiresAt: string;
  status: "PENDING" | "APPLIED" | "REJECTED" | "CANCELLED" | "EXPIRED";
  canApprove?: boolean;
  canCancel?: boolean;
  note?: string | null;
};

export type ProtectedSettingChangesDto = { items: ProtectedSettingChangeDto[] };
