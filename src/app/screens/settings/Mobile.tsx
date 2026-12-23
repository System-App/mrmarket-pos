import { useEffect, useState } from 'preact/hooks';
import { CircleCheck, CloudUpload, Copy, ExternalLink, KeyRound, LogOut, QrCode, Smartphone, Wifi } from 'lucide-preact';
import { formatDateTime } from '../../../core/dates';
import { formatNumber } from '../../../core/money';
import type { FirebaseWebConfig } from '../../../db/types';
import { makeConnectionCode } from '../../../core/phoneCode';
import { qrSvg } from '../../../services/print';
import { syncState } from '../../../services/sync';
import { errorMessage, settings, toast, updateSettings } from '../../state';
import { Field, Num, Spinner, Switch } from '../../components/ui';
import { auditSettings, Section } from './common';

/** Reads the `firebaseConfig` block copied from the Firebase console (JS or JSON). */
export function parseFirebaseConfig(text: string): FirebaseWebConfig | null {
  const get = (k: string) => new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`).exec(text)?.[1]?.trim();
  const apiKey = get('apiKey');
  const projectId = get('projectId');
  const appId = get('appId');
  if (!apiKey || !projectId || !appId) return null;
  return { apiKey, projectId, appId, authDomain: get('authDomain') ?? `${projectId}.firebaseapp.com`, storageBucket: get('storageBucket'), messagingSenderId: get('messagingSenderId') };
}

/** The code the phone scans or pastes once: everything it needs except a password. */
export function phoneCode(c: FirebaseWebConfig, storeId: string): string {
  return makeConnectionCode({ apiKey: c.apiKey, authDomain: c.authDomain || `${c.projectId}.firebaseapp.com`, projectId: c.projectId, appId: c.appId, storeId });
}

export function rulesText(laptopUid: string, managerUid: string): string {
  const l = laptopUid || 'UID_LAPTOP';
  const m = managerUid || 'UID_MANAGER';
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // MR Market: the laptop writes, the manager's phone only reads.
    match /stores/{storeId}/{document=**} {
      allow read: if request.auth != null && request.auth.uid in ['${l}', '${m}'];
      allow write: if request.auth != null && request.auth.uid == '${l}';
    }
  }
}`;
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('کۆپی کرا', 'success');
  } catch {
    toast('کۆپی نەکرا؛ دەستی هەڵیبژێرە', 'error');
  }
}

const PHONE_URL = new URL('./m/', document.baseURI).href;

