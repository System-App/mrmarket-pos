import { useEffect, useState } from 'preact/hooks';
import { Camera, Cpu, Download, FileClock, MonitorDown, ScanBarcode, ShieldCheck } from 'lucide-preact';
import { formatDateTime } from '../../../core/dates';
import { formatNumber } from '../../../core/money';
import { checkBarcode } from '../../../core/barcode';
import { buildXlsx } from '../../../core/xlsx';
import { db } from '../../../db/db';
import { verifyIntegrity } from '../../../db/integrity';
import { scanner } from '../../../services/scanner';
import { sounds } from '../../../services/sound';
import { errorMessage, installPrompt, toast } from '../../state';
import { loadCatalog } from '../../catalog';
import { useLive } from '../../useLive';
import { downloadBytes } from '../../download';
import { AUDIT_LABELS, auditLabel } from '../../auditLabels';
import { CameraScanDialog } from '../../components/CameraScan';
import { DayNav } from '../../components/pickers';
import { businessDate } from '../../state';
import { Num, Spinner } from '../../components/ui';
import { Section } from './common';

function chromeVersion(): string {
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string; version: string }[] } }).userAgentData?.brands;
  const b = brands?.find((x) => /Chrome|Edge/.test(x.brand));
  if (b) return `${b.brand} ${b.version}`;
  return /Chrome\/(\d+)/.exec(navigator.userAgent)?.[0]?.replace('/', ' ') ?? navigator.userAgent;
}

function bytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

