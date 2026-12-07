#!/usr/bin/env node
'use strict';
// 产物自检。用法：node check.js <地图目录>
// 从生成的 HTML 里取回数据，确认它能独立打开，并且每个行号都和基线 commit 对得上。
// build.js 已经在生成前校验过内容源；这里检查的是「真正发出去的那个文件」，两者都过才算完成。
const fs = require('node:fs');
const path = require('node:path');
const { openRepo } = require('./build.js');

const PLACEHOLDERS = ['__TITLE__', '__BRAND__', '__DATA__', '/*__CSS__*/', '/*__ENGINE__*/', '/*__APP__*/'];

// 页面里所有代码条目：功能的、业务域的、定时任务的、WebSocket 的、须知里的
function collectCode(data) {
  const all = [];
  const add = (list) => { if (Array.isArray(list)) all.push(...list); };
  for (const tab of data.tabs) {
    (tab.features || []).forEach((f) => add(f.code));
    (tab.domains || []).forEach((d) => add(d.code));
    (tab.timers || []).forEach((t) => add(t.code));
    add(tab.socketCode);
    (tab.sections || []).forEach((s) => (s.items || []).forEach((item) => add(item.code && [].concat(item.code))));
  }
  // 正常的产物里不会有；万一手改过，自检自己不能崩
  return all.filter((c) => c && typeof c === 'object');
}

function main() {
  const dir = path.resolve(process.argv[2] || '.');
  const configFile = path.join(dir, 'config.js');
  if (!fs.existsSync(configFile)) {
    console.error(`找不到 ${configFile}`);
    console.error('用法：node check.js <地图目录>');
    return 2;
  }
  let config;
  try { config = require(configFile); }
  catch (e) { console.error(`${configFile} 加载失败：\n${e.message}`); return 2; }
  const file = path.resolve(dir, config && typeof config.output === 'string' && config.output ? config.output : '功能地图.html');
  if (!fs.existsSync(file)) {
    console.error(`找不到产物 ${file}，先运行 build.js`);
    return 2;
  }
  const html = fs.readFileSync(file, 'utf8');
  const errors = [];
  const shown = path.relative(process.cwd(), file);
  const report = { file: shown.startsWith('..') ? file : shown, kb: Math.round(Buffer.byteLength(html) / 1024) };

  let data = null;
  const block = html.match(/<script>const DATA = ([\s\S]*?);<\/script>/);
  if (!block) errors.push('页面里找不到数据段（const DATA = …），产物可能不是 build.js 生成的');
  else {
    try {
      data = JSON.parse(block[1]);
    } catch (e) {
      errors.push('页面里的数据无法解析：' + e.message);
    }
  }
  // 数据段、标题、左上角的项目名都是作者写的文字：里面写到 <img …>、@import、__TITLE__ 只是文字，渲染时会被转义，
  // 会发起请求、占着模板位置的只有其余部分，所以只扫它。标题和项目名只剔除「和数据里一致」的那两处：
  // 标题位置上留着没替换的占位符、项目名里被塞进了标签，都不是作者的文字，照旧要查
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let shell = block ? html.slice(0, block.index) + html.slice(block.index + block[0].length) : html;
  if (data) shell = shell.replace('<title>' + esc(data.title) + '</title>', '').replace('<span class="brand-main">' + esc(data.brand) + '</span>', '');

  for (const mark of PLACEHOLDERS) if (shell.includes(mark)) errors.push('模板占位符没有被替换：' + mark);
  const external = (shell.match(/<(?:link|script src|img|iframe)\b[^>]*>|@import|url\(\s*['"]?https?:/g) || []).length;
  if (external) errors.push(`页面引用了 ${external} 处外部资源，双击打开或离线时会缺失`);
  report.externalRefs = external;
  if (data) {
    const all = collectCode(data);
    report.codeEntries = all.length;
    report.withoutAnchor = all.filter((c) => !c.anchor).length;
    report.tabs = data.tabs.map((t) => (t.kind === 'notes' ? `${t.name}：${t.sections.length} 个段落`
      : t.kind === 'backend' ? `${t.name}：${t.domains.length} 个业务域 / ${t.timers.length} 个定时任务 / ${t.sockets.length} 个 WebSocket`
        : t.kind === 'flows' ? `${t.name}：${t.flows.length} 条流程`
          : `${t.name}：${t.features.length} 项功能`));
    report.baseline = Object.entries(data.repos).map(([key, r]) => `${key}=${r.short}/${r.branch}`);
    report.linkHosts = [...new Set(html.match(/https?:\/\/[A-Za-z0-9.-]+/g) || [])];

    // 逐条回到基线 commit 核对：文件在、行号没越界、带 anchor 的那一行确实包含 anchor。
    // 每个仓库先确认一次「目录能跑 git、config.js 里的 commit 在克隆里」：读不了时报真实原因，
    // 不然每条命令都失败，报出来的是一串「找不到文件」，会把人引去查路径
    const cache = new Map();
    const gits = new Map();
    let wrong = 0;
    let checked = 0;
    for (const c of all) {
      const r = config.repos[c.repo];
      if (!r) { errors.push(`代码条目引用了未配置的仓库：${c.repo}（${c.path}）`); continue; }
      if (!gits.has(c.repo)) {
        gits.set(c.repo, null);
        if (typeof r.dir !== 'string' || !r.dir) errors.push(`仓库没有配置 dir：${c.repo}（config.js 的 repos.${c.repo}.dir 要写本地克隆的目录）`);
        else {
          try {
            const git = openRepo(path.resolve(dir, r.dir));
            if (git(['cat-file', '-e', `${r.sha}^{commit}`]) == null) errors.push(`基线里没有 commit：${c.repo} ${r.sha}（config.js 里的 sha 与本地克隆对不上，先 git fetch）`);
            else gits.set(c.repo, git);
          } catch (e) {
            errors.push(`仓库目录读不了：${c.repo}（${e.message}）`);
          }
        }
      }
      const git = gits.get(c.repo);
      if (!git) continue;
      const key = c.repo + ':' + c.path;
      if (!cache.has(key)) {
        const text = git(['show', `${r.sha}:${c.path}`]);
        cache.set(key, text == null ? null : text.split('\n'));
      }
      const lines = cache.get(key);
      if (!lines) { errors.push(`基线里找不到文件：${c.repo}:${c.path}`); continue; }
      checked += 1;
      if (c.line < 1 || c.line > lines.length || (c.anchor && !lines[c.line - 1].includes(c.anchor))) wrong += 1;
    }
    report.lineCheck = { checked, wrong };
    if (wrong) errors.push(`${wrong} 个代码条目的行号与基线 commit 对不上`);
  }

  console.log(JSON.stringify(report, null, 2));
  if (errors.length) {
    console.error(`自检失败，共 ${errors.length} 处：`);
    errors.forEach((e) => console.error('  - ' + e));
    return 1;
  }
  console.log('自检通过');
  return 0;
}

if (require.main === module) process.exit(main());
