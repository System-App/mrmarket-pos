import { useState } from 'preact/hooks';
import { ArchiveRestore, CircleCheck, Cloud, FolderOpen, HardDrive, KeyRound, Sparkles, Store, TriangleExclamationPoint } from 'lucide-preact';
import { DEFAULT_SCHEDULE, type WorkSchedule } from '../../core/businessDay';
import { formatDateTime } from '../../core/dates';
import { isValidPin, isWeakPin } from '../../core/crypto';
import { DEFAULT_SETTINGS } from '../../db/db';
import { setupSystem } from '../../db/users';
import { parseBackup, restoreEnvelope, backupSummary, type BackupEnvelope } from '../../db/backup';
import { addTarget, fsSupported, runBackup } from '../../services/backupService';
import { initialized, loadSettings, toast, errorMessage } from '../state';
import { Field, PinEntry, Spinner, Num } from '../components/ui';
import { Wordmark } from '../components/Brand';
import { MonthDayInput, TimeInput } from '../components/pickers';
import { parseConnectionCode } from '../../core/phoneCode';
import { parseFirebaseConfig } from './settings/Mobile';
import { formatNumber } from '../../core/money';

type Step = 'welcome' | 'market' | 'pin' | 'pin2' | 'hours' | 'backup' | 'key' | 'restore' | 'cloud';

