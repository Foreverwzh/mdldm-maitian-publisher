import { evaluate, setFiles, sleep, waitFor, focusSelectAll, typeLines, click } from '../cdp.js';

// TikTok Studio 网页版：上传视频 → 填写配文与话题 → 人工勾选「AI-generated content」与定时后点发布。
const FILE_INPUT = `(document.querySelector('input[type=file][accept*=video]') || document.querySelector('input[type=file]'))`;
const EDITOR = `(document.querySelector('.public-DraftEditor-content[contenteditable=true]') || document.querySelector('[data-e2e="caption-editor"] [contenteditable=true]') || document.querySelector('[contenteditable=true][role=combobox]') || document.querySelector('[contenteditable=true]'))`;

export default {
  id: 'tiktok',
  name: 'TikTok',
  url: 'https://www.tiktok.com/tiktokstudio/upload',
  ready: `!!(${FILE_INPUT})`,

  async fill(ctx) {
    const { tabId: T, p } = ctx;
    await setFiles(T, FILE_INPUT, [ctx.video]);
    ctx.log('视频开始上传');

    if (!await waitFor(T, `!!(${EDITOR})`, 45000)) throw new Error('上传后没有出现 TikTok 配文表单');
    await sleep(1500);

    // 清空 TikTok 默认填入的视频文件名，再写入完整配文与话题
    await click(T, EDITOR);
    await sleep(300);
    await focusSelectAll(T, EDITOR);
    await evaluate(T, `document.execCommand && document.execCommand('delete')`);
    await sleep(300);
    await typeLines(T, p.caption);
    await sleep(800);

    const got = await evaluate(T, `((${EDITOR})?.innerText || '').trim()`);
    ctx.log(`配文：${[...p.caption].length} 字（编辑器 ${[...got].length} 字）`);
    if (ctx.schedule) ctx.note(`请在页面勾选 Schedule 并设为 ${ctx.schedule.text}（注意核对页面时区）`);
    ctx.note('发布前请展开「Show more」勾选「AI-generated content」声明，核对封面后点击 Post');
  },

  uploadDone: `(()=>{const t=document.body.innerText||''; return !/Uploading|正在上传|上传中/i.test(t) && /Uploaded|已上传|Post|发布/i.test(t)})()`,

  links: {
    url: 'https://www.tiktok.com/tiktokstudio/content',
    ready: `document.readyState === 'complete' && /tiktok\\.com\\/tiktokstudio/.test(location.href)`,
    async collect(T, p) {
      const head = [...(p.caption || '').split('\n')[0].trim()].slice(0, 25).join('');
      if (!head) return null;
      await waitFor(T, `document.querySelectorAll('a[href*="/video/"]').length > 0`, 20000);
      const hit = await evaluate(T, `(()=>{const head=${JSON.stringify(head)};
        const rows=[...document.querySelectorAll('tr,[role=row],[data-tt*="post"]')];
        const row=rows.find(r=>(r.innerText||'').includes(head));
        if(!row) return null;
        const a=row.querySelector('a[href*="/video/"]');
        const txt=row.innerText||'';
        return { url: a ? a.href : '', scheduled: /Scheduled|定时/i.test(txt), text: txt.slice(0, 120) };})()`);
      if (!hit || !hit.url) return null;
      return { status: hit.scheduled ? '定时' : '已发布', url: hit.url };
    },
  },
};
