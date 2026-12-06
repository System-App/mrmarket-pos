import { Clock, Cpu, FileClock, HardDrive, LayoutGrid, Printer, ShoppingCart, Smartphone, Store, Users } from 'lucide-preact';
import { navigate, route } from '../router';
import { MarketSettings, PrintingSettings, SaleSettings } from './settings/General';
import { HoursSettings } from './settings/Hours';
import { UsersSettings } from './settings/Users';
import { CategoriesSettings } from './settings/Categories';
import { BackupSettings } from './settings/Backup';
import { MobileSettings } from './settings/Mobile';
import { AuditLog, SystemSettings } from './settings/System';

const SECTIONS = [
  { id: 'market', label: 'مارکێت', icon: Store, view: MarketSettings },
  { id: 'hours', label: 'کاتی کار', icon: Clock, view: HoursSettings },
  { id: 'users', label: 'بەکارهێنەران', icon: Users, view: UsersSettings },
  { id: 'sale', label: 'فرۆشتن و کۆگا', icon: ShoppingCart, view: SaleSettings },
  { id: 'categories', label: 'پۆلەکان', icon: LayoutGrid, view: CategoriesSettings },
  { id: 'backup', label: 'باک-ئەپ', icon: HardDrive, view: BackupSettings },
  { id: 'printing', label: 'چاپکردن', icon: Printer, view: PrintingSettings },
  { id: 'mobile', label: 'ڕاپۆرت لە مۆبایل', icon: Smartphone, view: MobileSettings },
  { id: 'system', label: 'سیستەم و سکانەر', icon: Cpu, view: SystemSettings },
  { id: 'audit', label: 'تۆماری چاودێری', icon: FileClock, view: AuditLog },
];

export function SettingsScreen() {
  const id = route.value.split('?')[0].split('/')[2] ?? 'market';
  const current = SECTIONS.find((s) => s.id === id) ?? SECTIONS[0];
  const View = current.view;
  return (
    <div class="page">
      <div class="settings">
        <nav class="card set-menu" aria-label="بەشەکانی ڕێکخستن">
          {SECTIONS.map((s) => (
            <button key={s.id} class={current.id === s.id ? 'active' : ''} onClick={() => navigate(`/settings/${s.id}`)}>
              <s.icon size={19} /> {s.label}
            </button>
          ))}
        </nav>
        <div class="set-content" key={current.id}>
          <View />
        </div>
      </div>
    </div>
  );
}