export function SetupWizard() {
  const [step, setStep] = useState<Step>('welcome');
  const [market, setMarket] = useState({ ...DEFAULT_SETTINGS.market });
  const [manager, setManager] = useState('');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<WorkSchedule>(structuredClone(DEFAULT_SCHEDULE));
  const [folder, setFolder] = useState<string | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoreEnv, setRestoreEnv] = useState<BackupEnvelope | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);

  const order: Step[] = ['market', 'pin', 'hours', 'backup', 'key'];
  const progress = order.indexOf(step === 'pin2' ? 'pin' : step);

  async function chooseFolder() {
    try {
      const row = await addTarget();
      if (row) setFolder(row.label);
    } catch (e) {
      if ((e as { name?: string }).name !== 'AbortError') toast(errorMessage(e), 'error');
    }
  }

  async function createSystem() {
    setBusy(true);
    try {
      const { recoveryKey } = await setupSystem({ managerName: manager, pin, market, schedule });
      setRecoveryKey(recoveryKey);
      setStep('key');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    await loadSettings();
    void runBackup('startup');
    initialized.value = true;
  }

  async function pickBackupFile(file: File) {
    setRestoreError(null);
    setRestoreEnv(null);
    try {
      const env = await parseBackup(new Uint8Array(await file.arrayBuffer()));
      setRestoreEnv(env);
    } catch (e) {
      setRestoreError(errorMessage(e));
    }
  }

  async function doRestore() {
    if (!restoreEnv) return;
    setBusy(true);
    try {
      await restoreEnvelope(restoreEnv);
      await loadSettings();
      setRestored(true);
      setStep('backup');
    } catch (e) {
      setRestoreError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const marketName = (restoreEnv?.data.meta as { key: string; value: { market?: { name?: string } } }[] | undefined)?.find((m) => m.key === 'settings')?.value?.market?.name;

  return (
    <div class="wizard">
      <div class="wizard-card">
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <img class="wizard-logo" src="./icons/logo-360.webp" alt="MR Market" />
        </div>
        {step !== 'welcome' && step !== 'restore' && !restored && (
          <div class="steps">
            {order.map((s, i) => (
              <span key={s} class={i <= progress ? 'on' : ''} />
            ))}
          </div>
        )}
        <div class="card shop-card">
          <div class="slip-sign" aria-hidden="true" />
          <div class="awning-wrap" aria-hidden="true">
            <div class="awning sm" />
          </div>
          <div class="shop-card-body">
            {step === 'welcome' && (
              <div class="col" style={{ gap: 14 }}>
                <h1 style={{ margin: '0 0 4px', fontSize: 28 }}>
                  بەخێربێیت بۆ <Wordmark />
                </h1>
                <p class="muted" style={{ marginTop: 0 }}>
                  ئەمە یەکەم جارە سیستەمەکە لەسەر ئەم لاپتۆپە دەکرێتەوە.
                </p>
                <button class="choice" onClick={() => setStep('market')}>
                  <span class="ci" style={{ background: 'var(--orange-soft)', color: 'var(--orange)' }}>
                    <Sparkles size={26} />
                  </span>
                  <span>
                    <b style={{ fontSize: 18 }}>دامەزراندنی سیستەمی نوێ</b>
                    <div class="muted">بۆ یەکەم جار، بەبێ هیچ داتایەکی پێشوو</div>
                  </span>
                </button>
                <button class="choice" onClick={() => setStep('restore')}>
                  <span class="ci" style={{ background: 'var(--blue-soft)', color: 'var(--blue)' }}>
                    <ArchiveRestore size={26} />
                  </span>
                  <span>
                    <b style={{ fontSize: 18 }}>گەڕاندنەوە لە باک-ئەپ</b>
                    <div class="muted">کاتێک لاپتۆپ گۆڕدراوە: هەموو داتاکان لە فایلی باک-ئەپەوە دەگەڕێنەوە</div>
                  </span>
                </button>
                <button class="choice" onClick={() => setStep('cloud')}>
                  <span class="ci" style={{ background: 'var(--surface-3)', color: 'var(--text-2)' }}>
                    <Cloud size={26} />
                  </span>
                  <span>
                    <b style={{ fontSize: 18 }}>گەڕاندنەوە لە ئینتەرنێت (Firebase)</b>
                    <div class="muted">ئەگەر فایلی باک-ئەپ نییە بەڵام «ڕاپۆرت لە مۆبایل» چالاک بووە</div>
                  </span>
                </button>
              </div>
            )}

            {step === 'market' && (
              <div class="col" style={{ gap: 16 }}>
                <h2 style={{ margin: 0 }}>
                  <Store size={22} /> زانیاریی مارکێت
                </h2>
                <Field label="ناوی مارکێت">
                  <input class="input" value={market.name} onInput={(e) => setMarket({ ...market, name: (e.target as HTMLInputElement).value })} />
                </Field>
                <div class="grid-2">
                  <Field label="ژمارەی تەلەفۆن" hint="ئارەزوومەندانە">
                    <input class="input" dir="ltr" value={market.phone} onInput={(e) => setMarket({ ...market, phone: (e.target as HTMLInputElement).value })} />
                  </Field>
                  <Field label="ناونیشان" hint="ئارەزوومەندانە">
                    <input class="input" value={market.address} onInput={(e) => setMarket({ ...market, address: (e.target as HTMLInputElement).value })} />
                  </Field>
                </div>
                <Field label="ناوی بەڕێوەبەر">
                  <input class="input" value={manager} placeholder="بۆ نموونە: کاک ئازاد" onInput={(e) => setManager((e.target as HTMLInputElement).value)} />
                </Field>
                <div class="row" style={{ justifyContent: 'space-between' }}>
                  <button class="btn soft" onClick={() => setStep('welcome')}>
                    گەڕانەوە
                  </button>
                  <button class="btn primary" disabled={!market.name.trim() || !manager.trim()} onClick={() => setStep('pin')}>
                    دواتر
                  </button>
                </div>
              </div>
            )}

            {(step === 'pin' || step === 'pin2') && (
              <div class="col" style={{ alignItems: 'center', gap: 6 }}>
                <h2 style={{ margin: 0 }}>
                  <KeyRound size={22} /> {step === 'pin' ? `PINی ${manager}` : 'PINەکە دووبارە بنووسەرەوە'}
                </h2>
                <p class="muted" style={{ margin: 0 }}>
                  {step === 'pin' ? '4 تا 6 ژمارە، کە کەس نەیزانێت. ژمارەی وەک 1234 یان 0000 قبووڵ ناکرێت.' : 'بۆ دڵنیابوون لەوەی دروست نووسراوە.'}
                </p>
                <PinEntry
                  key={step}
                  error={pinError}
                  onSubmit={(p) => {
                    if (step === 'pin') {
                      if (!isValidPin(p)) return setPinError('PIN دەبێت 4 تا 6 ژمارە بێت');
                      if (isWeakPin(p)) return setPinError('ئەم PINە زۆر ئاسانە');
                      setPinError(null);
                      setPin(p);
                      setStep('pin2');
                    } else {
                      if (p !== pin) {
                        setPinError('PINەکان وەک یەک نین، دووبارە هەوڵ بدەرەوە');
                        setStep('pin');
                        return;
                      }
                      setPinError(null);
                      setStep('hours');
                    }
                  }}
                />
              </div>
            )}

            {step === 'hours' && (
              <div class="col" style={{ gap: 14 }}>
                <h2 style={{ margin: 0 }}>کاتی کاری مارکێت</h2>
                <p class="muted" style={{ margin: 0 }}>
                  ڕۆژی کار بەم کاتانە دەژمێردرێت. دواتر لە ڕێکخستندا دەتوانیت ڕەمەزان و جەژن و ڕۆژی تایبەتیش زیاد بکەیت.
                </p>
                {schedule.seasons.map((s, i) => (
                  <div class="card card-pad" key={s.id} style={{ background: 'var(--surface-2)', padding: 16 }}>
                    <b>{s.name}</b>
                    <div class="season-grid">
                      <Field label="لە ڕێکەوتی">
                        <MonthDayInput
                          value={s.start}
                          onChange={(v) => {
                            const next = structuredClone(schedule);
                            next.seasons[i].start = v;
                            setSchedule(next);
                          }}
                        />
                      </Field>
                      <Field label="کردنەوە">
                        <TimeInput
                          value={s.hours.open}
                          onChange={(v) => {
                            const next = structuredClone(schedule);
                            next.seasons[i].hours.open = v;
                            setSchedule(next);
                          }}
                        />
                      </Field>
                      <Field label="داخستن">
                        <TimeInput
                          value={s.hours.close}
                          onChange={(v) => {
                            const next = structuredClone(schedule);
                            next.seasons[i].hours.close = v;
                            setSchedule(next);
                          }}
                        />
                      </Field>
                    </div>
                  </div>
                ))}
                <div class="row" style={{ justifyContent: 'space-between' }}>
                  <button class="btn soft" onClick={() => setStep('pin')}>
                    گەڕانەوە
                  </button>
                  <button class="btn primary" onClick={() => setStep('backup')}>
                    دواتر
                  </button>
                </div>
              </div>
            )}

            {step === 'backup' && (
              <div class="col" style={{ gap: 14 }}>
                <h2 style={{ margin: 0 }}>
                  <HardDrive size={22} /> شوێنی باک-ئەپ
                </h2>
                <p class="muted" style={{ margin: 0 }}>
                  سیستەمەکە هەر 10 خولەک جارێک و لە کاتی داخستنی شەفتدا بە ئۆتۆماتیکی باک-ئەپ دەکات. فۆڵدەری
                  <bdi class="num"> D:\MR Market\Backup </bdi>
                  هەڵبژێرە، یان
                  <bdi class="num"> C:\MR Market\Backup </bdi>
                  ئەگەر لاپتۆپەکە دیسکی D ـی نییە. دواتر فلاشێکیش زیاد بکە.
                </p>
                {fsSupported ? (
                  <button class="choice" onClick={() => void chooseFolder()}>
                    <span class="ci" style={{ background: folder ? 'var(--success-soft)' : 'var(--blue-soft)', color: folder ? 'var(--success)' : 'var(--blue)' }}>
                      {folder ? <CircleCheck size={26} /> : <FolderOpen size={26} />}
                    </span>
                    <span>
                      <b style={{ fontSize: 18 }}>{folder ? `فۆڵدەری «${folder}» هەڵبژێردرا` : 'هەڵبژاردنی فۆڵدەر'}</b>
                      <div class="muted">{folder ? 'دەتوانیت دواتر لە ڕێکخستن بیگۆڕیت' : 'کرۆم دەپرسێت: «Allow» یان «ڕێگەدان» هەڵبژێرە'}</div>
                    </span>
                  </button>
                ) : (
                  <div class="banner warn" style={{ borderRadius: 12 }}>
                    <TriangleExclamationPoint size={18} /> ئەم وێبگەڕە نووسین لە فۆڵدەر پشتگیری ناکات. Google Chrome بەکاربهێنە.
                  </div>
                )}
                {!folder && (
                  <div class="hint">
                    <TriangleExclamationPoint size={14} /> بەبێ فۆڵدەری باک-ئەپ، ئەگەر لاپتۆپەکە تێک بچێت داتاکان ون دەبن.
                  </div>
                )}
                <div class="row" style={{ justifyContent: 'space-between' }}>
                  {!restored ? (
                    <button class="btn soft" onClick={() => setStep('hours')}>
                      گەڕانەوە
                    </button>
                  ) : (
                    <span />
                  )}
                  <button class="btn primary" disabled={busy} onClick={() => (restored ? void finish() : void createSystem())}>
                    {busy ? <Spinner /> : folder ? 'دواتر' : 'ئێستا نا، دواتر'}
                  </button>
                </div>
              </div>
            )}

            {step === 'key' && recoveryKey && (
              <div class="col" style={{ gap: 14 }}>
                <h2 style={{ margin: 0 }}>
                  <KeyRound size={22} /> کلیلی گەڕاندنەوە
                </h2>
                <p class="muted" style={{ margin: 0 }}>
                  ئەگەر بەڕێوەبەر PINەکەی لەبیر چوو، تەنها بەم کلیلە PINی نوێ دادەنرێت. ئەم کلیلە تەنها ئێستا پیشان دەدرێت. لەسەر کاغەزێک بینووسە و لە
                  شوێنێکی پارێزراو، دوور لە مارکێت، دایبنێ.
                </p>
                <div class="recovery-key">{recoveryKey}</div>
                <label class="row" style={{ gap: 10, cursor: 'pointer' }}>
                  <input type="checkbox" checked={savedKey} onChange={(e) => setSavedKey((e.target as HTMLInputElement).checked)} style={{ width: 22, height: 22 }} />
                  <span style={{ fontWeight: 700 }}>کلیلەکەم نووسییەوە و لە شوێنێکی پارێزراو دامنا</span>
                </label>
                <button class="btn primary lg" disabled={!savedKey} onClick={() => void finish()}>
                  دەستپێکردنی سیستەمەکە
                </button>
              </div>
            )}

            {step === 'cloud' && (
              <CloudRestore
                onBack={() => setStep('welcome')}
                onDone={async () => {
                  await loadSettings();
                  setRestored(true);
                  setStep('backup');
                }}
              />
            )}

            {step === 'restore' && (
              <div class="col" style={{ gap: 14 }}>
                <h2 style={{ margin: 0 }}>
                  <ArchiveRestore size={22} /> گەڕاندنەوە لە باک-ئەپ
                </h2>
                <p class="muted" style={{ margin: 0 }}>
                  فلاشەکە بە لاپتۆپەکەوە ببەستە و فایلی <bdi class="num">MRMarket-latest.mrbackup</bdi> هەڵبژێرە (نوێترین باک-ئەپ).
                </p>
                <label class="btn blue lg" style={{ cursor: 'pointer' }}>
                  <FolderOpen size={22} /> هەڵبژاردنی فایلی باک-ئەپ
                  <input
                    type="file"
                    accept=".mrbackup,application/octet-stream"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = (e.target as HTMLInputElement).files?.[0];
                      if (f) void pickBackupFile(f);
                    }}
                  />
                </label>
                {restoreError && <div class="banner bad" style={{ borderRadius: 12 }}>{restoreError}</div>}
                {restoreEnv && (
                  <div class="card card-pad" style={{ background: 'var(--success-soft)', borderColor: 'transparent' }}>
                    <div class="row" style={{ fontWeight: 800, color: 'var(--success)' }}>
                      <CircleCheck size={20} /> فایلەکە دروستە و پشکنرا
                    </div>
                    <div class="grid-2" style={{ marginTop: 10 }}>
                      <div>
                        مارکێت: <b>{marketName ?? '—'}</b>
                      </div>
                      <div>
                        کاتی باک-ئەپ: <Num>{formatDateTime(restoreEnv.createdAt)}</Num>
                      </div>
                      <div>
                        کاڵا: <Num>{formatNumber(backupSummary(restoreEnv).products)}</Num>
                      </div>
                      <div>
                        فرۆشتن: <Num>{formatNumber(backupSummary(restoreEnv).sales)}</Num>
                      </div>
                      <div>
                        کڕیار: <Num>{formatNumber(backupSummary(restoreEnv).customers)}</Num>
                      </div>
                      <div>
                        بەکارهێنەر: <Num>{formatNumber(backupSummary(restoreEnv).users)}</Num>
                      </div>
                    </div>
                  </div>
                )}
                <div class="row" style={{ justifyContent: 'space-between' }}>
                  <button class="btn soft" onClick={() => setStep('welcome')}>
                    گەڕانەوە
                  </button>
                  <button class="btn primary" disabled={!restoreEnv || busy} onClick={() => void doRestore()}>
                    {busy ? <Spinner /> : 'گەڕاندنەوەی هەموو داتاکان'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** New laptop, no backup file: download the cloud copy (full copy + later changes). */
function CloudRestore({ onBack, onDone }: { onBack: () => void; onDone: () => Promise<void> }) {
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setError(null);
    const info = parseConnectionCode(code);
    const cfg = info ? { apiKey: info.apiKey, authDomain: info.authDomain, projectId: info.projectId, appId: info.appId } : parseFirebaseConfig(code);
    if (!cfg) return setError('کۆدی پەیوەستبوون یان firebaseConfig دروست نییە');
    setBusy(true);
    try {
      const engine = await import('../../services/syncEngine');
      setProgress('چوونەژوورەوە…');
      await engine.signInLaptop(cfg, email, password);
      const result = await engine.restoreFromCloud(cfg, info?.storeId ?? 'main', setProgress);
      setProgress(`گەڕایەوە: کۆپی ${formatDateTime(result.createdAt)} + ${formatNumber(result.batches)} کۆمەڵە گۆڕانکاری`);
      await onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="col" style={{ gap: 14 }}>
      <h2 style={{ margin: 0 }}>
        <Cloud size={22} /> گەڕاندنەوە لە Firebase
      </h2>
      <p class="muted" style={{ margin: 0 }}>
        کۆدی پەیوەستبوون (لە ئەپی مۆبایلی بەڕێوەبەر: زیاتر ← کۆدی پەیوەستبوون) یان firebaseConfig لە Firebase Console دابنێ، پاشان ئیمەیڵ و وشەی نهێنیی هەژماری لاپتۆپ.
      </p>
      <textarea class="textarea" dir="ltr" rows={4} value={code} placeholder="MRMC1:…" onInput={(e) => setCode((e.target as HTMLTextAreaElement).value)} />
      <div class="grid-2">
        <Field label="ئیمەیڵی لاپتۆپ">
          <input class="input" dir="ltr" type="email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
        </Field>
        <Field label="وشەی نهێنی">
          <input class="input" dir="ltr" type="password" value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} />
        </Field>
      </div>
      {progress && <div class="muted">{progress}</div>}
      {error && <div class="banner bad" style={{ borderRadius: 12 }}>{error}</div>}
      <div class="row" style={{ justifyContent: 'space-between' }}>
        <button class="btn soft" onClick={onBack} disabled={busy}>
          گەڕانەوە
        </button>
        <button class="btn primary" disabled={busy || !code.trim() || !email || !password} onClick={() => void run()}>
          {busy ? <Spinner /> : 'داگرتن و گەڕاندنەوە'}
        </button>
      </div>
    </div>
  );
}