export function SystemSettings() {
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const [checking, setChecking] = useState(false);
  const counts = useLive(async () => ({ sales: await db.sales.count(), products: await db.products.count(), customers: await db.customers.count(), audit: await db.audit.count() }), []);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || window.matchMedia?.('(display-mode: window-controls-overlay)').matches;

  useEffect(() => {
    void (async () => {
      const est = await navigator.storage?.estimate?.();
      const persisted = (await navigator.storage?.persisted?.()) ?? false;
      setStorage({ usage: est?.usage ?? 0, quota: est?.quota ?? 0, persisted });
    })();
  }, []);

  async function check() {
    setChecking(true);
    try {
      const r = await verifyIntegrity();
      await loadCatalog();
      const fixed = r.productsFixed + r.customersFixed;
      toast(fixed ? `${fixed} هەڵە دۆزرایەوە و چاک کرا` : 'هەموو داتاکان ڕێکن', fixed ? 'warning' : 'success', 5000);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <Section title="زانیاریی سیستەم" icon={<Cpu size={22} color="var(--orange)" />}>
        <div class="kv">
          <span>وەشان</span>
          <Num>
            {__APP_VERSION__} · {formatDateTime(Date.parse(__BUILD_TIME__))}
          </Num>
          <span>براوزەر</span>
          <Num>{chromeVersion()}</Num>
          <span>شاشە</span>
          <span>
            <Num>
              {screen.width}×{screen.height}
            </Num>{' '}
            · پەنجەرە{' '}
            <Num>
              {innerWidth}×{innerHeight}
            </Num>{' '}
            · گەورەکردنی ویندۆز <Num>{Math.round(devicePixelRatio * 100)}%</Num>
          </span>
          <span>شاشەی دەستلێدان</span>
          <span>{navigator.maxTouchPoints > 0 ? 'بەڵێ' : 'نەخێر'}</span>
          <span>وەک ئەپ کراوەتەوە</span>
          <span>{standalone ? 'بەڵێ' : 'نەخێر (لە براوزەردا)'}</span>
          <span>شوێنی داتا</span>
          <span>
            {storage ? (
              <>
                <Num>{bytes(storage.usage)}</Num> لە <Num>{bytes(storage.quota)}</Num> · {storage.persisted ? <span class="success-text">پارێزراو لە سڕینەوەی خۆکار</span> : <span class="warning-text">پارێزراو نییە</span>}
              </>
            ) : (
              '…'
            )}
          </span>
          {counts && (
            <>
              <span>داتاکان</span>
              <span>
                <Num>{formatNumber(counts.sales)}</Num> فرۆشتن · <Num>{formatNumber(counts.products)}</Num> کاڵا · <Num>{formatNumber(counts.customers)}</Num> کڕیار · <Num>{formatNumber(counts.audit)}</Num> تۆماری چاودێری
              </span>
            </>
          )}
        </div>
        <div class="row wrap">
          <button class="btn soft" disabled={checking} onClick={() => void check()}>
            {checking ? <Spinner size={18} /> : <ShieldCheck size={18} />} پشکنینی داتاکان
          </button>
          {installPrompt.value && !standalone && (
            <button
              class="btn primary"
              onClick={async () => {
                const p = installPrompt.value!;
                await p.prompt();
                if ((await p.userChoice).outcome === 'accepted') installPrompt.value = null;
              }}
            >
              <MonitorDown size={18} /> دامەزراندن وەک ئەپ
            </button>
          )}
          <a class="btn soft" href="./setup/" target="_blank" rel="noopener">
            <Download size={18} /> ڕێکخستنی ویندۆز (کردنەوەی خۆکار)
          </a>
        </div>
      </Section>
      <ScannerTest />
    </>
  );
}

function ScannerTest() {
  const [log, setLog] = useState(() => scanner.history.slice(0, 10));
  const [camera, setCamera] = useState(false);
  useEffect(
    () =>
      scanner.push((code) => {
        sounds.beep();
        setLog(scanner.history.slice(0, 10));
        void code;
        return true;
      }),
    [],
  );
  return (
    <Section
      title="تاقیکردنەوەی سکانەر"
      hint="لێرەدا هەر بارکۆدێک سکان بکەیت پیشان دەدرێت. ئەگەر سکانەرەکە کار ناکات، با پیتی Enter لە کۆتایی بنێرێت (زۆربەی سکانەرەکان وان)."
      icon={<ScanBarcode size={22} color="var(--blue)" />}
    >
      <div class="card" style={{ overflow: 'hidden' }}>
        {log.length === 0 ? (
          <div class="list-item muted">بارکۆدێک سکان بکە…</div>
        ) : (
          <table class="table">
            <thead>
              <tr>
                <th>بارکۆد</th>
                <th>جۆر</th>
                <th>خێرایی</th>
                <th>کۆتایی</th>
                <th>کات</th>
              </tr>
            </thead>
            <tbody>
              {log.map((s, i) => {
                const c = checkBarcode(s.code);
                return (
                  <tr key={i}>
                    <td class="scan-log">{s.code}</td>
                    <td>{c.ok ? <span class="badge green">{c.kind}</span> : <span class="badge red">{c.reason === 'checksum' ? 'ژمارەی پشکنین هەڵەیە' : 'نەناسراو'}</span>}</td>
                    <td>
                      <Num>{s.avgGap ? `${s.avgGap} ms` : '—'}</Num>
                    </td>
                    <td>{s.suffix === 'enter' ? 'Enter' : s.suffix === 'tab' ? 'Tab' : s.suffix === 'none' ? 'بێ پیت' : s.suffix}</td>
                    <td>
                      <Num>{formatDateTime(s.at)}</Num>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div>
        <button class="btn soft" onClick={() => setCamera(true)}>
          <Camera size={18} /> سکان بە کامێرا
        </button>
      </div>
      {camera && <CameraScanDialog onClose={() => setCamera(false)} />}
    </Section>
  );
}

export function AuditLog() {
  const [date, setDate] = useState(businessDate.value);
  const [action, setAction] = useState('');
  const entries = useLive(async () => {
    const start = new Date(date + 'T00:00:00').getTime();
    return db.audit.where('at').between(start, start + 86_400_000 + 6 * 3_600_000).reverse().toArray();
  }, [date]);
  const list = (entries ?? []).filter((e) => !action || e.action === action);
  function exportXlsx() {
    downloadBytes(
      buildXlsx([
        {
          name: 'چاودێری',
          columns: [{ header: 'کات', width: 20 }, { header: 'کەس', width: 16 }, { header: 'کار', width: 24 }, { header: 'وردەکاری', width: 60 }],
          rows: list.map((e) => [formatDateTime(e.at), e.userName, auditLabel(e.action), e.summary]),
        },
      ]),
      `MRMarket-audit-${date}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }
  return (
    <Section title="تۆماری چاودێری" hint="هەموو کارە گرنگەکان بە ناوی کەس و کاتەوە تۆمار دەکرێن و ناسڕدرێنەوە." icon={<FileClock size={22} color="var(--orange)" />}>
      <div class="row wrap">
        <DayNav value={date} onChange={setDate} max={businessDate.value} />
        <select class="select" style={{ width: 240 }} value={action} onChange={(e) => setAction((e.target as HTMLSelectElement).value)}>
          <option value="">هەموو کارەکان</option>
          {Object.entries(AUDIT_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <div class="grow" />
        <button class="btn soft sm" onClick={exportXlsx} disabled={list.length === 0}>
          <Download size={16} /> Excel
        </button>
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        {list.length === 0 ? (
          <div class="list-item muted">هیچ تۆمارێک نییە</div>
        ) : (
          <table class="table">
            <tbody>
              {list.slice(0, 500).map((e) => (
                <tr key={e.seq}>
                  <td style={{ width: 160 }}>
                    <Num>{formatDateTime(e.at)}</Num>
                  </td>
                  <td style={{ width: 130 }}>{e.userName}</td>
                  <td style={{ width: 190 }}>
                    <span class="badge">{auditLabel(e.action)}</span>
                  </td>
                  <td class="muted">{e.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Section>
  );
}
