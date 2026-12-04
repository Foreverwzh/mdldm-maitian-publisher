import { evaluate, setFiles, sleep, waitFor, focusEnd, typeLines } from '../cdp.js';

// 兼容旧版 React Native Web（data-testid）与新版 xds / Base UI（[role=dialog] textarea / input[type=file]）
const BOX = `(document.querySelector('[data-testid=tweetTextarea_0]') || document.querySelector('[role=dialog] textarea'))`;
const FILE_INPUT = `(document.querySelector('input[data-testid=fileInput]') || document.querySelector('[role=dialog] input[type=file]'))`;
const PROFILE_LINK = `(document.querySelector('a[data-testid=AppTabBar_Profile_Link]') || [...document.querySelectorAll('nav a[href], header a[href]')].find(a => /^(个人资料|個人資料|Profile)$/i.test((a.getAttribute('aria-label') || a.innerText || '').trim())))`;

// 定时：旧版（5 个 select 下拉框）或新版 xds（日历弹窗 + 时间槽按钮 / input[type=time]）
async function schedule(ctx) {
  const T = ctx.tabId, s = ctx.schedule;
  const opened = await evaluate(T, `(()=>{
    const b = document.querySelector('[data-testid=scheduleOption]')
      || [...document.querySelectorAll('[role=dialog] button')].find(x => /预排期|預排期|排程|Schedule/i.test(x.getAttribute('aria-label') || ''));
    if (!b) return false;
    b.click();
    return true;
  })()`);
  if (!opened) { ctx.fail('找不到定时按钮'); return; }

  const mode = await waitFor(T, `(()=>{
    if (document.querySelectorAll('[role=dialog] select').length >= 5) return 'legacy';
    if ([...document.querySelectorAll('[role=dialog]')].some(d => d.querySelector('input[type=time]'))) return 'xds';
    return '';
  })()`, 15000);
  if (!mode) { ctx.fail('定时弹窗没打开'); return; }
  await sleep(500);

  if (mode === 'legacy') {
    await evaluate(T, `(()=>{const v=['${s.m}','${s.d}','${s.y}','${s.hh}','${s.mm}']; const ss=[...document.querySelectorAll('[role=dialog] select')].slice(0,5);
      const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;
      ss.forEach((el,i)=>{set.call(el,v[i]); el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}));}); return 1})()`);
    // 回读下拉框，没设上就报异常（2026-11-12 出现过小时/分钟没生效、停在默认时间）
    const vals = await evaluate(T, `[...document.querySelectorAll('[role=dialog] select')].slice(0,5).map(s=>s.value).join(',')`);
    // 按数字比：页面上分钟是「0」，期望值可能写成「00」（2026-11-12 第 37 期因此误报）
    const want = [s.m, s.d, s.y, s.hh, s.mm].map(Number).join(',');
    if (vals.split(',').map(Number).join(',') !== want) { ctx.fail(`定时下拉框没设上：页面 ${vals}，应为 ${want}`); return; }
    await sleep(500);
    await evaluate(T, `document.querySelector('[data-testid=scheduledConfirmationPrimaryAction]').click()`);
  } else {
    // 新版 xds：翻月 → 点目标日期 → 等时间槽刷新 → 点时间槽按钮（或填 input[type=time]）→ 点确认
    const monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const cnDay = `${s.y}年${s.m}月${s.d}日`;
    const enDayRe = `${monthsEn[s.m - 1]}\\s+${s.d},?\\s+${s.y}`;
    let clickedDay = false;
    for (let step = 0; step < 12; step++) {
      clickedDay = await evaluate(T, `(()=>{
        const sd = [...document.querySelectorAll('[role=dialog]')].find(d => d.querySelector('input[type=time]'));
        if (!sd) return false;
        const re = new RegExp(${JSON.stringify(cnDay)} + '|' + ${JSON.stringify(enDayRe)}, 'i');
        const b = [...sd.querySelectorAll('button')].find(x => !x.disabled && re.test(x.getAttribute('aria-label') || ''));
        if (b) { b.click(); return true; }
        const next = [...sd.querySelectorAll('button')].find(x => !x.disabled && /下个月|下個月|Next month/i.test(x.getAttribute('aria-label') || ''));
        if (next) next.click();
        return false;
      })()`);
      if (clickedDay) break;
      await sleep(350);
    }
    if (!clickedDay) { ctx.fail(`新版 X 定时弹窗里找不到目标日期：${cnDay}`); return; }
    await sleep(600);

    const hmShort = `${Number(s.hh)}:${String(s.mm).padStart(2, '0')}`;
    const pickedTime = await evaluate(T, `(()=>{
      const sd = [...document.querySelectorAll('[role=dialog]')].find(d => d.querySelector('input[type=time]'));
      if (!sd) return false;
      const targets = new Set([${JSON.stringify(hmShort)}, ${JSON.stringify(s.hm)}]);
      const slot = [...sd.querySelectorAll('button')].find(b => !b.disabled && targets.has((b.innerText || '').trim()));
      if (slot) { slot.click(); return 'slot'; }
      const ti = sd.querySelector('input[type=time]');
      if (!ti) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(ti, ${JSON.stringify(s.hm)});
      ti.dispatchEvent(new Event('input', { bubbles: true }));
      ti.dispatchEvent(new Event('change', { bubbles: true }));
      return 'input';
    })()`);
    if (!pickedTime) { ctx.fail(`新版 X 定时弹窗里设不上时间：${s.hm}`); return; }
    await sleep(400);
    const confirmed = await evaluate(T, `(()=>{
      const sd = [...document.querySelectorAll('[role=dialog]')].find(d => d.querySelector('input[type=time]'));
      const b = sd && [...sd.querySelectorAll('button')].find(x => !x.disabled && /^(安排表|Confirm|Schedule|确认|確認|确定|確定|排程)$/i.test((x.innerText || '').trim()));
      if (!b) return false;
      b.click();
      return true;
    })()`);
    if (!confirmed) { ctx.fail('新版 X 定时弹窗找不到确认按钮'); return; }
  }

  await sleep(1500);
  const got = await evaluate(T, `(()=>{
    const dlg = document.querySelector('[role=dialog]') || document.body;
    const hit = [...dlg.querySelectorAll('*')].find(e => e.childElementCount === 0 && /Will send on|将于|將於/.test(e.textContent || ''));
    return hit ? hit.textContent.trim() : '';
  })()`);
  const hmShort = `${Number(s.hh)}:${String(s.mm).padStart(2, '0')}`;
  if (got && (got.includes(s.hm) || got.includes(hmShort) || /Will send on/i.test(got))) ctx.log(`定时发布：${got}`);
  else ctx.fail(`定时没设上（页面显示：${got || '空'}，期望 ${s.text}），请在发帖框里手动设置`);
}

