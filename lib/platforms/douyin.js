import { evaluate, setFiles, sleep, waitFor, insertText, focusEnd, typeLines, pressKey, click, fire, byText, firstByText } from '../cdp.js';
import { pickTopics, checkTitle } from './common.js';

const TITLE = `document.querySelector('input[placeholder="填写作品标题，为作品获得更多流量"]')`;
const EDITOR = `document.querySelector('.editor-kit-container[contenteditable=true]')`;
// 封面弹窗里「上传封面」那个输入框（同一弹窗里还有「生成参考图」的输入框，别传错）
const COVER_INPUT = `[...document.querySelectorAll('input.semi-upload-hidden-input')].find(i=>{let p=i;for(let k=0;k<4;k++)p=p.parentElement;return p.innerText.includes('上传封面')})`;

// 自主声明：打开弹窗 → 选「内容由AI生成」→ 点「确认添加」
async function aiDisclosure(ctx) {
  const T = ctx.tabId;
  const SEC = `[...document.querySelectorAll('section')].find(s=>(s.innerText||'').includes('自主声明')&&s.querySelector('[class*=selectBox]'))`;
  const TRIGGER = `(${SEC}?.querySelector('[class*=selectBox]') || [...document.querySelectorAll('[class*=selectBox]')].find(e=>(e.innerText||'').includes('声明')))`;
  const cur = await evaluate(T, `(${TRIGGER}?.innerText || '').trim()`).catch(() => '');
  if (cur.includes('AI生成')) { ctx.log(`自主声明：${cur}`); return; }
  const found = await evaluate(T, `(()=>{const s=${SEC}||${TRIGGER}; if(!s) return false; s.scrollIntoView({block:'center'}); return true})()`);
  if (!found) { ctx.note('找不到「自主声明」入口，请手动选择「内容由AI生成」'); return; }
  await sleep(300);
  // 抖音 React onClick 绑在外层 section 上，fire() 在后台标签页可直接拉起弹窗
  await fire(T, `(${SEC} || ${TRIGGER})`);
  const OPT = `[...document.querySelectorAll('*')].filter(e=>e.childElementCount===0&&(e.textContent||'').trim()==='内容由AI生成'&&e.getClientRects().length).at(-1)`;
  if (!await waitFor(T, `!!${OPT}`, 4000)) {
    await click(T, TRIGGER);
    if (!await waitFor(T, `!!${OPT}`, 4000)) { ctx.note('「自主声明」弹窗未打开，请手动选择「内容由AI生成」'); return; }
  }
  await sleep(400);
  if (!await click(T, OPT)) await evaluate(T, `${OPT}?.click()`);
  await sleep(500);
  const CONFIRM = `(${byText('确认添加')}) || (${byText('确定')})`;
  if (!await click(T, CONFIRM)) await evaluate(T, `${CONFIRM}?.click()`);
  await sleep(600);
  const got = await evaluate(T, `(${TRIGGER}?.innerText || '').trim()`).catch(() => '');
  if (got.includes('AI生成')) ctx.log(`自主声明：${got}`);
  else ctx.note(`未自动选中「内容由AI生成」（当前「${got || '空'}」），请手动核对自主声明`);
}

// 定时发布：选「定时发布」，在日期框里直接输入「2026-11-05 18:00」，Esc 收起日历
async function schedule(ctx) {
  const T = ctx.tabId, s = ctx.schedule;
  const IN = `document.querySelector('[class*=schedule-part] input.semi-input')`;
  const ok = await evaluate(T, `(()=>{const l=[...document.querySelectorAll('[class*=schedule-part] label')].find(l=>l.textContent.includes('定时发布')); if(!l) return false; l.click(); return true})()`);
  if (!ok || !await waitFor(T, `!!${IN}`, 5000)) { ctx.fail('找不到定时发布的选项'); return; }
  await evaluate(T, `(()=>{const i=${IN}; i.focus(); i.select(); return 1})()`);
  await insertText(T, s.text); await sleep(500);
  await pressKey(T, 'Enter'); await sleep(400);
  await pressKey(T, 'Escape'); await sleep(400);
  await evaluate(T, `${IN}.blur()`); await sleep(400);
  const got = await evaluate(T, `${IN}.value`);
  if (got === s.text) ctx.log(`定时发布：${got}`);
  else ctx.fail(`定时没设对：页面上是「${got}」，应该是「${s.text}」`);
}

