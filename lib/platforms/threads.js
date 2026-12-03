import { evaluate, setFiles, sleep, waitFor, typeLines, insertText, pressKey, click } from '../cdp.js';

// Threads 网页版：支持视频（≤5 分钟）与多图轮播（≤10 张）；单条 ≤500 字，最多 1 个话题。
// 网页定时麦田不自动点，有定时会在发帖窗口里提醒人工在「…」菜单里设置。
const L = (...t) => t;
const CREATE_BTN = `(()=>{
  const labels = ${JSON.stringify(L('创建', '建立', 'Create', '发帖', '發帖', 'Post'))};
  const svg = [...document.querySelectorAll('svg[aria-label]')].find(s => labels.includes(s.getAttribute('aria-label')) && s.getClientRects().length);
  if (svg) return svg.closest('a,button,[role=button]') || svg;
  return [...document.querySelectorAll('a,button,[role=button]')].find(e => e.getClientRects().length && /^(发布|發佈|发帖|發帖|Post|有什么新鲜事|有什麼新鮮事|What's new)/i.test((e.innerText || e.getAttribute('aria-label') || '').trim())) || null;
})()`;

const DLG = `[...document.querySelectorAll('div[role=dialog]')].filter(d => d.querySelector('[contenteditable=true]')).at(-1)`;
const EDITOR = `((${DLG})?.querySelector('[contenteditable=true]') || null)`;
const FILE_INPUT = `((${DLG})?.querySelector('input[type=file]') || document.querySelector('input[type=file]'))`;
const TOPIC_INPUT = `((${DLG})?.querySelector('input[placeholder*="话题"], input[placeholder*="話題"], input[placeholder*="主题"], input[placeholder*="topic" i]') || null)`;
const PROFILE = `(()=>{const a=[...document.querySelectorAll('a[href^="/@"]')].find(a=>/个人主页|個人檔案|Profile/i.test((a.getAttribute('aria-label')||'')+a.innerText)||a.getBoundingClientRect().x<120);return a?a.getAttribute('href').split('/').slice(0,2).join('/'):null})()`;

export default {
  id: 'threads',
  name: 'Threads',
  url: 'https://www.threads.com/',
  ready: `!!(${CREATE_BTN})`,

  async fill(ctx) {
    const { tabId: T, p } = ctx;
    const isImg = ctx.mediaType === 'images' && Array.isArray(ctx.images) && ctx.images.length > 0;

    if (!await evaluate(T, `!!(${EDITOR})`)) {
      if (!await click(T, CREATE_BTN)) throw new Error('找不到 Threads 发帖入口按钮');
      if (!await waitFor(T, `!!(${EDITOR})`, 15000)) throw new Error('Threads 发帖对话框没有打开');
    }
    await sleep(600);

    if (p.topic) {
      const hasTopic = await evaluate(T, `!!(${TOPIC_INPUT})`);
      if (hasTopic) {
        await click(T, TOPIC_INPUT);
        await sleep(300);
        await insertText(T, p.topic);
        await sleep(600);
        await pressKey(T, 'Enter');
        await sleep(400);
        ctx.log(`话题：#${p.topic}`);
      } else {
        ctx.note(`未找到 Threads 话题输入框，请手动添加话题：${p.topic}`);
      }
    }

    await click(T, EDITOR);
    await sleep(300);
    await typeLines(T, p.text);
    await sleep(500);

    if (!await waitFor(T, `!!(${FILE_INPUT})`, 8000)) throw new Error('Threads 发帖框里找不到媒体上传输入框');
    if (isImg) {
      const files = ctx.images.slice(0, 10);
      await setFiles(T, FILE_INPUT, files);
      ctx.log(`图集已添加：${files.length} 张`);
    } else {
      await setFiles(T, FILE_INPUT, [ctx.video]);
      ctx.log('视频已添加');
    }

    const okMedia = await waitFor(T, `!!((${DLG})?.querySelector(${JSON.stringify(isImg ? 'img' : 'video')}))`, 30000);
    if (!okMedia) ctx.note('还没检测到媒体预览，请确认上传是否成功');

    const got = await evaluate(T, `((${EDITOR})?.innerText || '').trim()`);
    ctx.log(`正文：${[...p.text].length} 字（页面 ${[...got].length} 字）`);
    if (ctx.schedule) ctx.note(`Threads 网页定时不自动设置，请在发帖窗口「…」菜单里手动设为 ${ctx.schedule.text}`);
    else ctx.note('请核对内容与媒体预览后点击「发布 / Post」');
  },

  links: {
    url: 'https://www.threads.com/',
    ready: `!!(${PROFILE})`,
    async collect(T, p) {
      const me = await evaluate(T, PROFILE);
      if (!me) return null;
      const head = [...p.text.split('\n')[0].trim()].slice(0, 30).join('');
      await evaluate(T, `(location.href=${JSON.stringify(me)},1)`);
      await sleep(2500);
      for (let i = 0; i < 6; i++) {
        const href = await evaluate(T, `(()=>{const head=${JSON.stringify(head)}.replace(/\\s+/g,'');
          for(const a of document.querySelectorAll('a[href*="/post/"]')){ if(!a.querySelector('time')) continue;
            let c=a; for(let k=0;k<10&&c;k++){ c=c.parentElement; if(c&&c.innerText&&c.innerText.replace(/\\s+/g,'').includes(head)) return a.getAttribute('href').split('?')[0]; if(c&&c.querySelectorAll('a[href*="/post/"] time').length>1) break; } }
          return null})()`);
        if (href) return { status: '已发布', url: `https://www.threads.com${href}` };
        await sleep(2000);
      }
      return null;
    },
  },
};
