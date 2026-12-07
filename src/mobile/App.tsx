import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  Banknote,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardPaste,
  Clock,
  HandCoins,
  House,
  LogOut,
  Menu,
  Package,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingBasket,
  TrendingUp,
  Users,
  WifiOff,
} from 'lucide-preact';
import type { User } from 'firebase/auth';
import { addDays, formatDate, formatDateTime, formatMinutes12, formatTime12, WEEKDAY_NAMES, weekdayOf } from '../core/dates';
import { formatNumber, formatQty } from '../core/money';
import { matchesQuery, normalizeForSearch } from '../core/text';
import type { CloudDay, CloudSnapshot, CloudTrend } from '../services/cloudSummary';
import { BarList, ColumnChart, SplitBar } from '../app/components/charts';
import { Money, Num } from '../app/components/ui';
import { BrandMark, Wordmark } from '../app/components/Brand';
import { isDemo, demoData } from './demo';
import { makeConnectionCode } from '../core/phoneCode';
import { connect, loadConfig, login, logout, parsePhoneCode, readDay, readSnapshot, readState, readTrend, saveConfig, watchUser, type PhoneConfig, type StoreState } from './cloud';

// ---------------------------------------------------------------- shell

export function App() {
  if (isDemo) return <Demo />;
  return <Live />;
}

function Demo() {
  const config: PhoneConfig = { apiKey: '', authDomain: '', projectId: 'demo', appId: '', storeId: 'main' };
  return <Main config={config} user={{ email: 'demo@mrmarket' } as User} />;
}

function Live() {
  const [config, setConfig] = useState<PhoneConfig | null>(() => loadConfig());
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    if (!config) return;
    setUser(undefined);
    return watchUser(config, setUser);
  }, [config?.projectId, config?.apiKey]);

  if (!config) return <Connect onDone={(c) => (saveConfig(c), setConfig(c))} />;
  if (user === undefined) return <Splash />;
  if (!user)
    return (
      <Login
        config={config}
        onReset={() => {
          saveConfig(null);
          setConfig(null);
        }}
      />
    );
  return <Main config={config} user={user} />;
}

function Splash() {
  return (
    <div class="m-center">
      <img src="../icons/logo-360.webp" width={150} alt="MR Market" />
    </div>
  );
}

function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
}
function isStandalone(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
}

// ---------------------------------------------------------------- install + connect

function InstallGuide() {
  if (isStandalone()) return null;
  if (isIos()) {
    return (
      <div class="m-card m-install">
        <b>دامەزراندن لەسەر ئایفۆن</b>
        <ol>
          <li>
            لە خوارەوەی Safari دوگمەی <ShareIcon /> (Share) دابگرە.
          </li>
          <li>
            <b>«Add to Home Screen»</b> هەڵبژێرە (زیادکردن بۆ شاشەی سەرەکی).
          </li>
          <li>
            <b>Add</b> دابگرە، پاشان ئەپەکە لە شاشەی سەرەکییەوە بکەرەوە.
          </li>
        </ol>
      </div>
    );
  }
  return (
    <div class="m-card m-install">
      <b>دامەزراندن</b>
      <div class="m-hint">لە Chrome: لیستی ⋮ ← «Install app» یان «Add to Home screen».</div>
    </div>
  );
}

function ShareIcon() {
  return (
    <svg class="m-share" viewBox="0 0 24 24" width="20" height="20" aria-label="Share" role="img">
      <path d="M12 3v12M8 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    </svg>
  );
}

