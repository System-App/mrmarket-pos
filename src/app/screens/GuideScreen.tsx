import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import {
  CircleHelp,
  Clock,
  HandCoins,
  HardDrive,
  Keyboard,
  PackagePlus,
  PlayCircle,
  ScanBarcode,
  ShieldCheck,
  Smartphone,
  Undo2,
  Wrench,
} from 'lucide-preact';
import { isManager } from '../state';
import { Dialog } from '../components/ui';

interface Topic {
  id: string;
  title: string;
  icon: typeof ScanBarcode;
  manager?: boolean;
  body: ComponentChildren;
}

const K = ({ children }: { children: ComponentChildren }) => <span class="kbd big">{children}</span>;

const TOPICS: Topic[] = [
  {
    id: 'sale',
    title: 'فرۆشتن',
    icon: ScanBarcode,
    body: (
      <>
        <ol class="guide-steps">
          <li>
            کاڵاکە <b>سکان بکە</b>. دەچێتە سەبەتەکە و دەنگێک دەبیسیت. هەمان کاڵا دووبارە سکان بکەیت، ژمارەکەی زیاد دەبێت.
          </li>
          <li>
            کاڵای بێ بارکۆد: لە <b>دوگمە خێراکان</b>ی لای چەپ دای بگرە، یان ناوەکەی لە خانەی گەڕان بنووسە.
          </li>
          <li>
            بۆ گۆڕینی ژمارە: <K>+</K> و <K>−</K>، یان پێش سکان بنووسە <b>6*</b> بۆ ئەوەی کاڵای داهاتوو 6 جار زیاد بکرێت.
          </li>
          <li>
            <b>پارەدان</b> <K>F12</K>: یەکێک لە دوگمە شینەکانی پارە (یان «ڕێک وەرگیرا») دابگرە، فرۆشتنەکە یەکسەر تەواو دەبێت و باقی بە گەورەیی پیشان دەدرێت. بۆ بڕێکی تر، بینووسە و Enter دابگرە.
          </li>
          <li>
            کڕیارێکی تر چاوەڕێیە؟ <b>هەڵگرتن</b> <K>F4</K> سەبەتەکە هەڵدەگرێت؛ دواتر لە <b>هەڵگیراوەکان</b> <K>F5</K> دەیکەیتەوە.
          </li>
          <li>
            <b>پشکنینی نرخ</b> <K>F3</K>: سکان بکە و نرخەکە دەبینیت بێ ئەوەی بچێتە سەبەتە.
          </li>
        </ol>
        <div class="guide-note">لابردنی کاڵا لە سەبەتە، داشکاندن و کاڵای گشتی هەموویان تۆمار دەکرێن. ئەگەر کاشێر ڕێگەی نەبێت، PINی بەڕێوەبەر دەپرسرێت.</div>
      </>
    ),
  },
  {
    id: 'new',
    title: 'کاڵای نوێ و بارکۆد',
    icon: PackagePlus,
    body: (
      <ol class="guide-steps">
        <li>کاتێک بارکۆدێک ناناسرێت، سیستەمەکە دەپرسێت: «زیادکردنی ئەم کاڵایە». ناو و نرخ بنووسە و پاشەکەوت بکە؛ یەکسەر دەچێتە سەبەتەکە.</li>
        <li>
          کاڵای بێ بارکۆد (پلاستیک، پەرداخ...): لە <b>کاڵاکان ← کاڵای نوێ</b>، «بارکۆدی ناوخۆیی» دابگرە و «دوگمەی خێرا» چالاک بکە.
        </li>
        <li>
          کارتۆن یان پاکەت: لە کاڵاکەدا «بارکۆدی کارتۆن/پاکەت» زیاد بکە و ژمارەی ناوی بنووسە (بۆ نموونە 24). سکانی کارتۆنەکە 24 دانە لە کۆگا کەم دەکاتەوە.
        </li>
        <li>
          کاڵای کیلۆیی: یەکە «کیلۆ» هەڵبژێرە. لە کاتی فرۆشتن کێش یان بڕی پارە دەنووسیت.
        </li>
        <li>
          <b>دەفتەری بارکۆد</b>: بارکۆدی ناوخۆیی لەسەر کاغەزی A4 چاپ بکە و بیلکێنە.
        </li>
      </ol>
    ),
  },
  {
    id: 'return',
    title: 'گەڕاندنەوە',
    icon: Undo2,
    body: (
      <ol class="guide-steps">
        <li>
          بارکۆدی سەر وەسڵەکە سکان بکە (یان لە <b>فرۆشەکان</b> ژمارەی وەسڵ بنووسە).
        </li>
        <li>«گەڕاندنەوە» دابگرە، بڕی گەڕاوە و هۆکار دیاری بکە.</li>
        <li>کاڵای خراپ یان بەسەرچوو ناگەڕێتەوە بۆ کۆگا. ئەگەر فرۆشتنەکە بە قەرز بووبێت، سەرەتا لە قەرزەکە کەم دەکرێتەوە.</li>
      </ol>
    ),
  },
  {
    id: 'debt',
    title: 'قەرز',
    icon: HandCoins,
    body: (
      <ol class="guide-steps">
        <li>
          کڕیاری قەرز لە <b>کڕیاران ← کڕیاری نوێ</b> زیاد دەکرێت، لەگەڵ سنووری قەرز (بەڕێوەبەر).
        </li>
        <li>
          لە کاتی فرۆشتن <b>قەرز</b> <K>F8</K> دابگرە و کڕیارەکە هەڵبژێرە، یان کارتی QRەکەی سکان بکە.
        </li>
        <li>لە 80%ی سنوور ئاگادارکردنەوە دێت؛ لە سنووردا قفڵ دەبێت. ئەوەی لە سنوور زیاترە بە کاش دەدرێت، یان بەڕێوەبەر بە PIN ڕێگە دەدات.</li>
        <li>
          کاتێک پارە دەداتەوە: لە لاپەڕەی کڕیار «وەرگرتنی پارە» یان «هەمووی دایەوە». ئەم پارەیە دەچێتە ناو شەفتەکەوە.
        </li>
        <li>ڕەنگی قەرز: سەوز کەمتر لە 30 ڕۆژ، زەرد 30 تا 60، سوور زیاتر لە 60 ڕۆژ. یەکەمی هەر مانگێک لیستی بیرخستنەوە دەردەکەوێت.</li>
      </ol>
    ),
  },
  {
    id: 'shift',
    title: 'شەفت و پارە',
    icon: Clock,
    body: (
      <ol class="guide-steps">
        <li>سەرەتای کار: پارەی ناو چەکمەجە بژمێرە و شەفت بکەرەوە.</li>
        <li>
          کۆتایی کار: <b>شەفت ← داخستنی شەفت</b>. پارەکان بەپێی جۆر بژمێرە (50,000، 25,000...). دوای «بینینی ئەنجام» جیاوازی دەردەکەوێت؛ ئەگەر هەبێت هۆکارەکەی بنووسە.
        </li>
        <li>
          بەڕێوەبەر دەتوانێت بێ داخستنی شەفتی کاشێر بفرۆشێت: <K>F9</K> ← ناوی بەڕێوەبەر ← PIN. دواتر «گەڕانەوە بۆ کاشێر».
        </li>
      </ol>
    ),
  },
  {
    id: 'keys',
    title: 'کورتەکانی کیبۆرد',
    icon: Keyboard,
    body: (
      <table class="table guide-keys">
        <tbody>
          {[
            ['F2', 'گەڕان بە ناو'],
            ['F3', 'پشکنینی نرخ'],
            ['F4', 'هەڵگرتنی سەبەتە'],
            ['F5', 'سەبەتە هەڵگیراوەکان'],
            ['F8', 'فرۆشتن بە قەرز'],
            ['F9', 'گۆڕینی بەکارهێنەر'],
            ['F12', 'پارەدان'],
            ['Enter', 'تەواوکردنی فرۆشتن (لە پارەدان)'],
            ['Esc', 'داخستنی پەنجەرە / پاککردنەوەی گەڕان'],
            ['Delete', 'لابردنی دوایین کاڵا'],
            ['+  −', 'زیاد / کەمکردنی دوایین کاڵا'],
            ['6*', 'کاڵای داهاتوو 6 جار'],
          ].map(([k, v]) => (
            <tr key={k}>
              <td style={{ width: 120 }}>
                <K>{k}</K>
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ),
  },
  {
    id: 'backup',
    title: 'باک-ئەپ و گۆڕینی لاپتۆپ',
    icon: HardDrive,
    manager: true,
    body: (
      <ol class="guide-steps">
        <li>سیستەمەکە هەر 10 خولەک جارێک و لە کاتی داخستنی شەفتدا خۆی باک-ئەپ دەکات، بێ ئینتەرنێت.</li>
        <li>
          لە <b>ڕێکخستن ← باک-ئەپ</b> فلاشێک وەک شوێنی دووەم زیاد بکە. هەفتانە فلاشێکی تر بگۆڕەوە و لە ماڵەوە دایبنێ.
        </li>
        <li>ئەگەر Chrome پرسی ڕێگەی نووسین بدرێت، «ڕێگەدانەوە» دابگرە (دوای هەندێک نوێکردنەوەی Chrome).</li>
        <li>
          لاپتۆپی نوێ: فایلی <b>setup</b> بکەرەوە، پاشان «گەڕاندنەوە لە باک-ئەپ» و فایلی <span class="num">MRMarket-latest.mrbackup</span>.
        </li>
      </ol>
    ),
  },
  {
    id: 'users',
    title: 'بەکارهێنەر و دەسەڵات',
    icon: ShieldCheck,
    manager: true,
    body: (
      <ol class="guide-steps">
        <li>لە ڕێکخستن ← بەکارهێنەران، بۆ هەر کاشێرێک ناو و PIN دابنێ و دیاری بکە چی بکات (قەرز، داشکاندن تا چەند %، گەڕاندنەوە...).</li>
        <li>هەر کارێک کە ڕێگەی پێ نەدراوە، لە کاتی خۆیدا بە PINی بەڕێوەبەر دەکرێت و ناوی بەڕێوەبەرەکە تۆمار دەکرێت.</li>
        <li>
          <b>تۆماری چاودێری</b> هەموو کارە گرنگەکان پیشان دەدات: کێ، کەی، چی.
        </li>
      </ol>
    ),
  },
  {
    id: 'phone',
    title: 'ڕاپۆرت لە مۆبایل',
    icon: Smartphone,
    manager: true,
    body: (
      <ol class="guide-steps">
        <li>
          لە <b>ڕێکخستن ← ڕاپۆرت لە مۆبایل</b> هەنگاوەکانی Firebase بکە (تەنها یەکجار).
        </li>
        <li>لە ئایفۆن: لینکی ئەپی مۆبایل لە Safari بکەرەوە ← Share ← Add to Home Screen. پاشان کۆدی پەیوەستبوون سکان بکە.</li>
        <li>مۆبایل تەنها دەیخوێنێتەوە. ئەگەر لاپتۆپ ئینتەرنێتی نەبێت، کاتی دوایین نوێکردنەوە پیشان دەدرێت (پرتەقاڵی دوای 24 کاتژمێر).</li>
      </ol>
    ),
  },
  {
    id: 'trouble',
    title: 'کێشە و چارەسەر',
    icon: Wrench,
    body: (
      <table class="table">
        <tbody>
          {[
            ['سکانەر هیچ ناکات', 'سەرەتا کلیک لە ناو پەنجەرەی MR Market بکە. پاشان لە ڕێکخستن ← سیستەم و سکانەر تاقی بکەرەوە: ئەگەر نووسرا «وەک سکانەر نەناسرانەوە»، «ناساندنی ئەم سکانەرە» دابگرە. ئەگەر سکانەرەکە بیپ ناکات، کێبڵەکەی یان وەرگرە USB ـیەکەی بپشکنە. لە کاتی پێویستدا «سکان بە کامێرا» هەیە.'],
            ['بارکۆد هەڵە دەخوێنرێتەوە', 'دووبارە سکانی بکە. سیستەمەکە ژمارەی پشکنینی بارکۆد تاقی دەکاتەوە و هەڵە وەرناگرێت.'],
            ['نیشانەی باک-ئەپ سوورە', 'فلاشەکە بەستراوە؟ لە ڕێکخستن ← باک-ئەپ «ڕێگەدانەوە» یان «ئێستا باک-ئەپ بکە» دابگرە.'],
            ['«وەشانێکی نوێ ئامادەیە»', 'پێویست بە هیچ ناکات. کاتێک لاپتۆپەکە بۆ ماوەیەک بەکارنەهێنرا و سەبەتە بەتاڵ بوو، سیستەمەکە خۆی باک-ئەپ دەکات و نوێ دەبێتەوە، و داتاکان وەک خۆیان دەمێننەوە. بەڕێوەبەر دەتوانێت «ئێستا نوێی بکەرەوە» دابگرێت.'],
            ['کیبۆردی سەر شاشە نایەت', 'پەنجە لە ناو خانەی نووسینەکە بدە. کیبۆرد تەنها بەم شێوەیە دێت، نەک لە کاتی سکانکردن یان کردنەوەی پەنجەرەیەک. ئەگەر هەر نەهات، ئایکۆنی کیبۆرد لە خوارەوەی شاشەی ویندۆز دابگرە.'],
            ['کاتی لاپتۆپ هەڵەیە', 'کاتی ویندۆز ڕاست بکەرەوە (Settings ← Time). کاتی هەڵە ڕاپۆرتەکان تێکدەدات.'],
            ['PINی بەڕێوەبەر لەبیر چووە', 'لە شاشەی چوونەژوورەوە «PINم لەبیر چووە» و کلیلی گەڕاندنەوە.'],
          ].map(([q, a]) => (
            <tr key={q}>
              <td style={{ width: 240 }}>
                <b>{q}</b>
              </td>
              <td class="muted">{a}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ),
  },
];

export function GuideScreen() {
  const topics = TOPICS.filter((t) => !t.manager || isManager.value);
  const [current, setCurrent] = useState(topics[0].id);
  const [video, setVideo] = useState(false);
  const topic = topics.find((t) => t.id === current) ?? topics[0];
  return (
    <div class="page">
      <div class="settings">
        <nav class="card set-menu" aria-label="بابەتەکانی ڕێنمایی">
          {topics.map((t) => (
            <button key={t.id} class={t.id === topic.id ? 'active' : ''} onClick={() => setCurrent(t.id)}>
              <t.icon size={19} /> {t.title}
            </button>
          ))}
          <button class="btn soft" style={{ marginTop: 8 }} onClick={() => setVideo(true)}>
            <PlayCircle size={19} /> ڤیدیۆی فێربوون
          </button>
        </nav>
        <section class="card set-section">
          <div class="set-head">
            <topic.icon size={24} color="var(--orange)" />
            <h3 class="grow" style={{ fontSize: 20 }}>
              {topic.title}
            </h3>
            <CircleHelp size={20} class="faint" />
          </div>
          <div class="set-body guide-body">{topic.body}</div>
        </section>
      </div>
      {video && <TrainingVideo onClose={() => setVideo(false)} />}
    </div>
  );
}

function TrainingVideo({ onClose }: { onClose: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <Dialog title="ڤیدیۆی فێربوونی فرۆشتن" icon={<PlayCircle size={22} color="var(--orange)" />} size="xwide" onClose={onClose} closeOnBackdrop>
      {failed ? (
        <div class="banner warn" style={{ borderRadius: 12 }}>
          ڤیدیۆکە بێ ئینتەرنێت ناکرێتەوە. کاتێک ئینتەرنێت هەبوو دووبارە هەوڵ بدەرەوە.
        </div>
      ) : (
        <video class="training-video" src="./guide/training.mp4" controls autoPlay playsInline preload="auto" onError={() => setFailed(true)} />
      )}
    </Dialog>
  );
}

