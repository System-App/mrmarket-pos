import { useEffect } from 'preact/hooks';
import {
  ChartColumn,
  CircleHelp,
  CloudCheck,
  CloudOff,
  HardDrive,
  LayoutDashboard,
  Lock,
  Package,
  Receipt,
  Settings as SettingsIcon,
  ShoppingCart,
  Undo2,
  Users,
  Wallet,
} from 'lucide-preact';
import { formatDate, formatTime12 } from '../core/dates';
import { closingTimeOf } from '../core/businessDay';
import { currentUser, initialized, openShift, returnUser, settings, updateReady, clockWarning, businessDate, isManager, now } from './state';
import { has, lock, startIdleWatch, stepBack, refreshShift } from './session';
import { route, navigate, startsWith } from './router';
import { loadCatalog } from './catalog';
import { restoreCart } from './cart';
import { ApprovalHost, ConfirmHost, ToastHost } from './components/hosts';
import { Avatar } from './components/ui';
import { BrandMark } from './components/Brand';
import { backupStatus, startBackupScheduler, runBackup } from '../services/backupService';
import { syncState, startSync } from '../services/sync';
import { applyUpdate } from '../services/updates';
import { verifyIntegrity } from '../db/integrity';
import { SetupWizard } from './screens/SetupWizard';
import { LoginScreen } from './screens/LoginScreen';
import { SaleScreen } from './screens/SaleScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { ProductsScreen } from './screens/ProductsScreen';
import { CustomersScreen } from './screens/CustomersScreen';
import { ShiftScreen } from './screens/ShiftScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { GuideScreen } from './screens/GuideScreen';

export function DuplicateWindow() {
  return (
    <div class="wizard" style={{ alignItems: 'center' }}>
      <div class="card card-pad" style={{ maxWidth: 520, textAlign: 'center' }}>
        <img src="./icons/logo-360.webp" width={160} alt="" />
        <h2>MR Market پێشتر کراوەتەوە</h2>
        <p class="muted">سیستەمەکە لە پەنجەرەیەکی تردا کراوەیە. بۆ پاراستنی داتاکان، تەنها یەک پەنجەرە کار دەکات. ئەم پەنجەرەیە دابخە.</p>
      </div>
    </div>
  );
}

let sessionServicesStarted = false;
async function startSessionServices(): Promise<void> {
  if (sessionServicesStarted) return;
  sessionServicesStarted = true;
  await loadCatalog();
  await restoreCart();
  await refreshShift();
  startIdleWatch();
  startBackupScheduler();
  void runBackup('startup');
  startSync();
  // Recompute stock and debts from their ledgers in the background.
  setTimeout(() => void verifyIntegrity().then(() => loadCatalog()), 4000);
}

function Hosts() {
  return (
    <>
      <ConfirmHost />
      <ApprovalHost />
      <ToastHost />
    </>
  );
}

export function App() {
  if (initialized.value === null) return null;
  if (!initialized.value) {
    return (
      <>
        <SetupWizard />
        <Hosts />
      </>
    );
  }
  if (!currentUser.value) {
    return (
      <>
        <LoginScreen />
        <Hosts />
      </>
    );
  }
  return (
    <>
      <Shell />
      <Hosts />
    </>
  );
}

const NAV: { path: string; label: string; icon: typeof ShoppingCart; show?: () => boolean }[] = [
  { path: '/sale', label: 'فرۆشتن', icon: ShoppingCart },
  { path: '/history', label: 'فرۆشەکان', icon: Receipt },
  { path: '/products', label: 'کاڵاکان', icon: Package },
  { path: '/customers', label: 'کڕیاران', icon: Users },
  { path: '/shift', label: 'شەفت', icon: Wallet },
  { path: '/dashboard', label: 'داشبۆرد', icon: LayoutDashboard, show: () => has('viewReports') },
  { path: '/reports', label: 'ڕاپۆرت', icon: ChartColumn, show: () => has('viewReports') },
  { path: '/settings', label: 'ڕێکخستن', icon: SettingsIcon, show: () => isManager.value },
  { path: '/guide', label: 'ڕێنمایی', icon: CircleHelp },
];

const TITLES: Record<string, string> = {
  '/sale': 'فرۆشتن',
  '/history': 'فرۆشەکان و گەڕاندنەوە',
  '/products': 'کاڵاکان',
  '/customers': 'کڕیاران و قەرز',
  '/shift': 'شەفت',
  '/dashboard': 'داشبۆرد',
  '/reports': 'ڕاپۆرتەکان',
  '/settings': 'ڕێکخستن',
  '/guide': 'ڕێنمایی',
};