export function MobileSettings() {
  const s = settings.value.sync;
  const st = syncState.value;
  const [configText, setConfigText] = useState('');
  const [email, setEmail] = useState(s.deviceEmail);
  const [password, setPassword] = useState('');
  const [account, setAccount] = useState<{ uid: string; email: string | null } | null>(null);
  const [managerUid, setManagerUid] = useState(s.managerUid);
  const [busy, setBusy] = useState<string | null>(null);
  const [tested, setTested] = useState(false);

  useEffect(() => {
    if (!s.firebase) return;
    void import('../../../services/syncEngine').then((m) => m.laptopAccount()).then(setAccount).catch(() => setAccount(null));
  }, [s.firebase?.projectId]);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toast(errorMessage(e), 'error', 6000);
    } finally {
      setBusy(null);
    }
  }

  async function saveConfig() {
    const cfg = parseFirebaseConfig(configText);
    if (!cfg) return toast('زانیارییەکە تەواو نییە: apiKey و projectId و appId پێویستن', 'error');
    await updateSettings((x) => ({ ...x, sync: { ...x.sync, firebase: cfg, enabled: false } }));
    await auditSettings(`پڕۆژەی Firebase دانرا (${cfg.projectId})`);
    setConfigText('');
    setAccount(null);
    toast(`پڕۆژەی «${cfg.projectId}» دانرا`, 'success');
  }

  async function signIn() {
    const engine = await import('../../../services/syncEngine');
    const uid = await engine.signInLaptop(s.firebase!, email, password);
    setPassword('');
    await updateSettings((x) => ({ ...x, sync: { ...x.sync, deviceEmail: email.trim() } }));
    setAccount({ uid, email: email.trim() });
    toast('لاپتۆپ چووە ژوورەوە', 'success');
  }

  async function test() {
    const engine = await import('../../../services/syncEngine');
    await engine.testConnection();
    setTested(true);
    toast('پەیوەندی سەرکەوتوو بوو', 'success');
  }

  async function toggle(on: boolean) {
    const engine = await import('../../../services/syncEngine');
    if (on) {
      await engine.testConnection();
      await updateSettings((x) => ({ ...x, sync: { ...x.sync, enabled: true } }));
      await auditSettings('ناردن بۆ مۆبایل چالاک کرا');
      await engine.enableSync();
      toast('چالاک کرا؛ یەکەم کۆپی دەنێردرێت', 'success');
    } else {
      await updateSettings((x) => ({ ...x, sync: { ...x.sync, enabled: false } }));
      await engine.disableSync();
      await auditSettings('ناردن بۆ مۆبایل ڕاگیرا');
      toast('ڕاگیرا', 'info');
    }
  }

  const code = s.firebase ? phoneCode(s.firebase, s.storeId) : '';
  const rules = rulesText(account?.uid ?? '', managerUid);

  return (
    <>
      <Section
        title="ڕاپۆرت لە مۆبایلی بەڕێوەبەر"
        hint="لاپتۆپ کاتێک ئینتەرنێتی هەبێت، کورتەی فرۆشتن و قەرز و کۆگا دەنێرێت بۆ Firebase. مۆبایلی بەڕێوەبەر تەنها دەیخوێنێتەوە. کۆپییەکی تەواوی داتاکانیش لەوێ دەمێنێتەوە (باک-ئەپی ئینتەرنێت)."
        icon={<Smartphone size={22} color="var(--orange)" />}
      >
        <div class={`banner ${s.enabled ? (st.state === 'error' ? 'bad' : st.state === 'ok' ? 'info' : 'warn') : 'warn'}`} style={{ borderRadius: 12 }}>
          {s.enabled && st.state === 'ok' ? <CircleCheck size={20} /> : <Wifi size={20} />}
          <span class="grow">
            {s.enabled ? st.message : 'کوژاوەیە'}
            {s.enabled && st.lastAt && (
              <>
                ، دوایین ناردن: <Num>{formatDateTime(st.lastAt)}</Num>
              </>
            )}
            {s.enabled && st.pending > 0 && <>، <Num>{formatNumber(st.pending)}</Num> گۆڕانکاری چاوەڕێن</>}
          </span>
          {s.enabled && (
            <button class="btn sm soft" disabled={!!busy} onClick={() => void run('now', async () => (await import('../../../services/syncEngine')).syncNow(true))}>
              {busy === 'now' ? <Spinner size={16} /> : <CloudUpload size={16} />} ئێستا بینێرە
            </button>
          )}
        </div>
      </Section>

      <Section title="1. پڕۆژەی Firebase" hint="بە ئیمەیڵی Mrmarketpos@gmail.com بچۆ Firebase Console. Add project ← ناوێک (بۆ نموونە mrmarket-pos) ← Google Analytics پێویست نییە.">
        <div class="row wrap">
          <a class="btn soft" href="https://console.firebase.google.com/" target="_blank" rel="noopener">
            <ExternalLink size={18} /> Firebase Console
          </a>
        </div>
        <ol class="guide-list">
          <li>
            لە پڕۆژەکەدا: <b dir="ltr">Security → Authentication → Get started → Sign-in method → Email/Password</b> چالاک بکە.
          </li>
          <li>
            لە <b dir="ltr">Users → Add user</b> دوو هەژمار دروست بکە: یەکێک بۆ لاپتۆپ (بۆ نموونە <span dir="ltr">laptop@mrmarket.app</span>) و یەکێک بۆ مۆبایلی بەڕێوەبەر. وشەی نهێنیی بەهێز دابنێ.
          </li>
          <li>
            لە <b dir="ltr">Authentication → Settings → User actions</b> ئەم دووانە بکوژێنەوە: <span dir="ltr">Enable create (sign-up)</span> و <span dir="ltr">Enable delete</span>. ئیتر کەس ناتوانێت هەژماری نوێ دروست بکات.
          </li>
          <li>
            <b dir="ltr">Databases &amp; Storage → Firestore → Create database</b> ← <span dir="ltr">Database ID: (default)</span> ← <span dir="ltr">Production mode</span> ← شوێن: <span dir="ltr">europe-west</span> یان نزیکترین.
          </li>
          <li>
            <b dir="ltr">Project settings → General → Your apps → Web (&lt;/&gt;)</b> ← ناوێک ← <span dir="ltr">Register app</span> ← بەشی <span dir="ltr">firebaseConfig</span> کۆپی بکە و لێرەی خوارەوە دایبنێ.
          </li>
        </ol>
        {s.firebase ? (
          <div class="row">
            <CircleCheck size={20} color="var(--success)" />
            <span class="grow">
              پڕۆژە: <b dir="ltr">{s.firebase.projectId}</b>
            </span>
            <button class="btn ghost sm" onClick={() => void run('clear', () => updateSettings((x) => ({ ...x, sync: { ...x.sync, firebase: null, enabled: false } })))} disabled={s.enabled}>
              گۆڕین
            </button>
          </div>
        ) : (
          <>
            <textarea class="textarea" dir="ltr" style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }} rows={7} placeholder={'const firebaseConfig = {\n  apiKey: "...",\n  authDomain: "...",\n  projectId: "...",\n  appId: "..."\n};'} value={configText} onInput={(e) => setConfigText((e.target as HTMLTextAreaElement).value)} />
            <div>
              <button class="btn primary" disabled={!configText.trim() || !!busy} onClick={() => void run('cfg', saveConfig)}>
                پاشەکەوت
              </button>
            </div>
          </>
        )}
      </Section>

      {s.firebase && (
        <Section title="2. چوونەژوورەوەی لاپتۆپ" hint="ئیمەیڵ و وشەی نهێنیی هەژماری لاپتۆپ. وشەی نهێنی لێرە پاشەکەوت ناکرێت؛ تەنها یەکجار دەنووسرێت.">
          {account ? (
            <div class="row wrap">
              <CircleCheck size={20} color="var(--success)" />
              <span class="grow">
                <b dir="ltr">{account.email}</b>
                <div class="hint">
                  UID: <span dir="ltr" class="num">{account.uid}</span>
                </div>
              </span>
              <button class="btn ghost sm" disabled={s.enabled || !!busy} onClick={() =>
                  void run('out', async () => {
                    await (await import('../../../services/syncEngine')).signOutLaptop();
                    setAccount(null);
                  })
                }>
                <LogOut size={16} /> دەرچوون
              </button>
            </div>
          ) : (
            <form
              class="grid-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run('in', signIn);
              }}
            >
              <Field label="ئیمەیڵی لاپتۆپ">
                <input class="input" dir="ltr" type="email" autoComplete="username" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
              </Field>
              <Field label="وشەی نهێنی">
                <input class="input" dir="ltr" type="password" autoComplete="current-password" value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} />
              </Field>
              <div>
                <button class="btn primary" type="submit" disabled={!email || !password || !!busy}>
                  {busy === 'in' ? <Spinner size={18} /> : <KeyRound size={18} />} چوونەژوورەوە
                </button>
              </div>
            </form>
          )}
        </Section>
      )}

      {s.firebase && account && (
        <Section title="3. یاساکانی پاراستن (Rules)" hint="UIDی هەژماری مۆبایلی بەڕێوەبەر لە Authentication → Users کۆپی بکە و لێرە دایبنێ. پاشان دەقی خوارەوە کۆپی بکە و لە Firestore → Rules دایبنێ و Publish بکە.">
          <Field label="UIDی هەژماری مۆبایلی بەڕێوەبەر">
            <div class="row">
              <input class="input num" dir="ltr" value={managerUid} onInput={(e) => setManagerUid((e.target as HTMLInputElement).value.trim())} />
              <button class="btn soft" disabled={managerUid === s.managerUid} onClick={() => void run('uid', () => updateSettings((x) => ({ ...x, sync: { ...x.sync, managerUid } })))}>
                پاشەکەوت
              </button>
            </div>
          </Field>
          <pre class="code-box" dir="ltr">{rules}</pre>
          <div class="row wrap">
            <button class="btn soft" disabled={!managerUid} onClick={() => void copy(rules)}>
              <Copy size={18} /> کۆپیکردنی یاساکان
            </button>
            <button class="btn blue" disabled={!!busy} onClick={() => void run('test', test)}>
              {busy === 'test' ? <Spinner size={18} /> : <Wifi size={18} />} تاقیکردنەوەی پەیوەندی
            </button>
            {tested && (
              <span class="success-text row" style={{ gap: 4 }}>
                <CircleCheck size={18} /> سەرکەوتوو
              </span>
            )}
          </div>
        </Section>
      )}

      {s.firebase && account && (
        <Section title="4. چالاککردن">
          <div class="set-row">
            <div class="grow">
              <div class="set-label">ناردنی ڕاپۆرت و کۆپی بۆ Firebase</div>
              <div class="hint">هەر خولەکێک کە ئینتەرنێت هەبێت دەنێردرێت. بێ ئینتەرنێت هیچ شتێک ناوەستێت؛ دواتر دەنێردرێت.</div>
            </div>
            <Switch on={s.enabled} disabled={!!busy} onChange={(v) => void run('toggle', () => toggle(v))} label="ناردن" />
          </div>
        </Section>
      )}

      {s.firebase && (
        <Section title="5. مۆبایلی بەڕێوەبەر" hint="لە ئایفۆن: لینکەکە لە Safari بکەرەوە ← Share ← Add to Home Screen. لە ئەندرۆید: Chrome ← Install app. پاشان ئەپەکە بکەرەوە و کۆدی پەیوەستبوون سکان بکە." icon={<QrCode size={22} color="var(--blue)" />}>
          <div class="qr-pair">
            <div class="qr-card">
              <div class="qr-img" dangerouslySetInnerHTML={{ __html: qrSvg(PHONE_URL, 4) }} />
              <b>1. کردنەوەی ئەپی مۆبایل</b>
              <span class="hint" dir="ltr">{PHONE_URL}</span>
            </div>
            <div class="qr-card">
              <div class="qr-img" dangerouslySetInnerHTML={{ __html: qrSvg(code, 4) }} />
              <b>2. کۆدی پەیوەستبوون</b>
              <button class="btn soft sm" onClick={() => void copy(code)}>
                <Copy size={16} /> کۆپیکردنی کۆد
              </button>
            </div>
          </div>
          <div class="hint">کۆدەکە وشەی نهێنیی تێدا نییە. بەڕێوەبەر لە مۆبایلەکەدا بە ئیمەیڵ و وشەی نهێنیی خۆی دەچێتە ژوورەوە.</div>
        </Section>
      )}
    </>
  );
}
