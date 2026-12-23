import { useEffect, useState } from 'preact/hooks';
import { ArchiveRestore, CircleAlert, CircleCheck, Download, FolderPlus, HardDrive, RefreshCw, ShieldCheck, Trash2, Usb } from 'lucide-preact';
import { formatDateTime } from '../../../core/dates';
import { formatNumber } from '../../../core/money';
import { audit } from '../../../db/common';
import { backupSummary, BACKUP_EXTENSION, parseBackup, restoreEnvelope, type BackupEnvelope } from '../../../db/backup';
import { db, getMeta } from '../../../db/db';
import { addTarget, backupStatus, downloadBackup, fsSupported, reconnectTargets, refreshStatus, removeTarget, runBackup } from '../../../services/backupService';
import { actor } from '../../session';
import { confirmAction, errorMessage, toast } from '../../state';
import { Num, Spinner } from '../../components/ui';
import { Section, SaveBar, SetRow, useSettingsDraft } from './common';

const REASONS: Record<string, string> = {
  interval: 'خۆکار',
  shift: 'داخستنی شەفت',
  manual: 'دەستی',
  update: 'پێش نوێکردنەوە',
  restore: 'پێش گەڕاندنەوە',
  startup: 'کردنەوەی سیستەم',
};

export function BackupSettings() {
  const st = backupStatus.value;
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const draft = useSettingsDraft(
    (s) => s.backup,
    (s, backup) => ({ ...s, backup }),
    'باک-ئەپ',
  );

  useEffect(() => {
    void refreshStatus();
    void getMeta<string>('lastBackupReason').then((r) => setReason(r ?? null));
  }, [st.lastAt]);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  const needsPermission = st.targets.some((t) => t.state === 'needs-permission');

  return (
    <>
      <Section title="باک-ئەپ" hint="هەموو داتاکان خۆکارانە لە فۆڵدەرە دیاریکراوەکاندا پاشەکەوت دەکرێن، بێ ئینتەرنێت. هەر فایلێک دوای نووسین دووبارە دەخوێنرێتەوە و پشکنینی بۆ دەکرێت." icon={<HardDrive size={22} color="var(--orange)" />}>
        <div class={`banner ${st.state === 'ok' ? 'info' : st.state === 'error' ? 'bad' : 'warn'}`} style={{ borderRadius: 12 }}>
          {st.state === 'ok' ? <CircleCheck size={20} /> : <CircleAlert size={20} />}
          <span class="grow">
            {st.message}
            {st.lastAt && (
              <>
                ، دوایین باک-ئەپ: <Num>{formatDateTime(st.lastAt)}</Num>
                {reason && <> ({REASONS[reason] ?? reason})</>}
              </>
            )}
          </span>
        </div>
        {!fsSupported && <div class="banner bad" style={{ borderRadius: 12 }}>ئەم براوزەرە نووسین لە فۆڵدەر پشتگیری ناکات. Google Chrome بەکاربهێنە.</div>}

        <div class="card" style={{ overflow: 'hidden' }}>
          {st.targets.length === 0 ? (
            <div class="list-item muted">هێشتا هیچ شوێنێک دیاری نەکراوە.</div>
          ) : (
            st.targets.map((t) => (
              <div key={t.key} class="list-item">
                {/usb|flash|فلاش|removable/i.test(t.label) ? <Usb size={20} /> : <HardDrive size={20} />}
                <div class="grow">
                  <b>{t.label}</b>
                  <div class="hint">
                    {t.state === 'ok' && (t.lastAt ? <>نووسرا: <Num>{formatDateTime(t.lastAt)}</Num></> : 'ئامادەیە')}
                    {t.state === 'needs-permission' && 'ڕێگەی نووسین پێویستە (دوای کردنەوەی Chrome)'}
                    {t.state === 'error' && <span class="danger-text">{t.error}</span>}
                  </div>
                </div>
                <span class={`badge ${t.state === 'ok' ? 'green' : t.state === 'error' ? 'red' : 'yellow'}`}>{t.state === 'ok' ? 'باشە' : t.state === 'error' ? 'هەڵە' : 'ڕێگە'}</span>
                <button
                  class="btn ghost icon sm"
                  title="لابردن"
                  onClick={async () => {
                    if (await confirmAction('لابردنی شوێن', `«${t.label}» لە لیستی باک-ئەپ لادەبرێت. فایلەکان ناسڕدرێنەوە.`, { confirmLabel: 'لابردن' })) await removeTarget(t.key);
                  }}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))
          )}
        </div>
        <div class="row wrap">
          <button class="btn primary" disabled={!fsSupported || !!busy} onClick={() => void run('add', async () => (await addTarget()) && (await runBackup('manual')))}>
            <FolderPlus size={18} /> زیادکردنی فۆڵدەر یان فلاش
          </button>
          {needsPermission && (
            <button class="btn blue" disabled={!!busy} onClick={() => void run('perm', reconnectTargets)}>
              <ShieldCheck size={18} /> ڕێگەدانەوە
            </button>
          )}
          <button class="btn soft" disabled={!!busy || st.targets.length === 0} onClick={() => void run('now', async () => toast((await runBackup('manual')) ? 'باک-ئەپ کرا و پشکنرا' : 'باک-ئەپ سەرکەوتوو نەبوو', 'info'))}>
            {busy === 'now' ? <Spinner size={18} /> : <RefreshCw size={18} />} ئێستا باک-ئەپ بکە
          </button>
          <button class="btn soft" disabled={!!busy} onClick={() => void run('dl', downloadBackup)}>
            <Download size={18} /> داگرتنی فایلی باک-ئەپ
          </button>
        </div>
        <div class="hint">
          پێشنیار: یەکەم شوێن <b dir="ltr">D:\MR Market\Backup</b> (یان <b dir="ltr">C:\MR Market\Backup</b> ئەگەر دیسکی D نییە)، دووەم فلاشێک کە هەمیشە لە لاپتۆپەکەدایە. هەفتانە فلاشێکی تر بگۆڕەوە و لە ماڵەوە دایبنێ. هەر فۆڵدەرێک
          فایلی <b dir="ltr">MRMarket-latest{BACKUP_EXTENSION}</b> (نوێترین) و فایلی ڕۆژانەی تێدایە.
        </div>
      </Section>

      <Section title="ماوەکان">
        <SetRow label="باک-ئەپی خۆکار هەر" hint="تەنها کاتێک گۆڕانکاری هەبێت">
          <input class="input num" style={{ width: 90 }} type="number" min={2} max={120} value={draft.draft.intervalMinutes} onInput={(e) => draft.setDraft({ ...draft.draft, intervalMinutes: Math.min(120, Math.max(2, Math.round(Number((e.target as HTMLInputElement).value) || 10))) })} />
          <span class="muted">خولەک</span>
        </SetRow>
        <SetRow label="هێشتنەوەی فایلی ڕۆژانە">
          <input class="input num" style={{ width: 90 }} type="number" min={7} max={365} value={draft.draft.keepDaily} onInput={(e) => draft.setDraft({ ...draft.draft, keepDaily: Math.min(365, Math.max(7, Math.round(Number((e.target as HTMLInputElement).value) || 30))) })} />
          <span class="muted">ڕۆژ</span>
        </SetRow>
        <SetRow label="هێشتنەوەی یەک فایل بۆ هەر مانگێک">
          <input class="input num" style={{ width: 90 }} type="number" min={0} max={120} value={draft.draft.keepMonthly} onInput={(e) => draft.setDraft({ ...draft.draft, keepMonthly: Math.min(120, Math.max(0, Math.round(Number((e.target as HTMLInputElement).value) || 0))) })} />
          <span class="muted">مانگ</span>
        </SetRow>
      </Section>

      <RestoreSection />
      <SaveBar dirty={draft.dirty} busy={draft.busy} onReset={draft.reset} onSave={() => void draft.save()} />
    </>
  );
}