function Shell() {
  useEffect(() => {
    void startSessionServices();
  }, []);

  const path = route.value;
  const rawSection = '/' + ((path.split('?')[0].split('/')[1] || 'sale'));
  const user = currentUser.value!;
  const back = returnUser.value;
  const shift = openShift.value;
  const b = backupStatus.value;
  const sync = syncState.value;

  // Keep people out of screens they may not use (e.g. a cashier logging in
  // after the manager left the settings open): they land on the sale screen.
  const nav = NAV.find((n) => n.path === rawSection);
  const allowed = !nav?.show || nav.show();
  const section = allowed ? rawSection : '/sale';
  useEffect(() => {
    if (!allowed) navigate('/sale');
  }, [allowed]);

  let screen;
  if (!allowed) screen = <SaleScreen />;
  else if (startsWith('/sale')) screen = <SaleScreen />;
  else if (startsWith('/history')) screen = <HistoryScreen />;
  else if (startsWith('/products')) screen = <ProductsScreen />;
  else if (startsWith('/customers')) screen = <CustomersScreen />;
  else if (startsWith('/shift')) screen = <ShiftScreen />;
  else if (startsWith('/dashboard')) screen = <DashboardScreen />;
  else if (startsWith('/reports')) screen = <ReportsScreen />;
  else if (startsWith('/settings')) screen = <SettingsScreen />;
  else if (startsWith('/guide')) screen = <GuideScreen />;
  else screen = <SaleScreen />;

  const backupClass = b.state === 'ok' ? 'ok' : b.state === 'error' ? 'bad' : b.state === 'busy' ? '' : 'warn';
  const backupText =
    b.state === 'busy' ? 'باک-ئەپ…' : b.state === 'none' ? 'باک-ئەپ نییە' : b.lastAt ? `باک-ئەپ ${formatTime12(b.lastAt)}` : 'باک-ئەپ';

  return (
    <div class="shell">
      <nav class="rail" aria-label="بەشەکان">
        <BrandMark class="rail-mark" />
        {NAV.filter((n) => !n.show || n.show()).map((n) => (
          <button key={n.path} class={`rail-item ${section === n.path ? 'active' : ''}`} onClick={() => navigate(n.path)}>
            <n.icon size={24} />
            <span>{n.label}</span>
          </button>
        ))}
        <div class="rail-spacer" />
        <button class="rail-item" onClick={() => lock()} title="قفڵکردن">
          <Lock size={22} />
          <span>قفڵکردن</span>
        </button>
      </nav>

      <header class="topbar">
        <div>
          <div class="topbar-title">{TITLES[section] ?? settings.value.market.name}</div>
          <div class="topbar-sub">
            ڕۆژی کار: <bdi class="num">{formatDate(businessDate.value)}</bdi>
          </div>
        </div>
        <div class="grow" />
        <button class={`chip ${shift ? 'ok' : 'warn'}`} onClick={() => navigate('/shift')}>
          <span class="dot" />
          {shift ? `شەفتی ${shift.number} کراوەیە` : 'شەفت داخراوە'}
        </button>
        <button class={`chip ${backupClass}`} onClick={() => isManager.value && navigate('/settings/backup')} title={b.message}>
          <HardDrive size={16} />
          {backupText}
        </button>
        {settings.value.sync.enabled && (
          <span class={`chip ${sync.state === 'ok' ? 'ok' : sync.state === 'error' ? 'bad' : ''}`} title={sync.message}>
            {sync.state === 'ok' ? <CloudCheck size={16} /> : <CloudOff size={16} />}
            {sync.pending > 0 ? `${sync.pending} چاوەڕوان` : 'مۆبایل'}
          </span>
        )}
        {back && (
          <button class="btn sm soft" onClick={stepBack}>
            <Undo2 size={16} /> گەڕانەوە بۆ {back.name}
          </button>
        )}
        <span class="user-chip">
          {user.name}
          <Avatar name={user.name} color={user.color} />
        </span>
      </header>

      <main class="main">
        {clockWarning.value && <div class="banner bad">{clockWarning.value}</div>}
        {b.state === 'error' && isManager.value && (
          <div class="banner bad">
            <HardDrive size={18} /> باک-ئەپ سەرکەوتوو نەبوو: {b.message}
            <button class="btn sm danger" style={{ marginInlineStart: 'auto' }} onClick={() => navigate('/settings/backup')}>
              چارەسەرکردن
            </button>
          </div>
        )}
        <ShiftBanner />
        {updateReady.value && isManager.value && (
          <div class="banner info">
            وەشانێکی نوێی سیستەمەکە ئامادەیە. کاتێک لاپتۆپەکە بۆ ماوەیەک بەکارنەهێنرا و سەبەتە بەتاڵ بوو، خۆی نوێ دەبێتەوە.
            <button class="btn sm blue" style={{ marginInlineStart: 'auto' }} onClick={() => void applyUpdate()}>
              ئێستا نوێی بکەرەوە
            </button>
          </div>
        )}
        {screen}
      </main>
    </div>
  );
}

/** Reminds to close the shift near closing time, or when it was left open from an earlier day. */
function ShiftBanner() {
  const shift = openShift.value;
  if (!shift || startsWith('/shift')) return null;
  if (shift.businessDate < businessDate.value) {
    return (
      <div class="banner bad">
        <Wallet size={18} /> شەفتی <bdi class="num">{shift.number}</bdi> هی ڕۆژی <bdi class="num">{formatDate(shift.businessDate)}</bdi>ە و هێشتا دانەخراوە.
        <button class="btn sm danger" style={{ marginInlineStart: 'auto' }} onClick={() => navigate('/shift')}>
          داخستنی شەفت
        </button>
      </div>
    );
  }
  const closeAt = closingTimeOf(shift.businessDate, settings.value.schedule);
  const before = settings.value.reminders.closeMinutesBefore * 60_000;
  if (before <= 0 || now.value < closeAt - before) return null;
  return (
    <div class="banner warn">
      <Wallet size={18} />
      {now.value < closeAt ? (
        <>
          کاتی داخستن نزیکە (<bdi class="num">{formatTime12(closeAt)}</bdi>). لە کۆتاییدا شەفت دابخە و پارەکە بژمێرە.
        </>
      ) : (
        <>کاتی داخستنی مارکێت تێپەڕیوە. شەفت دابخە و پارەکە بژمێرە.</>
      )}
      <button class="btn sm soft" style={{ marginInlineStart: 'auto' }} onClick={() => navigate('/shift')}>
        داخستنی شەفت
      </button>
    </div>
  );
}
