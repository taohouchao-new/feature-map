'use strict';
// 内容源里的文字和链接地址一律当作不可信输入：这些测试对应一次代码审查里逐个复现过的注入点。
// 页面会被转发、挂在内网上，所以问题不在于「作者会不会害自己」，而在于读页面的人。
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../scripts/lib.js');
const { createEngine } = require('../assets/engine.js');

const SHA = 'a'.repeat(40);
const io = { readFile: () => 'x', listFiles: () => [], commitExists: () => true, exists: () => true };
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

// 一份最小的输入，各个测试在它上面制造一种注入
function input() {
  return {
    config: {
      title: '示例',
      repos: { api: { name: 'demo-api', dir: 'r', branch: 'main', sha: SHA, remote: 'github:acme/demo-api' } },
      statuses: { x: { label: '<svg onload=alert(1)>', tone: 'warn' } },
      tabs: [
        { id: 'web', name: '前端', kind: 'features', source: './content.web.js', color: '#0052d9' },
        { id: 'notes', name: '接手须知', kind: 'notes', source: './content.notes.js' },
      ],
    },
    sources: {
      web: { features: [{ id: 'home', group: '首页', name: '首页', status: 'x', desc: '说明', steps: ['首页'], effect: '效果', code: [{ repo: 'api', path: 'a.js', anchor: 'x' }] }] },
      notes: {},
    },
  };
}
const build = (i) => lib.assemble(i.config, i.sources, io, '/map');

// 把每个页签的主体、侧栏、页签栏，连同基线行和架构图都渲染一遍
function renderAll(data, q) {
  const e = createEngine(data);
  return ['overview', ...data.tabs.map((t) => t.id)]
    .map((tab) => { const s = { ...e.initialState(), tab, q: q || '' }; return e.renderMain(s) + e.renderSide(s) + e.renderTabs(s); })
    .join('') + e.renderBaseline() + e.renderArchitecture();
}

test('状态标签：内容源里的标记被转义，总览的使用说明和侧栏的筛选按钮都不例外', () => {
  const html = renderAll(build(input()).data);
  assert.equal(html.includes('<svg onload'), false, '不能出现原样的 <svg onload');
  assert.ok(html.includes('「&lt;svg onload=alert(1)&gt;」'), '使用说明里应以转义后的文字显示');
  assert.ok(html.includes('data-status="x">&lt;svg onload=alert(1)&gt;</button>'), '筛选按钮的文字也要转义');
});

test('状态键：带引号或尖括号的键进不了产物；就算直接把数据交给引擎，属性值也被转义', () => {
  const bad = input();
  bad.config.statuses = { 'x" onmouseover="alert(1)': { label: '正常文字', tone: 'warn' } };
  const { errors } = build(bad);
  assert.ok(errors.some((e) => /状态 id 非法/.test(e)), `构建应拒绝这个键，实际：${JSON.stringify(errors)}`);
  // 纵深防御：引擎不假设构建已经校验过
  const data = build(input()).data;
  data.statuses = { 'x" onmouseover="alert(1)': { label: '正常文字', tone: 'warn' } };
  assert.equal(renderAll(data).includes('onmouseover="alert(1)"'), false, '不能凭空多出一个事件属性');
});

test('仓库名：基线行里的仓库名被转义', () => {
  const i = input();
  i.config.repos.api.name = '<img src=x onerror=alert(1)>';
  const html = renderAll(build(i).data);
  assert.equal(html.includes('<img src=x'), false);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), '应以转义后的文字显示');
});

test('托管地址：只接受 http(s)，模板里不能带引号；引擎输出链接时也转义', () => {
  for (const remote of [
    'github:x" onmouseover="alert(1)',
    { web: 'javascript:alert(1)', file: '{web}/blob/{sha}/{path}#L{line}', commit: '{web}/commit/{sha}' },
    { web: 'https://x.test/r', file: '{web}/blob/{sha}/{path}#L"onmouseover="alert(1)', commit: '{web}/c/{sha}' },
    { web: 'data:text/html,<script>alert(1)</script>', file: '{web}/{path}', commit: '{web}' },
  ]) {
    const i = input();
    i.config.repos.api.remote = remote;
    const { errors } = build(i);
    assert.ok(errors.some((e) => /远程地址无法解析/.test(e)), `${JSON.stringify(remote)} 应被拒绝，实际：${JSON.stringify(errors)}`);
  }
  // 纵深防御：引擎拿到带引号的模板也不能让它截断属性
  const data = build(input()).data;
  data.repos.api.fileTpl = 'https://x.test/r/blob/{sha}/{path}#L{line}"onmouseover="alert(1)';
  data.repos.api.commitTpl = 'https://x.test/r/commit/{sha}"onmouseover="alert(1)';
  assert.equal(renderAll(data).includes('"onmouseover="alert(1)"'), false);
  assert.equal(renderAll(data).includes('onmouseover=&quot;alert(1)'), true, '引号应被转义');
});