function RestoreSection() {
  const [env, setEnv] = useState<BackupEnvelope | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function pick(file: File | undefined) {
    setEnv(null);
    setError(null);
    if (!file) return;
    try {
      setEnv(await parseBackup(new Uint8Array(await file.arrayBuffer())));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function restore() {
    if (!env) return;
    const sum = backupSummary(env);
    const ok = await confirmAction(
      'گەڕاندنەوە لە باک-ئەپ',
      `هەموو داتاکانی ئێستا دەگۆڕدرێن بە باک-ئەپی ${formatDateTime(env.createdAt)} (${formatNumber(sum.sales)} فرۆشتن، ${formatNumber(sum.products)} کاڵا). پێشتر باک-ئەپێک لە داتای ئێستا دەکرێت. دڵنیایت؟`,
      { danger: true, confirmLabel: 'بەڵێ، بیگەڕێنەوە' },
    );
    if (!ok) return;
    setBusy(true);
    try {
      // Keep a copy of the current data first.
      const saved = await runBackup('restore');
      if (!saved) await downloadBackup();
      const who = actor();
      await restoreEnvelope(env);
      await db.transaction('rw', [db.audit, db.outbox], () => audit(who, 'backup_restore', `گەڕاندنەوە لە باک-ئەپی ${formatDateTime(env.createdAt)}`, { createdAt: env.createdAt, counts: env.counts }));
      toast('گەڕایەوە. سیستەمەکە دووبارە دەکرێتەوە…', 'success');
      setTimeout(() => location.reload(), 1200);
    } catch (e) {
      toast(errorMessage(e), 'error');
      setBusy(false);
    }
  }

  const sum = env ? backupSummary(env) : null;
  return (
    <Section title="گەڕاندنەوە لە باک-ئەپ" hint="بۆ لاپتۆپی نوێ یان دوای کێشەیەک. فایلێکی .mrbackup هەڵبژێرە (بۆ نموونە MRMarket-latest)." icon={<ArchiveRestore size={22} color="var(--danger)" />}>
      <input class="input" type="file" accept={BACKUP_EXTENSION} style={{ paddingTop: 10 }} onChange={(e) => void pick((e.target as HTMLInputElement).files?.[0])} />
      {error && <div class="banner bad" style={{ borderRadius: 12 }}>{error}</div>}
      {env && sum && (
        <div class="card card-pad" style={{ background: 'var(--surface-2)' }}>
          <div class="kv">
            <span>بەرواری باک-ئەپ</span>
            <b>
              <Num>{formatDateTime(env.createdAt)}</Num>
            </b>
            <span>فرۆشتن</span>
            <Num>{formatNumber(sum.sales)}</Num>
            <span>کاڵا</span>
            <Num>{formatNumber(sum.products)}</Num>
            <span>کڕیار</span>
            <Num>{formatNumber(sum.customers)}</Num>
            <span>بەکارهێنەر</span>
            <Num>{formatNumber(sum.users)}</Num>
            <span>وەشان</span>
            <Num>{env.appVersion}</Num>
          </div>
          <button class="btn danger" style={{ marginTop: 14 }} disabled={busy} onClick={() => void restore()}>
            {busy ? <Spinner /> : <ArchiveRestore size={18} />} گەڕاندنەوە
          </button>
        </div>
      )}
    </Section>
  );
}
