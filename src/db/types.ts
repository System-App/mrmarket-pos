import type { WorkSchedule } from '../core/businessDay';
import type { SecretHash } from '../core/crypto';
import type { PermissionSet } from '../core/permissions';

export type Unit = 'pc' | 'kg';

export interface User {
  id: string;
  name: string;
  role: 'manager' | 'cashier';
  pin: SecretHash;
  permissions: PermissionSet;
  maxDiscountPercent: number;
  color: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  order: number;
}

export interface Product {
  id: string;
  name: string;
  nameNorm: string;
  categoryId: string | null;
  /** Selling price per piece, or per kg for weighed items. */
  price: number;
  /** Average buying cost per piece / per kg. 0 = unknown. */
  cost: number;
  unit: Unit;
  /** Stock in thousandths of a piece, or grams. */
  stockMilli: number;
  /** True once the stock was entered (initial stock, receiving or a count).
   *  Products learned at the till start untracked, so they raise no stock alerts. */
  stockTracked: boolean;
  minStockMilli: number;
  /** Nearest expiry date, 'YYYY-MM-DD'. */
  expiry: string | null;
  active: boolean;
  quick: boolean;
  quickOrder: number;
  icon: string | null;
  color: string | null;
  image: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Barcode {
  code: string;
  productId: string;
  /** Pieces per scanned unit: 1 for the item itself, 12 for a carton of 12. */
  packSize: number;
  /** Price of the pack; null means packSize x product price. */
  packPrice: number | null;
  internal: boolean;
  createdAt: number;
}

export interface SaleLine {
  key: string;
  productId: string | null;
  name: string;
  barcode: string | null;
  unit: Unit;
  packSize: number;
  /** Quantity of sold units in thousandths (pieces/packs), or grams. */
  qtyMilli: number;
  unitPrice: number;
  total: number;
  /** Cost of one sold unit at the time of sale (0 = unknown). */
  unitCost: number;
  originalPrice: number | null;
  returnedMilli: number;
  note: string | null;
}

export interface Approval {
  action: string;
  byId: string;
  byName: string;
  at: number;
}

export interface Sale {
  id: string;
  number: number;
  createdAt: number;
  businessDate: string;
  userId: string;
  userName: string;
  shiftId: string;
  lines: SaleLine[];
  subtotal: number;
  discount: number;
  total: number;
  /** Part of the total paid in cash. */
  cashPart: number;
  /** Cash the customer handed over. */
  cashReceived: number;
  change: number;
  /** Part of the total added to the customer's debt. */
  creditPart: number;
  customerId: string | null;
  customerName: string | null;
  approvals: Approval[];
  returnedTotal: number;
  status: 'done' | 'partial-return' | 'returned';
}

export interface ReturnLine {
  key: string;
  productId: string | null;
  name: string;
  unit: Unit;
  packSize: number;
  qtyMilli: number;
  amount: number;
  restock: boolean;
}

export interface ReturnDoc {
  id: string;
  number: number;
  saleId: string;
  saleNumber: number;
  createdAt: number;
  businessDate: string;
  userId: string;
  userName: string;
  shiftId: string;
  lines: ReturnLine[];
  total: number;
  cashRefund: number;
  debtReduce: number;
  customerId: string | null;
  reason: string;
  approvals: Approval[];
}

export type StockMoveType = 'initial' | 'sale' | 'return' | 'receive' | 'count' | 'damage' | 'adjust';

export interface StockMove {
  id: string;
  productId: string;
  deltaMilli: number;
  type: StockMoveType;
  refId: string | null;
  at: number;
  userId: string;
  unitCost: number | null;
}

export interface ReceiptLine {
  productId: string;
  name: string;
  qtyMilli: number;
  unitCost: number | null;
  expiry: string | null;
}

export interface StockReceipt {
  id: string;
  number: number;
  at: number;
  businessDate: string;
  userId: string;
  userName: string;
  supplier: string;
  lines: ReceiptLine[];
  totalCost: number;
  note: string;
}

export interface Customer {
  id: string;
  name: string;
  nameNorm: string;
  phone: string;
  note: string;
  limit: number;
  /** Cached sum of the debt ledger. Verified at startup. */
  balance: number;
  active: boolean;
  frozen: boolean;
  cardCode: string;
  createdAt: number;
  updatedAt: number;
}

export type DebtTxType = 'sale' | 'payment' | 'return' | 'writeoff' | 'opening';

export interface DebtTx {
  id: string;
  customerId: string;
  type: DebtTxType;
  /** Positive increases the debt, negative decreases it. */
  amount: number;
  at: number;
  businessDate: string;
  userId: string;
  userName: string;
  shiftId: string | null;
  refId: string | null;
  note: string;
}

export interface ShiftTotals {
  salesCount: number;
  salesTotal: number;
  cashSales: number;
  creditSales: number;
  debtPayments: number;
  cashRefunds: number;
  debtRefunds: number;
  discounts: number;
  removedLines: number;
  byUser: { userId: string; userName: string; count: number; total: number }[];
}

export interface Shift {
  id: string;
  number: number;
  status: 'open' | 'closed';
  businessDate: string;
  openedAt: number;
  openedBy: string;
  openedByName: string;
  openingCash: number;
  closedAt: number | null;
  closedBy: string | null;
  closedByName: string | null;
  countedCash: number | null;
  expectedCash: number | null;
  difference: number | null;
  denominations: Record<string, number> | null;
  note: string;
  totals: ShiftTotals | null;
}

export interface CartLine extends Omit<SaleLine, 'returnedMilli'> {}

export interface HeldCart {
  id: string;
  createdAt: number;
  userId: string;
  userName: string;
  label: string;
  lines: CartLine[];
}

export interface CountLine {
  productId: string;
  name: string;
  unit: Unit;
  expectedMilli: number;
  countedMilli: number;
}

export interface StockCount {
  id: string;
  createdAt: number;
  userId: string;
  userName: string;
  status: 'open' | 'applied' | 'cancelled';
  lines: CountLine[];
  appliedAt: number | null;
  appliedBy: string | null;
}

export interface AuditEntry {
  seq?: number;
  at: number;
  userId: string;
  userName: string;
  action: string;
  summary: string;
  data?: unknown;
}

export interface OutboxEntry {
  seq?: number;
  at: number;
  table: string;
  op: 'put' | 'delete';
  key: string;
  row?: unknown;
  sent: 0 | 1;
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface Settings {
  market: { name: string; address: string; phone: string; footer: string };
  schedule: WorkSchedule;
  reminders: { closeMinutesBefore: number };
  sale: { kgRoundStep: 0 | 250; allowNegativeStock: boolean; summarySeconds: number };
  stock: { deadDays: number; expiryWarnDays: number; shoppingDays: number };
  debt: { warnPercent: number };
  security: { autoLockMinutes: number };
  sound: { enabled: boolean; volume: number };
  theme: 'light' | 'dark' | 'auto';
  printing: { enabled: boolean; paperWidth: 58 | 80; printByDefault: boolean; showLogo: boolean };
  backup: { intervalMinutes: number; keepDaily: number; keepMonthly: number };
  sync: { enabled: boolean; firebase: FirebaseWebConfig | null; storeId: string; deviceEmail: string; managerUid: string };
  /** Milliseconds between the keys a barcode scanner types (raised for slow wireless scanners). */
  scanner: { maxAvgGap: number; resetGap: number };
}