test('架构图的链接：只允许指向页签的站内链接，javascript: 之类进不了产物', () => {
  for (const where of ['backend', 'end']) {
    const i = input();
    i.config.architecture = { backend: { title: '后端', href: where === 'backend' ? 'javascript:alert(1)' : '#web' }, ends: [{ title: '前端', href: where === 'end' ? 'javascript:alert(1)' : '#web', roles: [] }], externals: [] };
    const { errors } = build(i);
    assert.ok(errors.some((e) => /architecture\./.test(e)), `${where} 的 javascript: 链接应被拒绝，实际：${JSON.stringify(errors)}`);
  }
  // 纵深防御
  const data = build(input()).data;
  data.architecture = { backend: { title: '后端', lines: [], href: 'javascript:alert(1)', chips: [] }, ends: [{ title: '前端', lines: [], href: 'javascript:alert(1)', roles: [] }], externals: [] };
  assert.equal(createEngine(data).renderArchitecture().includes('javascript:'), false);
});

test('文档链接：只接受 http(s) 和相对路径', () => {
  const i = input();
  i.sources.notes = { docs: [{ title: '说明', path: 'javascript:alert(1)' }] };
  i.io = { ...io, exists: () => true }; // 就算产物目录里碰巧有同名文件也不能放行
  const { errors } = build(i);
  assert.ok(errors.some((e) => /文档链接/.test(e)), JSON.stringify(errors));
});

test('非法锚点不能命中原型链上的属性（回归：#f/constructor 让页面白屏）', () => {
  for (const withNotes of [true, false]) {
    const i = input();
    if (!withNotes) i.config.tabs = i.config.tabs.filter((t) => t.kind !== 'notes');
    const e = createEngine(build(i).data);
    for (const hash of ['#f/constructor', '#f/toString', '#f/__proto__', '#f/hasOwnProperty', '#s/constructor', '#constructor', '#toString', '#__proto__']) {
      const state = e.route(e.initialState(), hash);
      assert.equal(state.tab, 'overview', `${hash} 应回落到总览`);
      const out = e.renderMain(state) + e.renderSide(state) + e.renderTabs(state);
      assert.equal(/undefined/.test(out), false, `${hash} 的渲染结果里出现了 undefined`);
    }
    const inside = e.route(e.initialState(), '#web/__proto__');
    assert.equal(inside.tab, 'web');
    assert.equal(e.sectionTarget(inside), null);
  }
});

test('高亮：在原文上匹配、逐段转义，不会切开 HTML 实体（回归：搜 amp 时 &amp; 被切开，显示成 &amp;amp;）', () => {
  const i = input();
  i.sources.web.features[0].name = 'amp & "quot" <lt>';
  const e = createEngine(build(i).data);
  const namePart = (q) => { const html = e.renderMain({ ...e.initialState(), tab: 'web', q }); return html.slice(html.indexOf('feat-name'), html.indexOf('feat-name') + 90); };
  assert.ok(namePart('amp').includes('<mark>amp</mark> &amp; &quot;quot&quot; &lt;lt&gt;'), namePart('amp'));
  assert.ok(namePart('quot').includes('amp &amp; &quot;<mark>quot</mark>&quot; &lt;lt&gt;'), namePart('quot'));
  assert.ok(namePart('lt').includes('amp &amp; &quot;quot&quot; &lt;<mark>lt</mark>&gt;'), namePart('lt'));
  // 语义不变：大小写不敏感，多个词都高亮
  // 命中的文字按原文显示（原文是小写就还是小写）
  assert.ok(namePart('AMP "q').includes('<mark>amp</mark> &amp; <mark>&quot;q</mark>uot&quot; &lt;lt&gt;'), namePart('AMP "q'));
  // 搜索词永远不变成标记
  assert.equal(namePart('<img src=x onerror=alert(1)>').includes('<img'), false);
});

test('仓库标签里的 & 只转义一次（回归：显示成 &amp;amp;）', () => {
  const i = input();
  i.config.repos.api.label = 'A & B';
  const html = renderAll(build(i).data);
  assert.ok(html.includes('>A &amp; B</span>'), '标签应显示成 A & B');
  assert.equal(html.includes('&amp;amp;'), false);
});

test('处理口径里的文档链接：文档名和搜索词重合时不能切坏标签（回归：出现 &lt;<a href…）', () => {
  const i = input();
  i.sources.notes = { deprecated: [{ name: '旧报表', summary: '已经下线', policy: 'mark the old report', doc: { title: 'mark', path: './README.md' }, refs: [] }] };
  const html = renderAll(build(i).data, 'mark');
  const card = html.slice(Math.max(0, html.indexOf('the old report') - 90), html.indexOf('the old report') + 20);
  assert.ok(html.includes('<a href="./README.md"><mark>mark</mark></a> the old report'), `文档名应整体成为链接，高亮在链接里面，实际：${card}`);
  assert.equal(/&lt;\/?a\b/.test(html), false, '不能出现被转义的标签文字');
});