function Connect({ onDone }: { onDone: (c: PhoneConfig) => void }) {
  const [text, setText] = useState('');
  const [scan, setScan] = useState(false);
  const [error, setError] = useState('');
  function use(value: string) {
    const c = parsePhoneCode(value);
    if (!c) {
      setError('ئەم کۆدە دروست نییە. لە لاپتۆپ: ڕێکخستن ← ڕاپۆرت لە مۆبایل ← کۆدی پەیوەستبوون.');
      return;
    }
    onDone(c);
  }
  return (
    <div class="m-page m-narrow">
      <div class="m-brand">
        <img src="../icons/logo-360.webp" width={130} alt="" />
        <h1>ڕاپۆرتی بەڕێوەبەر</h1>
        <p class="m-hint">فرۆشتن، قەرز و کۆگای مارکێت لە هەر شوێنێک.</p>
      </div>
      <InstallGuide />
      <div class="m-card">
        <b>پەیوەستکردن بە مارکێتەوە</b>
        <p class="m-hint">لە لاپتۆپی مارکێت: ڕێکخستن ← ڕاپۆرت لە مۆبایل ← «کۆدی پەیوەستبوون». سکانی بکە یان کۆدەکە دابنێ.</p>
        <button class="m-btn primary block" onClick={() => setScan(true)}>
          <Camera size={20} /> سکانی QR
        </button>
        <div class="m-or">یان</div>
        <textarea class="m-input" rows={3} dir="ltr" placeholder="MRMC1:..." value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
        <div class="m-row">
          <button
            class="m-btn soft"
            onClick={async () => {
              try {
                const t = await navigator.clipboard.readText();
                setText(t);
                use(t);
              } catch {
                setError('کۆدەکە دەستی دابنێ');
              }
            }}
          >
            <ClipboardPaste size={18} /> دانان
          </button>
          <button class="m-btn primary grow" disabled={!text.trim()} onClick={() => use(text)}>
            پەیوەستبوون
          </button>
        </div>
        {error && <div class="m-error">{error}</div>}
      </div>
      {scan && (
        <QrScanner
          onCode={(v) => {
            setScan(false);
            use(v);
          }}
          onClose={() => setScan(false)}
        />
      )}
    </div>
  );
}

function QrScanner({ onCode, onClose }: { onCode: (v: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stop: (() => void) | null = null;
    let done = false;
    (async () => {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        const reader = new BrowserQRCodeReader();
        const controls = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current!, (r) => {
          if (r && !done) {
            done = true;
            controls.stop();
            onCode(r.getText());
          }
        });
        stop = () => controls.stop();
        if (done) controls.stop();
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setError(name === 'NotAllowedError' ? 'ڕێگە بە کامێرا نەدرا. لە Settings ← Safari ← Camera ڕێگە بدە.' : 'کامێرا نەکرایەوە');
      }
    })();
    return () => {
      done = true;
      stop?.();
    };
  }, []);
  return (
    <div class="m-sheet">
      <div class="m-sheet-body">
        <div class="m-camera">
          <video ref={video} muted playsInline autoPlay />
          <div class="m-camera-frame" />
        </div>
        {error && <div class="m-error">{error}</div>}
        <button class="m-btn soft block" onClick={onClose}>
          داخستن
        </button>
      </div>
    </div>
  );
}

