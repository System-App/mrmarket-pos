export type Permission =
  | 'creditSale'
  | 'debtPayment'
  | 'removeLine'
  | 'clearCart'
  | 'discount'
  | 'openPrice'
  | 'refund'
  | 'addProduct'
  | 'receiveStock'
  | 'changePriceAtSale'
  | 'editProduct'
  | 'viewCost'
  | 'viewReports';

export interface PermissionInfo {
  key: Permission;
  label: string;
  hint: string;
}

export const PERMISSIONS: PermissionInfo[] = [
  { key: 'creditSale', label: 'فرۆشتن بە قەرز', hint: 'فرۆشتن بە کڕیارێکی قەرز، لە سنووری قەرزەکەیدا' },
  { key: 'debtPayment', label: 'وەرگرتنی پارەی قەرز', hint: 'تۆمارکردنی پارەی کڕیارێک کە قەرزەکەی دەداتەوە' },
  { key: 'removeLine', label: 'لابردنی کاڵا لە سەبەتە', hint: 'لابردنی کاڵایەک دوای سکانکردن' },
  { key: 'clearCart', label: 'هەڵوەشاندنەوەی سەبەتە', hint: 'سڕینەوەی هەموو سەبەتەکە' },
  { key: 'discount', label: 'داشکاندن', hint: 'داشکاندن لە کۆی فرۆشتن، تا ئەو ڕێژەیەی بەڕێوەبەر دایدەنێت' },
  { key: 'openPrice', label: 'فرۆشتنی کاڵای گشتی', hint: 'فرۆشتنی کاڵایەک بە نرخی دەستی' },
  { key: 'refund', label: 'گەڕاندنەوەی کاڵا', hint: 'گەڕاندنەوەی کاڵا و پارە' },
  { key: 'addProduct', label: 'زیادکردنی کاڵای نوێ', hint: 'زیادکردنی کاڵایەک کە بارکۆدەکەی نەناسراوە' },
  { key: 'receiveStock', label: 'وەرگرتن و ژماردنی کۆگا', hint: 'وەرگرتنی کاڵا لە فرۆشیار و ژماردنی کۆگا' },
  { key: 'changePriceAtSale', label: 'گۆڕینی نرخ لە کاتی فرۆشتن', hint: 'گۆڕینی نرخی دێڕێک لە سەبەتەدا' },
  { key: 'editProduct', label: 'دەستکاریکردنی کاڵا و نرخ', hint: 'گۆڕینی ناو، نرخ و زانیاریی کاڵا' },
  { key: 'viewCost', label: 'بینینی نرخی کڕین و قازانج', hint: 'نرخی کڕین و قازانج لە شاشە و ڕاپۆرتەکان' },
  { key: 'viewReports', label: 'بینینی ڕاپۆرت', hint: 'داشبۆرد و ڕاپۆرتەکان' },
];

export type PermissionSet = Partial<Record<Permission, boolean>>;

export const PRESETS: { id: string; label: string; perms: PermissionSet; maxDiscountPercent: number }[] = [
  {
    id: 'basic',
    label: 'کاشێری ئاسایی',
    perms: { creditSale: true, debtPayment: true },
    maxDiscountPercent: 0,
  },
  {
    id: 'trusted',
    label: 'کاشێری متمانەپێکراو',
    perms: {
      creditSale: true,
      debtPayment: true,
      removeLine: true,
      clearCart: true,
      discount: true,
      openPrice: true,
      refund: true,
      addProduct: true,
      receiveStock: true,
    },
    maxDiscountPercent: 10,
  },
];

export interface PermissionHolder {
  role: 'manager' | 'cashier';
  permissions: PermissionSet;
}

export function can(user: PermissionHolder | null | undefined, perm: Permission): boolean {
  if (!user) return false;
  if (user.role === 'manager') return true;
  return user.permissions[perm] === true;
}
