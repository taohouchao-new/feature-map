'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { runSmoke } = require('../scripts/smoke.js');
const { render } = require('../scripts/build.js');
const lib = require('../scripts/lib.js');
const data = require('./fixtures/data.js');

const ROOT = path.join(__dirname, '..');
const html = render(data);

test('冒烟：完好的产物通过，并报告每个页签的条目数', () => {
  const { problems, report } = runSmoke(html);
  assert.deepEqual(problems, []);
  assert.equal(report.features, 4);
  assert.equal(report.domains, 2);
  assert.equal(report.flows, 1);
  // 总览的段落：阅读顺序、架构图、各端、访问方式、使用说明
  assert.deepEqual(report.tabs, ['总览：5 个段落', '管理后台：2 项功能', '小程序：2 项功能', '后端：2 个业务域', '接手须知：6 个段落', '业务流程：1 条流程']);
});

test('冒烟：流程没渲染出来、深链接没把流程展开时会被发现', () => {
  const dropped = runSmoke(html.replace("vis.flows.map((w) => flowHtml(w, state)).join('')", "''"));
  assert.ok(dropped.problems.some((p) => /页签「业务流程」的条目数对不上：数据里 1 条，页面上渲染出 0 条/.test(p)), JSON.stringify(dropped.problems));
  const shut = runSmoke(html.replace("focus: 'w-' + w.id, open: next.open.add(w.id)", "focus: 'w-' + w.id"));
  assert.ok(shut.problems.some((p) => /深链接 #w\/user-flow 没有打开并展开目标流程/.test(p)), JSON.stringify(shut.problems));
  // 步骤指向的功能链接要落到功能所在的页签
  const misplaced = runSmoke(html.replace("tab: w.tab, q: '', status: 'all'", "tab: 'app', q: '', status: 'all'"));
  assert.ok(misplaced.problems.some((p) => /链接 #w\/user-flow 没有落到对应的页签（应在「flows」/.test(p)), JSON.stringify(misplaced.problems));
});

test('冒烟：粘合层与引擎对接不上时，报告启动失败而不是抛错', () => {
  const broken = html.replace('root.FeatureMapEngine = createEngine;', 'root.FeatureMapEngine = { createEngine };');
  const { problems } = runSmoke(broken);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /页面脚本启动失败/);
});

test('冒烟：目录链接指向不存在的元素时会被发现', () => {
  const { problems } = runSmoke(html.replace("link('guide', 'o-guide', L.guideTitle)", "link('guide', 'o-nope', L.guideTitle)"));
  assert.ok(problems.some((p) => /目录链接指向了不存在的元素 #o-nope/.test(p)), JSON.stringify(problems));
  assert.ok(problems.some((p) => /链接 #overview\/guide 找不到要定位到的段落/.test(p)), JSON.stringify(problems));
});

test('冒烟：搜索计数与列表不一致时会被发现（回归：列表已为 0，计数仍显示筛选前的数字）', () => {
  const { problems } = runSmoke(html.replace('el.textContent = E.searchCountText(n);', 'el.textContent = E.searchCountText(n + 1);'));
  assert.ok(problems.some((p) => /计数显示/.test(p) && /列表里实际/.test(p)), JSON.stringify(problems));
});

test('冒烟：状态筛选被带到下一页时会被发现（回归：下一页整页空白且无提示）', () => {
  const { problems } = runSmoke(html.replace("return { ...next, tab: parts[0], status: 'all',", 'return { ...next, tab: parts[0], status: next.status,'));
  assert.ok(problems.some((p) => /筛选被带到了下一页/.test(p)), JSON.stringify(problems));
});

test('冒烟：后端页签按状态筛选连定时任务一起藏起来时会被发现（回归）', () => {
  const { problems } = runSmoke(html.replace('vis.timers.map((t) =>', '(state.status === \'all\' ? vis.timers : []).map((t) =>'));
  assert.ok(problems.some((p) => /定时任务或 WebSocket 部分跟着变了/.test(p)), JSON.stringify(problems));
});

test('冒烟：渲染结果里出现 undefined 时会被发现（回归：段落标题后面跟着「undefined 个」）', () => {
  const { problems } = runSmoke(html.replace("(n == null ? '' : '<span class=\"n\">'", "(n == null ? 'undefined 个' : '<span class=\"n\">'"));
  assert.ok(problems.some((p) => /出现了 undefined/.test(p)), JSON.stringify(problems));
});

test('冒烟：复制按钮点了没反应时会被发现（有 Clipboard API、没有、写入被拒绝三种情况都查）', () => {
  const trouble = (from, to) => runSmoke(html.replace(from, to)).problems.filter((p) => /复制/.test(p));
  assert.ok(trouble('if (copy) { copyText(copy.dataset.copy); return; }', '').length, '点击处理被拿掉时应报出来');
  assert.ok(trouble("document.execCommand('copy')", 'false').length, '退回 execCommand 后复制失败时应报出来');
  assert.ok(trouble('navigator.clipboard.writeText(text).then(ok, fallback)', 'navigator.clipboard.writeText(text).then(ok, null)').length, 'Clipboard API 写成功后没反应时应报出来');
  assert.ok(trouble('navigator.clipboard.writeText(text).then(ok, fallback)', 'navigator.clipboard.writeText(text).then(ok)').length, '写入被拒绝后没有退回 execCommand 时应报出来');
  assert.ok(trouble('data-copy="\' + esc(c.path)', 'data-copy-x="\' + esc(c.path)').length, '引擎不再输出 data-copy 时应报出来');
  assert.ok(runSmoke(html.replace('copyText(copy.dataset.copy);', 'copyText(nope);')).problems.some((p) => /页面脚本处理 click 事件时抛错/.test(p)), '事件处理里抛了异常时应报出来，而不是让冒烟自己崩掉');
});

test('冒烟：点标题、按 Enter 不能展开或收起时会被发现', () => {
  const trouble = (from, to) => runSmoke(html.replace(from, to)).problems.filter((p) => /展开|收起/.test(p));
  assert.ok(trouble('if (head) toggle(head.parentElement);', '').length, '点击标题的切换被拿掉时应报出来');
  assert.ok(trouble("if (head) { e.preventDefault(); toggle(head.parentElement); }", '').length, '按 Enter 的切换被拿掉时应报出来');
});

test('冒烟：只有须知页签、或后端页签没有条目时不误报（回归：搜不到东西时计数显示空白、空页签被当成渲染失败）', () => {
  const io = { readFile: () => null, listFiles: () => [], commitExists: () => true, exists: () => true };
  const page = (tabs, sources) => render(lib.assemble({ title: '示例', repos: {}, tabs }, sources, io, '/map').data);
  const notes = page([{ id: 'notes', name: '须知', kind: 'notes', source: './n.js' }], { notes: { securityNote: '安全问题单独登记' } });
  assert.deepEqual(runSmoke(notes).problems, []);
  const backend = page([{ id: 'api', name: '后端', kind: 'backend', source: './a.js' }], { api: { domains: [], timers: [], sockets: [] } });
  assert.deepEqual(runSmoke(backend).problems, []);
  // 数据里有条目、页面上却少了，仍然要报
  const dropped = runSmoke(html.replace("vis.domains.map((d) => domainHtml(d, tab)).join('')", "''"));
  assert.ok(dropped.problems.some((p) => /页签「后端」的条目数对不上：数据里 4 条，页面上渲染出 2 条/.test(p)), JSON.stringify(dropped.problems));
});

test('样式：几条防溢出的规则没有被改掉（都是在真实浏览器的窄屏下踩出来的）', () => {
  const css = fs.readFileSync(path.join(ROOT, 'assets', 'style.css'), 'utf8');
  const rule = (selector) => { const m = css.match(new RegExp('(^|\\n)' + selector + '\\s*\\{([^}]*)\\}')); return m ? m[2] : ''; };
  // 「相关」里的业务域小标签也带 .dom 类，不带 article 的规则会把它撑成大圆角块
  assert.equal(/(^|\n)\.dom(\s*\{|\.is-muted)/.test(css), false, '不要写不带 article 的 .dom 规则');
  // 控制器链接之间没有空格，按行内元素排会被当成一个不可断的长词
  assert.match(rule('article\\.dom \\.path'), /display:\s*inline-block/, '控制器链接要保持行内块');
  // 正文里连着写的一串路径（/a、/b、/c）是不可断的，手机宽度下会把页面撑宽
  assert.match(rule('body'), /overflow-wrap:\s*anywhere/, '正文要允许在放不下的片段内部断行');
  // 端名和它的功能标签要占满一行，换行时才不会分家
  assert.match(rule('\\.rel-end'), /flex:\s*1 1 100%/, '每个端的端名与标签要包成占满一行的一组');
  // 流程步骤里的功能标签：正文允许在任何字符处断行，标签不禁止的话会被从中间拆到两行（真实浏览器里踩到）
  assert.match(rule('\\.flow-steps \\.rel-chip'), /white-space:\s*nowrap/, '流程步骤里的功能标签不能在中间断行');
});

test('冒烟：命令行入口能跑，找不到目录时给出用法提示', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-map-smoke-'));
  fs.writeFileSync(path.join(dir, 'config.js'), "module.exports = { output: '功能地图.html' };\n");
  fs.writeFileSync(path.join(dir, '功能地图.html'), html);
  const run = (d) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'smoke.js'), d], { encoding: 'utf8' });
  const ok = run(dir);
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(ok.stdout.includes('冒烟通过'));
  const none = run(os.tmpdir());
  assert.equal(none.status, 2);
  assert.ok(none.stderr.includes('用法：node smoke.js <地图目录>'));
});

// ---------- 以下各条对应复审里复现过的问题 ----------

test('冒烟：内容里写到 undefined、null、[object Object] 这些词时不算问题（回归：合法文案被当成渲染出错）', () => {
  const io = { readFile: () => null, listFiles: () => [], commitExists: () => true, exists: () => true };
  const page = (sources) => render(lib.assemble({ title: '示例', repos: {}, tabs: [{ id: 'web', name: '前端', kind: 'features', source: './web.js' }] }, { web: sources }, io, '/map').data);
  const feature = (name, desc) => ({ features: [{ id: 'a', group: 'g', name, desc, steps: [], effect: 'e', code: [] }] });
  const texts = [['undefined', '处理没定义的情况'], ['null', '接口返回 null 个字段时页面不显示'], ['乙', '代码里写着 undefined 个'], ['丙', '旧代码会打印 [object Object]']];
  for (const [name, desc] of texts) assert.deepEqual(runSmoke(page(feature(name, desc))).problems, [], `${name}：${desc}`);
  // 不是作者写的那些，照旧要报
  assert.ok(runSmoke(html.replace("(n == null ? '' : '<span class=\"n\">'", "(n == null ? 'undefined 个' : '<span class=\"n\">'")).problems.some((p) => /出现了 undefined/.test(p)));
});

test('构建：正文或标题里出现模板占位符时，产物不受影响（回归：先插入的内容吞掉后面的占位符，构建却报成功）', () => {
  const shot = { ...data, title: '/*__CSS__*/ __TITLE__', tabs: data.tabs.map((t) => ({ ...t, intro: '/*__ENGINE__*/ __DATA__' })) };
  const page = render(shot);
  assert.ok(page.includes('<title>/*__CSS__*/ __TITLE__</title>'), '标题里的占位符是文字，应原样保留');
  // 模板里的每个占位符都换成了对应的内容，页面照常能跑
  assert.ok(page.includes("tab-color: {") || page.includes('.tab '), '样式应当注入');
  assert.deepEqual(runSmoke(page).problems, []);
});

test('冒烟：数据里的名字不是字符串时，冒烟自己不崩（构建已经拦住这种数据，这里是纵深防御）', () => {
  const odd = { ...data, tabs: data.tabs.map((t) => (t.id === 'admin' ? { ...t, features: t.features.map((f, i) => (i ? f : { ...f, name: 42 })) } : t)) };
  assert.doesNotThrow(() => runSmoke(render(odd)));
});

test('冒烟：数据里有结构性的 null 时，页面上凭空出现的 null 仍然要报（回归：拿整份数据判重，null 永远查不出来）', () => {
  const withNull = { ...data, architecture: { ...data.architecture, backend: { ...data.architecture.backend, href: null } } };
  const page = render(withNull);
  assert.deepEqual(runSmoke(page).problems, [], '数据里多一个 null 不该带来误报');
  const bare = page.replace('<span class="chev" aria-hidden="true">▾</span>', '<span class="chev" aria-hidden="true">null</span>');
  assert.notEqual(bare, page);
  assert.ok(runSmoke(bare).problems.some((p) => /出现了 null/.test(p)), JSON.stringify(runSmoke(bare).problems));
});

test('冒烟：架构图的节点链接到总览时能正常落位（回归：#overview 曾被链接校验误拒）', () => {
  const home = { ...data, architecture: { ...data.architecture, backend: { ...data.architecture.backend, href: '#overview' } } };
  assert.deepEqual(runSmoke(render(home)).problems, []);
});