export default {
  id: 'douyin',
  name: '抖音',
  url: 'https://creator.douyin.com/creator-micro/content/upload',
  ready: `!!document.querySelector('input[type=file]')`,
  imageUrl: 'https://creator.douyin.com/creator-micro/content/upload?default-tab=3',
  imageReady: `!!document.querySelector('input[type=file]')`,

  async fill(ctx) {
    const { tabId: T, p } = ctx;
    const isImg = ctx.mediaType === 'images' && Array.isArray(ctx.images) && ctx.images.length > 0;
    if (isImg) {
      const files = ctx.images.slice(0, 35);
      const IMG_IN = `(document.querySelector('input[type=file][accept*=image]') || document.querySelector('input[type=file]'))`;
      await setFiles(T, IMG_IN, files);
      ctx.log(`图文已选：${files.length} 张`);
    } else {
      await setFiles(T, `document.querySelector('input[type=file]')`, [ctx.video]);
      ctx.log('视频开始上传');
    }
    if (!await waitFor(T, `!!${TITLE} || !!${EDITOR}`, 30000)) throw new Error('上传后没有出现作品表单');
    await sleep(1500);

    if (await evaluate(T, `!!${TITLE}`)) {
      await evaluate(T, `${TITLE}.focus()`);
      await insertText(T, p.title);
      await sleep(300);
      await checkTitle(ctx, `${TITLE}.value`, p.title);
    }

    await focusEnd(T, EDITOR);
    await typeLines(T, p.body);
    if (p.topics && p.topics.length) {
      await pressKey(T, 'Enter');
      // 联想下拉里每一项是 [class*=tag-hash]；外层 item-container 包着全部项，不能点它
      const picked = await pickTopics(ctx, p.topics, `[...document.querySelectorAll('[class*=mention-suggest] [class*=tag-hash]')]`, { realClick: true });
      ctx.log(`话题：${picked.join('、') || '无'}`);
    }
    ctx.log(`简介：${p.body.length} 字`);

    // 封面：仅视频模式设置横 4:3 / 竖 3:4
    if (!isImg) {
      const h = ctx.cover('4x3'), v = ctx.cover('3x4');
      if (h || v) {
        if (!await click(T, firstByText('选择封面'))) throw new Error('找不到「选择封面」');
        if (!await waitFor(T, `!!${COVER_INPUT}`, 15000)) throw new Error('封面弹窗没有打开');
        await sleep(1500);
        if (h) { await setFiles(T, COVER_INPUT, [h]); await sleep(3000); ctx.log('横封面：4:3'); }
        if (v) {
          await click(T, firstByText('设置竖封面')); await sleep(2000);
          await setFiles(T, COVER_INPUT, [v]); await sleep(3000); ctx.log('竖封面：3:4');
        }
        if (!await click(T, byText('完成'))) throw new Error('封面弹窗里找不到「完成」');
        await sleep(2000);
      }
    } else {
      ctx.note(ctx.aiDisclosure ? '抖音图文已填好，可按需选择配乐并核对「内容由AI生成」声明后点发布' : '抖音图文已填好，可按需选择配乐并勾选「AI 生成内容声明」后点发布');
    }
    if (ctx.aiDisclosure) await aiDisclosure(ctx);
    if (ctx.schedule) await schedule(ctx);
  },

  uploadDone: `!document.body.innerText.includes('上传过程中')`,

  // 发布后回传链接：作品管理页的 React 数据里有作品 ID 和发布时间
  links: {
    url: 'https://creator.douyin.com/creator-micro/content/manage',
    ready: `document.querySelectorAll('[class*=video-card-info],[class*=video-card-v2],[class*=creator-work-card-]').length > 0`,
    async collect(T, p) {
      const a = await evaluate(T, `(()=>{const out=[];
        for (const c of document.querySelectorAll('[class*=video-card-info],[class*=video-card-v2],[class*=creator-work-card-]')) {
          const k=Object.keys(c).find(k=>k.startsWith('__reactFiber')); let f=c[k];
          for (let i=0;i<25&&f;i++,f=f.return){ const pr=f.memoizedProps; if(!pr) continue;
            const v=Object.values(pr).find(v=>v&&typeof v==='object'&&v.aweme_id&&v.desc!==undefined);
            if(v){ out.push({id:v.aweme_id, title:v.item_title||'', desc:v.desc||'', t:v.publish_time||v.create_time, review:!!(v.status&&v.status.in_reviewing)}); break; } } }
        return out.find(x=>x.title===${JSON.stringify(p.title)} || x.desc.startsWith(${JSON.stringify(p.title)}))||null})()`);
      if (!a) return null;
      const sched = a.t * 1000 > Date.now();
      return { status: sched ? '定时' : a.review ? '审核中' : '已发布', url: `https://www.douyin.com/video/${a.id}`, time: a.t * 1000 };
    },
  },
};
