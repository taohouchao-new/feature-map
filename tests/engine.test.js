'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEngine } = require('../assets/engine.js');
const DATA = require('./fixtures/data.js');

const engine = () => createEngine(DATA);
const countMatches = (html, re) => (html.match(re) || []).length;
const featuresRendered = (html) => countMatches(html, /<article class="feat/g);

test('深链接：打开对应页签、展开目标、清掉搜索词与状态筛选', () => {
  const e = engine();
  const before = { ...e.initialState(), tab: 'api', q: '用户', status: 'offline', open: new Set(['x']) };
  const after = e.route(before, '#f/app-profile');
  assert.equal(after.tab, 'app');
  assert.equal(after.q, '');
  assert.equal(after.status, 'all');
  assert.equal(after.focus, 'f-app-profile');
  assert.ok(after.open.has('app-profile'));
  // 不修改传入的 state
  assert.deepEqual([...before.open], ['x']);
});

test('深链接：业务域跳到它所在的后端页签', () => {
  const e = engine();
  const state = e.route(e.initialState(), '#s/user');
  assert.equal(state.tab, 'api');
  assert.equal(state.focus, 'd-user');
});

test('切换页签时复位状态筛选（回归：筛选残留导致下一页整页空白且无任何提示）', () => {
  const e = engine();
  const before = { ...e.initialState(), tab: 'admin', status: 'offline' };
  const after = e.route(before, '#app');
  assert.equal(after.tab, 'app');
  assert.equal(after.status, 'all');
});

test('切换页签时保留搜索词（跨页签继续看同一关键词的结果）', () => {
  const e = engine();
  const after = e.route({ ...e.initialState(), tab: 'admin', q: '用户' }, '#api');
  assert.equal(after.q, '用户');
});

test('非法或不存在的锚点：回落到总览或停在页签顶部，不抛错', () => {
  const e = engine();
  assert.equal(e.route(e.initialState(), '#f/not-exist').tab, 'overview');
  assert.equal(e.route(e.initialState(), '#s/not-exist').tab, 'overview');
  assert.equal(e.route(e.initialState(), '#%%%').tab, 'overview');
  const state = e.route(e.initialState(), '#admin/不存在的分组');
  assert.equal(state.tab, 'admin');
  assert.equal(e.sectionTarget(state), null);
});

test('搜索计数等于状态筛选后的实际条数（回归：列表已为 0，计数仍显示筛选前的数字）', () => {
  const e = engine();
  const state = { ...e.initialState(), tab: 'admin', q: '报表', status: 'offline' };
  assert.equal(e.counts(state).admin, featuresRendered(e.renderMain(state)));
  const none = { ...state, q: '用户', status: 'offline' };
  assert.equal(e.counts(none).admin, 0);
  assert.equal(featuresRendered(e.renderMain(none)), 0);
});

test('总览的搜索计数是各页签之和', () => {
  const e = engine();
  const state = { ...e.initialState(), q: '用户' };
  const c = e.counts(state);
  assert.equal(c.overview, c.admin + c.app + c.api);
});

test('后端页签的状态筛选不影响定时任务与 WebSocket（回归：筛「已下线」后名字里带相关字样的定时任务反而被隐藏）', () => {
  const e = engine();
  const state = { ...e.initialState(), tab: 'api', q: '提醒', status: 'offline' };
  // 搜索词会被高亮标签拆开，比对前先去掉
  const html = e.renderMain(state).replace(/<\/?mark>/g, '');
  assert.equal(countMatches(html, /<article class="dom/g), 0);
  assert.ok(html.includes('给逾期未还的读者发提醒'), '定时任务应仍然可见');
});

test('渲染时转义内容与搜索词，不产生可执行标记', () => {
  const e = createEngine({ ...DATA, tabs: [{ ...DATA.tabs[0], features: [{ ...DATA.tabs[0].features[0], name: '<img src=x onerror=alert(1)>' }] }, ...DATA.tabs.slice(1)] });
  const html = e.renderMain({ ...e.initialState(), tab: 'admin', q: '<img src=x onerror=alert(1)>' });
  assert.equal(countMatches(html, /<img src=x/), 0, '搜索词不能变成标记');
  assert.ok(html.includes('<mark>&lt;img</mark>') && html.includes('onerror=alert(1)&gt;</mark>'), '应能看到被转义的文字');
});

test('渲染结果里不出现 undefined、null 或 [object（回归：段落标题后面跟着「undefined 个」）', () => {
  const e = engine();
  const base = e.initialState();
  const html = ['overview', 'admin', 'api', 'notes'].map((tab) => { const s = { ...base, tab }; return e.renderMain(s) + e.renderSide(s); }).join('') + e.renderTabs(base) + e.renderBaseline();
  assert.equal(/undefined|null|\[object /.test(html), false);
});

test('侧栏目录里只有标题和数量，不会混进正文（回归：文案键重名，使用说明的整段文字出现在侧栏）', () => {
  const e = engine();
  const side = e.renderSide(e.initialState());
  assert.ok(side.includes('怎么用这个页面'), '侧栏应有「怎么用这个页面」这一项');
  assert.equal(side.includes('在右上角输入功能名'), false, '使用说明的正文不应出现在侧栏');
  for (const m of side.matchAll(/<a class="toc-link"[^>]*>([^<]*)/g)) assert.ok([...m[1]].length <= 30, `目录项文字过长：${m[1]}`);
});

test('在总览页搜索：命中后端的业务域、定时任务、WebSocket 时也能渲染出结果区（回归：抛出 items.join is not a function）', () => {
  const e = engine();
  const state = { ...e.initialState(), q: '提醒' };
  const html = e.renderMain(state);
  assert.ok(html.includes('class="xres"'), '总览应有搜索结果区');
  assert.ok(html.includes('#api/timers'), '后端的定时任务应出现在结果里');
  assert.equal(e.searchCountText(e.counts(state).overview), '1 条结果');
  assert.ok(e.renderMain({ ...e.initialState(), q: '通知' }).includes('#api/sockets'), '命中的 WebSocket 端点应出现在结果里');
  const user = e.renderMain({ ...e.initialState(), q: '用户' });
  assert.ok(user.includes('href="#s/user"'), '命中的业务域应出现在结果里');
});

test('各类页签都渲染出预期结构', () => {
  const e = engine();
  const base = e.initialState();
  const overview = e.renderMain(base);
  for (const part of ['<svg', 'class="endcard"', '<table class="table">']) assert.ok(overview.includes(part), `总览缺少 ${part}`);
  const features = e.renderMain({ ...base, tab: 'app' });
  assert.equal(featuresRendered(features), 2);
  assert.ok(features.includes('受开关控制'), '非 active 状态要显示标签');
  const backend = e.renderMain({ ...base, tab: 'api' });
  assert.equal(countMatches(backend, /<article class="dom/g), 2);
  assert.ok(backend.includes('sec-api-timers') && backend.includes('sec-api-sockets'));
  // 「使用它的功能」里每个端的端名和它的标签包成一组，窄屏换行时不会分家
  assert.ok(/<div class="rel"><div class="rel-end"><span class="rel-label">管理后台<\/span><a class="rel-chip" href="#f\/admin-user">/.test(backend), JSON.stringify(backend.slice(backend.indexOf('使用它的功能'), backend.indexOf('使用它的功能') + 260)));
  const notes = e.renderMain({ ...base, tab: 'notes' });
  for (const id of ['n-noentry', 'n-deprecated', 'n-conventions', 'n-dead', 'n-docs', 'n-security', 'n-maintain']) assert.ok(notes.includes(`id="${id}"`), `须知缺少段落 ${id}`);
});

test('维护说明：项目可以写自己的（内容源在哪、怎么重新生成），并按纯文本渲染', () => {
  const state = { ...engine().initialState(), tab: 'notes' };
  assert.ok(engine().renderMain(state).includes('本页是构建产物，不要直接修改'), '没写 maintain 时用通用说明');
  const custom = createEngine({ ...DATA, maintain: '内容在 docs/map/，<b>不要</b>手改页面' }).renderMain(state);
  assert.ok(custom.includes('内容在 docs/map/，&lt;b&gt;不要&lt;/b&gt;手改页面'));
  assert.equal(custom.includes('<b>不要</b>'), false);
});

test('展开的功能条目带有指向基线 commit 的文件链接', () => {
  const e = engine();
  const html = e.renderMain({ ...e.initialState(), tab: 'admin', open: new Set(['admin-user']) });
  assert.ok(html.includes('href="https://github.com/acme/demo-admin/blob/' + 'a'.repeat(40) + '/src/views/admin-user.jsx#L10"'));
});

test('架构图：节点都在画布内，同一行的节点互不重叠', () => {
  const e = engine();
  const svg = e.renderArchitecture();
  const [, w, h] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
  const boxes = [...svg.matchAll(/<rect class="box" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
    .map((m) => m.slice(1).map(Number));
  assert.ok(boxes.length >= 6, '应包含使用方、各端、后端、外部依赖四类节点');
  for (const [x, y, bw, bh] of boxes) {
    assert.ok(x >= 0 && y >= 0 && x + bw <= w && y + bh <= h, `节点越界：${[x, y, bw, bh]}`);
  }
  const sorted = [...boxes].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  for (let i = 1; i < sorted.length; i += 1) {
    const a = sorted[i - 1];
    const b = sorted[i];
    const sameRow = a[1] === b[1];
    if (sameRow) assert.ok(a[0] + a[0 + 2] <= b[0], `同行节点重叠：${a} 与 ${b}`);
  }
});

test('架构图：各端数量或使用方数量变化时仍然可用', () => {
  const e = createEngine({
    ...DATA,
    architecture: {
      backend: { title: '后端', lines: [], href: '#api' },
      ends: [
        { title: 'A', lines: [], color: '#111', href: '#a', roles: [], edge: '' },
        { title: 'B', lines: [], color: '#222', href: '#b', roles: [{ title: '用户', lines: [] }, { title: '管理员', lines: [] }], edge: '' },
        { title: 'C', lines: [], color: '#333', href: '#c', roles: [{ title: '现场', lines: [] }], edge: '' },
        { title: 'D', lines: [], color: '#444', href: '#d', roles: [], edge: '' },
      ],
      externals: [{ title: 'DB', lines: [] }],
    },
  });
  const svg = e.renderArchitecture();
  const boxes = [...svg.matchAll(/<rect class="box" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
  assert.equal(boxes.length, 4 + 3 + 1 + 1);
});

test('架构图：文字不是字符串时也不崩（纵深防御；正常情况下构建已经拦住这种数据）', () => {
  const broken = { ...DATA, architecture: { ...DATA.architecture, ends: [{ ...DATA.architecture.ends[0], title: 2024, lines: [2026], edge: 7 }] } };
  assert.doesNotThrow(() => createEngine(broken).renderArchitecture());
});

// ---------- 以下对应第三轮复审里的两条建议 ----------

test('架构图：{count:页签id} 里的页签 id 带连字符时照样展开（回归：页面上原样显示 {count:admin-web}）', () => {
  const hyphen = {
    ...DATA,
    tabs: DATA.tabs.map((t) => (t.id === 'admin' ? { ...t, id: 'admin-web', features: t.features.map((f) => ({ ...f, tab: 'admin-web' })) } : t)),
    architecture: { ...DATA.architecture, ends: [{ ...DATA.architecture.ends[0], href: '#admin-web', lines: ['React · demo-admin', '{count:admin-web}'] }] },
  };
  const svg = createEngine(hyphen).renderArchitecture();
  assert.ok(svg.includes('2 项功能'), '应当展开成「N 项功能」');
  assert.equal(svg.includes('{count:'), false, '不该留下没展开的占位符');
  // 指向总览的节点也能点
  const home = createEngine({ ...DATA, architecture: { ...DATA.architecture, backend: { ...DATA.architecture.backend, href: '#overview' } } });
  assert.ok(home.renderArchitecture().includes('<a href="#overview">'), '指向总览的节点应当是链接');
});