export default {
  id: 'x',
  name: 'X',
  url: 'https://x.com/compose/post',
  ready: `!!${BOX} && !!${FILE_INPUT}`,

  async fill(ctx) {
    const { tabId: T, p } = ctx;
    const isImg = ctx.mediaType === 'images' && Array.isArray(ctx.images) && ctx.images.length > 0;
    const isTextarea = await evaluate(T, `(()=>{const e=${BOX}; if(!e) return false; if(e.tagName==='TEXTAREA'){e.focus(); e.setSelectionRange(e.value.length,e.value.length); return true;} return false;})()`);
    if (!isTextarea) await focusEnd(T, BOX);
    await typeLines(T, p.text);
    ctx.log(`正文：${p.text.length} 字`);
    if (isImg) {
      const files = ctx.images.slice(0, 4);
      await setFiles(T, FILE_INPUT, files);
      ctx.log(`图片已添加：${files.length} 张`);
    } else {
      await setFiles(T, FILE_INPUT, [ctx.video]);
      ctx.log('视频开始上传');
    }
    await sleep(3000);
    if (ctx.schedule) await schedule(ctx);
    ctx.note('不要关掉发帖框，关掉会丢失');
  },

  uploadDone: `(()=>{const dlg=document.querySelector('[role=dialog]')||document.body;const t=dlg.innerText||'';return !/Uploading\\s*\\(\\d+%\\)|正在上传|上傳中|上传中/.test(t)})()`,

  // 发布后回传链接：先看主页有没有发出来，没有再看定时列表
  links: {
    url: 'https://x.com/home',
    ready: `!!${PROFILE_LINK}`,
    async collect(T, p) {
      const first = p.text.split('\n')[0].trim();
      const me = await evaluate(T, `(${PROFILE_LINK} || {}).href || ''`);
      if (!me) return null;
      await evaluate(T, `(location.href = ${JSON.stringify(me)}, 1)`);
      if (await waitFor(T, `document.querySelectorAll('article').length > 0`, 20000)) {
        await sleep(1500);
        const hit = await evaluate(T, `(()=>{
          const first = ${JSON.stringify(first)};
          const a = [...document.querySelectorAll('article')].find(a => {
            const tt = a.querySelector('[data-testid=tweetText]');
            const txt = ((tt ? tt.innerText : a.innerText) || '').trim();
            return tt ? txt.startsWith(first) : txt.includes(first);
          });
          if (!a) return null;
          const t = a.querySelector('time');
          const link = (t && t.parentElement && t.parentElement.href)
            || ([...a.querySelectorAll('a[href*="/status/"]')].find(x => /\\/status\\/\\d+$/.test(x.pathname)) || {}).href
            || '';
          let dt = t && t.getAttribute('datetime');
          if (!dt) {
            const m = a.innerHTML.match(/"timestamp":(\\d{10,13})/);
            if (m) dt = new Date(Number(m[1])).toISOString();
          }
          return { url: link, time: dt || '' };
        })()`);
        if (hit && hit.url) return { status: '已发布', url: hit.url, time: hit.time };
      }
      await evaluate(T, `(location.href = 'https://x.com/compose/post/unsent/scheduled', 1)`);
      if (!await waitFor(T, `[...document.querySelectorAll('[role=dialog]')].some(d=>/Scheduled|定时|预排期|預排期/.test(d.innerText))`, 20000)) return null;
      await sleep(1500);
      const s = await evaluate(T, `(()=>{
        const first = ${JSON.stringify(first)};
        const d = [...document.querySelectorAll('[role=dialog]')].map(d => d.innerText).find(t => t.includes(first));
        if (!d) return null;
        const re = /Will send on ([^\\n]+)|(?:将于|將於)\\s*([^\\n]+?)\\s*(?:发送|發送)/g;
        const idx = d.indexOf(first);
        const before = [...d.slice(0, idx).matchAll(re)].at(-1);
        const m = before || [...d.matchAll(re)][0];
        return m ? (m[1] || m[2] || '').trim() : '';
      })()`);
      if (s === null) return null;
      return { status: '定时', url: '', time: s, note: '发出后再回填一次就能拿到链接' };
    },
  },
};
