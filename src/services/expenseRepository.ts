import { BusinessExpense, ExpenseCategory } from '../types/store';

const EXPENSES_KEY = 'vegify_expenses_v1';

export const EXPENSE_CATEGORIES: { id: ExpenseCategory; label: string; group: 'delivery' | 'other' }[] = [
  { id: 'delivery', label: 'Delivery Expenses', group: 'delivery' },
  { id: 'packaging', label: 'Packaging & Bags', group: 'other' },
  { id: 'transport', label: 'Mandi Transport', group: 'other' },
  { id: 'spoilage', label: 'Spoilage / Wastage', group: 'other' },
  { id: 'marketing', label: 'Marketing & Offers', group: 'other' },
  { id: 'operations', label: 'Staff / Operations', group: 'other' },
  { id: 'other', label: 'Other Expenses', group: 'other' },
];

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> =
  EXPENSE_CATEGORIES.reduce(
    (acc, c) => {
      acc[c.id] = c.label;
      return acc;
    },
    {} as Record<ExpenseCategory, string>
  );

function readExpenses(): BusinessExpense[] {
  try {
    const raw = window.localStorage.getItem(EXPENSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BusinessExpense[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e) =>
          e &&
          typeof e.id === 'string' &&
          typeof e.date === 'string' &&
          typeof e.title === 'string' &&
          Number.isFinite(e.amount) &&
          e.amount >= 0
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

function writeExpenses(expenses: BusinessExpense[]): void {
  try {
    window.localStorage.setItem(EXPENSES_KEY, JSON.stringify(expenses));
  } catch {
    // Ignore storage quota errors
  }
}

export const expenseRepository = {
  list(): BusinessExpense[] {
    return readExpenses();
  },

  upsert(expense: BusinessExpense): BusinessExpense[] {
    const current = this.list();
    const clean: BusinessExpense = {
      ...expense,
      title: expense.title.trim(),
      amount: Math.max(0, Math.round(expense.amount * 100) / 100),
      note: expense.note?.trim() || undefined,
    };
    const idx = current.findIndex((e) => e.id === clean.id);
    const next =
      idx >= 0
        ? current.map((e) => (e.id === clean.id ? clean : e))
        : [clean, ...current];
    next.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    writeExpenses(next);
    return next;
  },

  remove(id: string): BusinessExpense[] {
    const next = this.list().filter((e) => e.id !== id);
    writeExpenses(next);
    return next;
  },

  replaceAll(expenses: BusinessExpense[]): BusinessExpense[] {
    const sorted = expenses
      .filter(
        (e) =>
          e &&
          typeof e.id === 'string' &&
          typeof e.date === 'string' &&
          typeof e.title === 'string' &&
          Number.isFinite(e.amount) &&
          e.amount >= 0
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    writeExpenses(sorted);
    return sorted;
  },
};