test('整页扫描：把各种带标记的字段一起塞进内容源，产物里不出现任何原样的标签', () => {
  const payload = '<img src=x onerror=alert(1)>';
  const i = input();
  i.config.title = payload;
  i.config.maintain = payload;
  i.config.statuses = { x: { label: payload, tone: 'warn' } };
  i.config.repos.api.name = payload;
  i.config.repos.api.label = payload;
  i.config.repos.api.branch = payload;
  i.config.tabs[0].name = payload;
  i.config.tabs[0].desc = payload;
  i.config.tabs[0].color = '#0052d9';
  i.config.architecture = { backend: { title: payload, lines: [payload], href: '#web', chips: 'domains' }, ends: [{ title: payload, lines: [payload], href: '#web', edge: payload, roles: [{ title: payload, lines: [payload], label: payload }] }], externals: [{ title: payload, lines: [payload] }] };
  i.config.access = [{ end: payload, color: '#0052d9', online: payload, api: payload, local: payload, localNote: payload, pre: payload }];
  i.sources.web = {
    intro: payload,
    features: [{ id: 'home', group: payload, name: payload, status: 'x', desc: payload, steps: [payload], effect: payload, notes: payload, code: [{ repo: 'api', path: payload + '.js', anchor: 'x' }], api: [], domains: [] }],
  };
  i.config.tabs.push({ id: 'api', name: '后端', kind: 'backend', source: './content.api.js', color: '#b45309', desc: payload, intro: '' });
  i.config.tabs[0].desc = payload;
  i.config.tabs.splice(1, 0, i.config.tabs.pop());
  i.sources.api = { intro: payload, controllerLabel: payload, domains: [{ id: 'd', name: payload, status: 'x', desc: payload, controllers: [payload], api: [], code: [{ repo: 'api', path: payload + '.java', anchor: 'x' }], notes: payload }], timers: [{ name: payload, cron: payload, desc: payload, code: [] }], timerNotes: payload, sockets: [{ path: payload, name: payload, desc: payload }], socketNotes: payload, socketCode: [] };
  i.sources.notes = { titles: { deprecated: payload }, noEntry: [{ name: payload, status: 'x', desc: payload, code: [] }], deprecated: [{ name: payload, summary: payload, policy: payload, refs: [] }], conventions: [{ title: payload, text: payload }], dead: [], deadNotes: [payload], docs: [{ title: payload, path: payload + '.md', desc: payload }], securityNote: payload };
  const { data, errors } = build(i);
  assert.deepEqual(errors, []);
  const html = renderAll(data, 'img');
  // 除了引擎自己生成的 <mark>，任何 < 后面都不该跟着 img
  assert.equal(/<img/.test(html), false, '产物里出现了原样的 <img');
  assert.equal(/onerror=alert\(1\)>/.test(html), false, '出现了没有被转义的 >');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('流程：流程名、步骤文字里的标记被转义；#w/ 后面跟原型链上的属性名时回落到总览', () => {
  const payload = '<img src=x onerror=alert(1)>';
  const i = input();
  i.config.tabs.push({ id: 'flows', name: '业务流程', kind: 'flows', source: './content.flows.js', color: '#5b32b5' });
  i.sources.flows = { intro: payload, flows: [{ id: 'w', name: payload, desc: payload, notes: payload, steps: [{ ref: 'f:home', text: payload }, { ref: 'f:home', text: '第二步' }] }] };
  const data = build(i).data;
  // 带搜索词渲染：流程默认收起，步骤文字只在展开后才输出
  const html = renderAll(data, 'img');
  assert.equal(/<img/.test(html), false, '产物里出现了原样的 <img');
  assert.equal(/onerror=alert\(1\)>/.test(html), false, '出现了没有被转义的 >');
  // 搜索词 img 在原文上切开：标签的 < 被转义，img 落在高亮里
  assert.ok(html.includes('<span class="flow-text">&lt;<mark>img</mark> src=x onerror=alert(1)&gt;</span>'));
  const e = createEngine(data);
  for (const hash of ['#w/constructor', '#w/toString', '#w/__proto__', '#w/hasOwnProperty']) {
    const state = e.route(e.initialState(), hash);
    assert.equal(state.tab, 'overview', `${hash} 应回落到总览`);
    assert.equal(/undefined/.test(e.renderMain(state) + e.renderSide(state)), false, `${hash} 的渲染结果里出现了 undefined`);
  }
  // 纵深防御：数据里混进指向不存在条目的步骤时，只显示文字，不崩
  const stray = JSON.parse(JSON.stringify(data));
  stray.tabs.find((t) => t.id === 'flows').flows[0].steps.push({ text: '目标丢了', kind: 'f', id: 'ghost' });
  stray.tabs.find((t) => t.id === 'flows').flows[0].steps.push({ text: '业务域也丢了', kind: 's', id: 'ghost' });
  const out = createEngine(stray).renderMain({ ...e.initialState(), tab: 'flows', open: new Set(['w']) });
  assert.ok(out.includes('<span class="flow-text">目标丢了</span></li>') && out.includes('<span class="flow-text">业务域也丢了</span></li>'), out.slice(out.indexOf('目标丢了') - 60));
  assert.equal(/undefined/.test(out), false);
});
