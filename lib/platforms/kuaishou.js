import { evaluate, setFiles, sleep, waitFor, focusEnd, typeLines, insertText, pressKey, click } from '../cdp.js';

// 快手创作者中心网页版：上传视频 → 填写标题/描述与话题 → 人工勾选原创/AI声明后点发布。
const FILE_INPUT = `(document.querySelector('input[type=file][accept*=video]') || document.querySelector('input[type=file]'))`;
const EDITOR = `(document.querySelector('#work-description-edit[contenteditable=true]') || document.querySelector('[contenteditable=true][placeholder*="描述"], [contenteditable=true][placeholder*="作品"]') || document.querySelector('[contenteditable=true]') || document.querySelector('textarea'))`;

export default {
  id: 'kuaishou',
  name: '快手',
  url: 'https://cp.kuaishou.com/article/publish/video',
  ready: `!!(${FILE_INPUT})`,

  async fill(ctx) {
    const { tabId: T, p } = ctx;
    await setFiles(T, FILE_INPUT, [ctx.video]);
    ctx.log('视频开始上传');

    if (!await waitFor(T, `!!(${EDITOR})`, 45000)) throw new Error('上传后没有出现快手作品表单');
    await sleep(1500);

    const text = [p.title, p.body].filter(Boolean).join('\n');
    await click(T, EDITOR);
    await sleep(300);
    await focusEnd(T, EDITOR);
    await typeLines(T, text);
    if (p.topics && p.topics.length) {
      await pressKey(T, 'Enter');
      for (const t of p.topics) {
        await insertText(T, `#${t} `);
        await sleep(400);
      }
      ctx.log(`话题：${p.topics.join('、')}`);
    }
    ctx.log(`描述：${[...text].length} 字`);
    if (ctx.schedule) ctx.note(`请在页面设置定时发布：${ctx.schedule.text}`);
    ctx.note('请核对封面并勾选原创 / AI 生成声明后点击发布');
  },

  uploadDone: `!document.body.innerText.includes('上传中')`,

  links: {
    url: 'https://cp.kuaishou.com/article/manage/video',
    ready: `location.hostname === 'cp.kuaishou.com' && document.readyState === 'complete'`,
    async collect(T, p) {
      const key = (p.title || '').trim();
      if (!key) return null;
      await sleep(2500);
      const hit = await evaluate(T, `(()=>{const k=${JSON.stringify(key)};
        const a=[...document.querySelectorAll('a[href*="short-video"],a[href*="photo"]')].find(el=>{
          const card=el.closest('article,[class*=card],tr,li')||el.parentElement;
          return card && (card.innerText||'').includes(k);
        });
        if(!a) return null;
        const txt=(a.closest('article,[class*=card],tr,li')||a).innerText||'';
        return { url: a.href, scheduled: /定时/.test(txt), review: /审核/.test(txt) };})()`);
      if (!hit) return null;
      return { status: hit.scheduled ? '定时' : hit.review ? '审核中' : '已发布', url: hit.url };
    },
  },
};