function Login({ config, onReset }: { config: PhoneConfig; onReset: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: Event) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(config, email, password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div class="m-page m-narrow">
      <div class="m-brand">
        <img src="../icons/logo-360.webp" width={130} alt="" />
        <h1>چوونەژوورەوە</h1>
      </div>
      <InstallGuide />
      <form class="m-card" onSubmit={submit}>
        <label class="m-label">ئیمەیڵ</label>
        <input class="m-input" dir="ltr" type="email" autoComplete="username" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
        <label class="m-label">وشەی نهێنی</label>
        <input class="m-input" dir="ltr" type="password" autoComplete="current-password" value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} />
        {error && <div class="m-error">{error}</div>}
        <button class="m-btn primary block" type="submit" disabled={busy || !email || !password}>
          {busy ? '…' : 'چوونەژوورەوە'}
        </button>
      </form>
      <button class="m-btn ghost block" onClick={onReset}>
        گۆڕینی مارکێت
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- main

type Tab = 'today' | 'days' | 'debts' | 'stock' | 'more';

interface Data {
  state: StoreState | null;
  snap: CloudSnapshot | null;
  trend: CloudTrend | null;
  today: CloudDay | null;
  yesterday: CloudDay | null;
  offline: boolean;
  error: string;
  at: number;
}

function Main({ config, user }: { config: PhoneConfig; user: User }) {
  const [tab, setTab] = useState<Tab>('today');
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(Date.now());
  const busy = useRef(false);

  async function refresh() {
    if (isDemo) {
      setData({ ...demoData(), offline: false, error: '', at: Date.now() });
      return;
    }
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const [st, snap, trend] = await Promise.all([readState(config), readSnapshot(config), readTrend(config)]);
      const date = snap.data?.businessDate || st.data?.businessDate || '';
      const [today, yesterday] = date ? await Promise.all([readDay(config, date), readDay(config, addDays(date, -1))]) : [{ data: null, offline: false }, { data: null, offline: false }];
      setData({ state: st.data, snap: snap.data, trend: trend.data, today: today.data, yesterday: yesterday.data, offline: st.offline || snap.offline, error: '', at: Date.now() });
    } catch (e) {
      setData((d) => ({ ...(d ?? { state: null, snap: null, trend: null, today: null, yesterday: null, offline: true, at: 0 }), error: (e as Error).message }));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isDemo) connect(config);
    void refresh();
    const onVisible = () => document.visibilityState === 'visible' && void refresh();
    document.addEventListener('visibilitychange', onVisible);
    const t = setInterval(() => document.visibilityState === 'visible' && void refresh(), 5 * 60_000);
    const c = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(t);
      clearInterval(c);
    };
  }, []);

  const market = data?.snap?.market || data?.state?.market || 'MR Market';
  return (
    <div class="m-app">
      <header class="m-top">
        <BrandMark size={36} class="m-mark" />
        <div class="grow">
          <div class="m-title">{/^\s*mr\s*market\s*$/i.test(market) ? <Wordmark /> : market}</div>
          <Freshness state={data?.state ?? null} offline={!!data?.offline} now={now} />
        </div>
        <button class="m-icon" aria-label="نوێکردنەوە" onClick={() => void refresh()}>
          <RefreshCw size={22} class={loading ? 'spin' : ''} />
        </button>
      </header>
      <PullToRefresh onRefresh={refresh}>
        {data?.error && (
          <div class="m-card m-error">
            <CircleAlert size={18} /> {data.error}
          </div>
        )}
        {!data ? (
          <div class="m-center" style={{ minHeight: 300 }}>
            <RefreshCw class="spin" size={28} />
          </div>
        ) : !data.snap && !data.today ? (
          <div class="m-card">
            <b>هێشتا هیچ زانیارییەک نەگەیشتووە</b>
            <p class="m-hint">لاپتۆپی مارکێت دەبێت ئینتەرنێتی هەبێت و «ناردن بۆ مۆبایل» چالاک بێت.</p>
          </div>
        ) : (
          <>
            {tab === 'today' && <DayView day={data.today} compare={data.yesterday} snap={data.snap} isToday />}
            {tab === 'days' && <DaysView config={config} trend={data.trend} today={data.snap?.businessDate ?? data.state?.businessDate ?? ''} />}
            {tab === 'debts' && <DebtsView snap={data.snap} />}
            {tab === 'stock' && <StockView snap={data.snap} />}
            {tab === 'more' && <MoreView user={user} config={config} state={data.state} snap={data.snap} />}
          </>
        )}
      </PullToRefresh>
      <nav class="m-tabs">
        {(
          [
            ['today', 'ئەمڕۆ', House],
            ['days', 'ڕۆژەکان', CalendarDays],
            ['debts', 'قەرز', HandCoins],
            ['stock', 'کۆگا', Package],
            ['more', 'زیاتر', Menu],
          ] as [Tab, string, typeof House][]
        ).map(([id, label, Icon]) => (
          <button key={id} class={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            <Icon size={23} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

function ago(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 1) return 'ئێستا';
  if (m < 60) return `${m} خولەک لەمەوبەر`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} کاتژمێر لەمەوبەر`;
  return `${Math.round(h / 24)} ڕۆژ لەمەوبەر`;
}

function Freshness({ state, offline, now }: { state: StoreState | null; offline: boolean; now: number }) {
  const at = state?.lastPushAt ?? null;
  const old = at !== null && now - at > 24 * 3_600_000;
  return (
    <div class={`m-fresh ${old ? 'old' : ''}`}>
      {offline && <WifiOff size={13} />}
      {at ? <>نوێکراوەتەوە {ago(now - at)}</> : 'چاوەڕێی لاپتۆپ'}
      {offline && '، بێ ئینتەرنێت'}
    </div>
  );
}

/** Pull down at the top of the page to refresh (iPhone apps have no browser pull-to-refresh). */
function PullToRefresh({ onRefresh, children }: { onRefresh: () => Promise<void>; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState(0);
  const start = useRef<number | null>(null);
  const LIMIT = 70;
  return (
    <main
      class="m-scroll"
      ref={ref}
      onTouchStart={(e) => {
        start.current = ref.current && ref.current.scrollTop <= 0 ? e.touches[0].clientY : null;
      }}
      onTouchMove={(e) => {
        if (start.current === null) return;
        const d = e.touches[0].clientY - start.current;
        setPull(d > 0 ? Math.min(LIMIT * 1.4, d * 0.5) : 0);
      }}
      onTouchEnd={() => {
        if (pull >= LIMIT) void onRefresh();
        start.current = null;
        setPull(0);
      }}
    >
      <div class="m-pull" style={{ height: pull, opacity: Math.min(1, pull / LIMIT) }}>
        <RefreshCw size={22} style={{ transform: `rotate(${pull * 4}deg)` }} />
      </div>
      <div class="m-content">{children}</div>
    </main>
  );
}

// ---------------------------------------------------------------- views

function Tile({ label, value, hint, tone }: { label: string; value: ComponentChildren; hint?: ComponentChildren; tone?: 'bad' | 'good' }) {
  return (
    <div class="m-tile">
      <span>{label}</span>
      <b class={tone === 'bad' ? 'bad' : tone === 'good' ? 'good' : ''}>{value}</b>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function Card({ title, icon, children, extra }: { title: ComponentChildren; icon?: ComponentChildren; children: ComponentChildren; extra?: ComponentChildren }) {
  return (
    <section class="m-card">
      <div class="m-card-head">
        {icon}
        <b class="grow">{title}</b>
        {extra}
      </div>
      {children}
    </section>
  );
}

function hoursOf(day: CloudDay): number[] {
  const open = Number(day.hours.open.slice(0, 2));
  const close = Number(day.hours.close.slice(0, 2)) + (day.hours.close.slice(3) === '00' ? 0 : 1);
  const span = ((close - open + 24) % 24 || 24) + 0;
  const list = Array.from({ length: span }, (_, i) => (open + i) % 24);
  // Hours with sales outside the opening hours are shown too.
  for (let h = 0; h < 24; h++) if (day.hourly[h] > 0 && !list.includes(h)) list.push(h);
  const order = (h: number) => (h - open + 24) % 24;
  return list.sort((a, b) => order(a) - order(b));
}

function DayView({ day, compare, snap, isToday }: { day: CloudDay | null; compare: CloudDay | null; snap: CloudSnapshot | null; isToday?: boolean }) {
  if (!day) return <div class="m-card m-hint">هیچ فرۆشتنێک بۆ ئەم ڕۆژە نییە.</div>;
  const delta = compare && compare.net > 0 ? (day.net - compare.net) / compare.net : null;
  const hours = hoursOf(day);
  const controls = day.controls ?? {};
  const alerts: [string, number][] = [
    ['کاڵای لابراو لە سەبەتە', controls.line_removed ?? 0],
    ['هەڵوەشاندنەوەی سەبەتە', controls.cart_cleared ?? 0],
    ['داشکاندن', controls.discount ?? 0],
    ['گۆڕینی نرخ', controls.price_override ?? 0],
    ['گەڕاندنەوە', controls.returns ?? 0],
    ['ڕەزامەندی بەڕێوەبەر', controls.approval ?? 0],
  ];
  return (
    <>
      <div class="m-front">
        <section class="m-hero">
          <div class="m-hero-top">
            <span class="m-hero-label">{isToday ? 'فرۆشتنی ئەمڕۆ' : 'فرۆشتن'}</span>
            <span class="m-hero-date">
              {WEEKDAY_NAMES[weekdayOf(day.date)]} <Num>{formatDate(day.date)}</Num>
            </span>
          </div>
          <div class="m-hero-value">
            <Num>{formatNumber(day.net)}</Num> <small>د.ع</small>
          </div>
          {delta !== null && (
            <div class={`m-delta ${delta >= 0 ? 'up' : 'down'}`}>
              <TrendingUp size={16} style={delta < 0 ? { transform: 'scaleY(-1)' } : undefined} /> <Num>{Math.abs(Math.round(delta * 100))}%</Num>{' '}
              <span>بە بەراورد بە {isToday ? 'هەموو دوێنێ' : 'ڕۆژی پێشوو'}</span>
            </div>
          )}
        </section>
        <div class="awning-wrap" aria-hidden="true">
          <div class="awning" />
        </div>
      </div>
      <div class="m-grid">
        <Tile label="وەسڵ" value={<Num>{formatNumber(day.count)}</Num>} />
        <Tile label="تێکڕای وەسڵ" value={<Money value={day.avgBasket} />} />
        <Tile label="قازانج" value={<Money value={day.profit} />} hint={day.costCoverage < 0.95 && day.net > 0 ? `${Math.round(day.costCoverage * 100)}%ی فرۆشتن نرخی کڕینی هەیە` : undefined} tone={day.profit > 0 ? 'good' : undefined} />
        <Tile label="گەڕاندنەوە" value={<Money value={day.returns} />} tone={day.returns > 0 ? 'bad' : undefined} />
      </div>
      <Card title="پارەدان" icon={<Banknote size={18} />}>
        <SplitBar
          parts={[
            { name: 'کاش', value: day.cash, tone: 'primary' },
            { name: 'قەرز', value: day.credit, tone: 'accent' },
          ]}
        />
        <div class="m-line">
          <span>پارەی قەرز وەرگیراو</span>
          <b>
            <Money value={day.debtIn} />
          </b>
        </div>
        {day.discount > 0 && (
          <div class="m-line">
            <span>داشکاندن</span>
            <b>
              <Money value={day.discount} />
            </b>
          </div>
        )}
      </Card>
      {isToday && snap?.openShift && (
        <Card title={<>شەفتی <Num>{snap.openShift.number}</Num> کراوەیە</>} icon={<Clock size={18} />}>
          <div class="m-line">
            <span>
              {snap.openShift.openedBy}، <Num>{formatTime12(snap.openShift.openedAt)}</Num>
            </span>
          </div>
          <div class="m-line">
            <span>فرۆشتنی شەفت</span>
            <b>
              <Money value={snap.openShift.sales} />
            </b>
          </div>
          <div class="m-line">
            <span>دەبێت لە چەکمەجەدا بێت</span>
            <b>
              <Money value={snap.openShift.expectedCash} />
            </b>
          </div>
        </Card>
      )}
      <Card title="بەپێی کاتژمێر" icon={<Clock size={18} />}>
        <ColumnChart
          ariaLabel="فرۆشتن بەپێی کاتژمێر"
          height={190}
          labels={hours.map((h) => formatMinutes12(h * 60).replace(':00', ''))}
          series={[{ name: 'فرۆشتن', tone: 'primary', values: hours.map((h) => day.hourly[h] ?? 0) }]}
        />
      </Card>
      <Card title="پڕفرۆشترین کاڵاکان" icon={<ShoppingBasket size={18} />}>
        <BarList
          empty="هیچ فرۆشتنێک نییە"
          rows={day.top.slice(0, 10).map((p, i) => ({ key: String(i), label: p.name, hint: `${formatQty(p.qty * 1000)} ${p.unit === 'kg' ? 'کیلۆ' : 'دانە'}`, value: p.revenue }))}
        />
      </Card>
      {day.cashiers.length > 0 && (
        <Card title="کاشێرەکان" icon={<Users size={18} />}>
          {day.cashiers.map((c) => (
            <div key={c.name} class="m-line">
              <span>
                {c.name} <small class="m-hint">(<Num>{formatNumber(c.count)}</Num> وەسڵ)</small>
              </span>
              <b>
                <Money value={c.net} />
              </b>
            </div>
          ))}
        </Card>
      )}
      {day.shifts.length > 0 && (
        <Card title="شەفتەکان" icon={<Clock size={18} />}>
          {day.shifts.map((s) => (
            <div key={s.number} class="m-line">
              <span>
                <Num>#{s.number}</Num> {s.openedBy}
                {s.status === 'open' ? '، کراوەیە' : ` ← ${s.closedBy ?? ''}`}
              </span>
              {s.difference !== null && s.difference !== 0 ? (
                <b class={s.difference < 0 ? 'bad' : 'warn'}>
                  {s.difference < 0 ? 'کەم' : 'زیاد'} <Money value={Math.abs(s.difference)} />
                </b>
              ) : (
                <b class="good">{s.status === 'open' ? '' : 'ڕێک'}</b>
              )}
            </div>
          ))}
        </Card>
      )}
      <Card title="چاودێری" icon={<ShieldAlert size={18} />}>
        <div class="m-grid small">
          {alerts.map(([label, n]) => (
            <div key={label} class={`m-mini ${n > 0 ? 'hot' : ''}`}>
              <b>
                <Num>{formatNumber(n)}</Num>
              </b>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

function DaysView({ config, trend, today }: { config: PhoneConfig; trend: CloudTrend | null; today: string }) {
  const [range, setRange] = useState<30 | 90>(30);
  const [date, setDate] = useState<string | null>(null);
  const [day, setDay] = useState<{ d: CloudDay | null; prev: CloudDay | null } | null>(null);
  const days = useMemo(() => {
    if (!trend || !today) return [];
    const map = new Map(trend.days.map((d) => [d.d, d]));
    const out = [];
    for (let i = range - 1; i >= 0; i--) {
      const d = addDays(today, -i);
      out.push({ d, net: map.get(d)?.net ?? 0, count: map.get(d)?.count ?? 0, profit: map.get(d)?.profit ?? 0 });
    }
    return out;
  }, [trend, today, range]);

  useEffect(() => {
    if (!date) return;
    setDay(null);
    if (isDemo) {
      const d = demoData();
      setDay({ d: { ...d.yesterday, date }, prev: d.today });
      return;
    }
    void Promise.all([readDay(config, date), readDay(config, addDays(date, -1))]).then(([a, b]) => setDay({ d: a.data, prev: b.data }));
  }, [date]);

  if (date) {
    return (
      <>
        <div class="m-daynav">
          <button class="m-icon" onClick={() => setDate(addDays(date, -1))} aria-label="ڕۆژی پێشوو">
            <ChevronRight size={22} />
          </button>
          <b class="grow">
            {WEEKDAY_NAMES[weekdayOf(date)]} <Num>{formatDate(date)}</Num>
          </b>
          <button class="m-icon" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label="ڕۆژی داهاتوو">
            <ChevronLeft size={22} />
          </button>
          <button class="m-btn soft sm" onClick={() => setDate(null)}>
            گەڕانەوە
          </button>
        </div>
        {day ? <DayView day={day.d} compare={day.prev} snap={null} /> : <div class="m-center" style={{ minHeight: 200 }}><RefreshCw class="spin" size={26} /></div>}
      </>
    );
  }

  const total = days.reduce((a, d) => ({ net: a.net + d.net, count: a.count + d.count, profit: a.profit + d.profit }), { net: 0, count: 0, profit: 0 });
  const active = days.filter((d) => d.count > 0).length;
  return (
    <>
      <div class="m-seg">
        <button class={range === 30 ? 'on' : ''} onClick={() => setRange(30)}>
          30 ڕۆژ
        </button>
        <button class={range === 90 ? 'on' : ''} onClick={() => setRange(90)}>
          90 ڕۆژ
        </button>
      </div>
      <div class="m-grid">
        <Tile label="کۆی فرۆشتن" value={<Money value={total.net} />} />
        <Tile label="کۆی قازانج" value={<Money value={total.profit} />} tone="good" />
        <Tile label="تێکڕای ڕۆژانە" value={<Money value={active ? Math.round(total.net / active) : 0} />} />
        <Tile label="وەسڵ" value={<Num>{formatNumber(total.count)}</Num>} />
      </div>
      <Card title="فرۆشتنی ڕۆژانە" icon={<TrendingUp size={18} />}>
        <ColumnChart ariaLabel="فرۆشتنی ڕۆژانە" height={200} labels={days.map((d) => d.d.slice(8))} series={[{ name: 'فرۆشتن', tone: 'primary', values: days.map((d) => d.net) }]} />
      </Card>
      <Card title="ڕۆژەکان" icon={<CalendarDays size={18} />}>
        {[...days].reverse().map((d) => (
          <button key={d.d} class="m-line m-tap" onClick={() => setDate(d.d)}>
            <span>
              {WEEKDAY_NAMES[weekdayOf(d.d)]} <Num>{formatDate(d.d)}</Num>
            </span>
            <b>
              <Money value={d.net} />
            </b>
            <ChevronLeft size={16} class="m-faint" />
          </button>
        ))}
      </Card>
    </>
  );
}

const AGE_LABEL: Record<string, string> = { fresh: 'تازە', warning: '30-60 ڕۆژ', old: '+60 ڕۆژ' };

function DebtsView({ snap }: { snap: CloudSnapshot | null }) {
  const [q, setQ] = useState('');
  if (!snap) return null;
  const nq = normalizeForSearch(q);
  const list = snap.debt.list.filter((d) => !nq || matchesQuery(normalizeForSearch(d.name), nq) || d.phone.includes(q.replace(/\D/g, '') || '§'));
  return (
    <>
      <div class="m-grid">
        <Tile label="کۆی قەرز" value={<Money value={snap.debt.total} />} />
        <Tile label="قەرزدار" value={<><Num>{formatNumber(snap.debt.debtors)}</Num> کەس</>} />
        <Tile label="قەرزی کۆن (+60 ڕۆژ)" value={<Money value={snap.debt.old} />} tone={snap.debt.old > 0 ? 'bad' : undefined} />
      </div>
      <div class="m-search">
        <Search size={18} />
        <input class="m-input" placeholder="گەڕان بە ناو یان مۆبایل" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      </div>
      <section class="m-card">
        {list.length === 0 && <div class="m-hint">هیچ قەرزێک نییە</div>}
        {list.map((d, i) => {
          const usage = d.limit > 0 ? Math.min(1, d.balance / d.limit) : 0;
          return (
            <div key={i} class="m-debt">
              <div class="grow">
                <b>{d.name}</b>
                <div class="m-row" style={{ gap: 6 }}>
                  {d.bucket !== 'none' && (
                    <span class={`m-badge ${d.bucket}`} title={AGE_LABEL[d.bucket]}>
                      <Num>{d.ageDays}</Num> ڕۆژ
                    </span>
                  )}
                  {d.limit > 0 && <span class="m-hint">سنوور <Money value={d.limit} /></span>}
                </div>
                {d.limit > 0 && (
                  <div class="m-usage">
                    <div style={{ width: `${Math.round(usage * 100)}%` }} class={usage >= 1 ? 'bad' : usage >= 0.8 ? 'warn' : ''} />
                  </div>
                )}
              </div>
              <b class="m-amount">
                <Money value={d.balance} />
              </b>
              {d.phone ? (
                <a class="m-icon" href={`tel:${d.phone}`} aria-label={`پەیوەندی بە ${d.name}`}>
                  <Phone size={20} />
                </a>
              ) : (
                <span class="m-icon" aria-hidden="true" />
              )}
            </div>
          );
        })}
      </section>
    </>
  );
}

function StockView({ snap }: { snap: CloudSnapshot | null }) {
  const [seg, setSeg] = useState<'low' | 'exp' | 'shop'>('low');
  if (!snap) return null;
  const s = snap.stock;
  return (
    <>
      <div class="m-grid">
        <Tile label="نەماوە" value={<Num>{formatNumber(s.out)}</Num>} tone={s.out ? 'bad' : undefined} />
        <Tile label="کەم ماوە" value={<Num>{formatNumber(s.low)}</Num>} />
        <Tile label="نزیک لە بەسەرچوون" value={<Num>{formatNumber(s.expiring)}</Num>} tone={s.expiring ? 'bad' : undefined} />
        <Tile label="بەهای کۆگا" value={<Money value={s.value} />} />
      </div>
      <div class="m-seg">
        <button class={seg === 'low' ? 'on' : ''} onClick={() => setSeg('low')}>
          کەم و نەماو
        </button>
        <button class={seg === 'exp' ? 'on' : ''} onClick={() => setSeg('exp')}>
          بەسەرچوون
        </button>
        <button class={seg === 'shop' ? 'on' : ''} onClick={() => setSeg('shop')}>
          لیستی کڕین
        </button>
      </div>
      <section class="m-card">
        {seg === 'low' &&
          (s.lowList.length ? (
            s.lowList.map((p, i) => (
              <div key={i} class="m-line">
                <span>{p.name}</span>
                <b class={p.stock <= 0 ? 'bad' : 'warn'}>
                  <Num>{formatNumber(p.stock)}</Num> {p.unit}
                </b>
              </div>
            ))
          ) : (
            <div class="m-hint">هەموو کاڵاکان بەشی خۆیان هەیە.</div>
          ))}
        {seg === 'exp' &&
          (s.expList.length ? (
            s.expList.map((p, i) => (
              <div key={i} class="m-line">
                <span>{p.name}</span>
                <b class={p.days < 0 ? 'bad' : 'warn'}>
                  <Num>{formatDate(p.expiry)}</Num> ({p.days < 0 ? 'بەسەرچووە' : <><Num>{p.days}</Num> ڕۆژ</>})
                </b>
              </div>
            ))
          ) : (
            <div class="m-hint">هیچ کاڵایەک نزیک نییە لە بەسەرچوون.</div>
          ))}
        {seg === 'shop' &&
          (s.shopping.length ? (
            s.shopping.map((p, i) => (
              <div key={i} class="m-line">
                <span>
                  {p.name}
                  {p.stock !== null && (
                    <small class="m-hint">
                      {' '}
                      (هەیە <Num>{formatNumber(p.stock)}</Num>)
                    </small>
                  )}
                </span>
                <b>
                  <Num>{formatNumber(p.suggest)}</Num> {p.unit}
                </b>
              </div>
            ))
          ) : (
            <div class="m-hint">هیچ پێشنیارێک نییە.</div>
          ))}
      </section>
    </>
  );
}

function MoreView({ user, config, state, snap }: { user: User; config: PhoneConfig; state: StoreState | null; snap: CloudSnapshot | null }) {
  return (
    <>
      <section class="m-card">
        <div class="m-line">
          <span>هەژمار</span>
          <b dir="ltr">{user.email}</b>
        </div>
        <div class="m-line">
          <span>مارکێت</span>
          <b>{state?.market ?? '—'}</b>
        </div>
        <div class="m-line">
          <span>دوایین ناردنی لاپتۆپ</span>
          <b>{state?.lastPushAt ? <Num>{formatDateTime(state.lastPushAt)}</Num> : '—'}</b>
        </div>
        {snap?.backup && (
          <div class="m-line">
            <span>باک-ئەپی لاپتۆپ</span>
            <b class={snap.backup.state === 'ok' ? 'good' : 'bad'}>{snap.backup.lastAt ? <Num>{formatDateTime(snap.backup.lastAt)}</Num> : snap.backup.message}</b>
          </div>
        )}
        <div class="m-line">
          <span>پڕۆژە</span>
          <b dir="ltr">{config.projectId}</b>
        </div>
      </section>
      <section class="m-card">
        <b>کۆدی پەیوەستبوون</b>
        <div class="m-hint">ئەگەر لاپتۆپی مارکێت گۆڕدرا و فایلی باک-ئەپ نەما، ئەم کۆدە لە دامەزراندنی لاپتۆپی نوێدا بەکاردێت (گەڕاندنەوە لە ئینتەرنێت).</div>
        <button
          class="m-btn soft"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(makeConnectionCode(config));
              alert('کۆپی کرا');
            } catch {
              prompt('کۆدەکە کۆپی بکە:', makeConnectionCode(config));
            }
          }}
        >
          <ClipboardPaste size={18} /> کۆپیکردنی کۆد
        </button>
      </section>
      <InstallGuide />
      <button class="m-btn soft block" onClick={() => void logout()}>
        <LogOut size={18} /> دەرچوون
      </button>
      <p class="m-hint" style={{ textAlign: 'center' }}>
        MR Market، وەشانی <Num>{__APP_VERSION__}</Num>
      </p>
    </>
  );
}
