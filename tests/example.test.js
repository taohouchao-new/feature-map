'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createEngine } = require('../assets/engine.js');

const ROOT = path.join(__dirname, '..');
const EXAMPLE = path.join(ROOT, 'examples', 'library');
const node = (script, args = []) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

// 把示例复制到临时目录再初始化，不让测试在仓库里留下 git 仓和产物
function freshExample() {
  const copy = (from, to) => {
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from)) {
      if (name === '.git') continue;
      const src = path.join(from, name);
      const dst = path.join(to, name);
      if (fs.statSync(src).isDirectory()) copy(src, dst);
      else fs.copyFileSync(src, dst);
    }
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-map-'));
  copy(EXAMPLE, dir);
  return dir;
}
// 把示例复制到临时目录再初始化，不让测试在仓库里留下 git 仓和产物；setup.js 指定副本目录运行
const setup = (dir) => node(path.join(EXAMPLE, 'setup.js'), [dir]);
const build = (dir) => node(path.join(ROOT, 'scripts', 'build.js'), [path.join(dir, 'map')]);
const pageOf = (dir) => path.join(dir, 'map', '功能地图.html');
const dataOf = (html) => JSON.parse(html.slice(html.indexOf('const DATA = ') + 13, html.indexOf(';</script>')));

test('示例：能初始化、构建，并通过自检', () => {
  const dir = freshExample();
  const init = setup(dir);
  assert.equal(init.status, 0, init.stderr);
  const html = fs.readFileSync(pageOf(dir), 'utf8');
  for (const part of ['星河图书', '业务流程', '管理后台', '小程序', '后端', '接手须知', '借书：从申请到归还', '逾期提醒', '/ws/notice/*', '已下线的图书漂流']) {
    assert.ok(html.includes(part), `页面应包含「${part}」`);
  }
  assert.equal(html.includes('__DATA__'), false, '占位符应全部被替换');
  const check = node(path.join(ROOT, 'scripts', 'check.js'), [path.join(dir, 'map')]);
  assert.equal(check.status, 0, check.stderr);
  const report = JSON.parse(check.stdout.slice(0, check.stdout.indexOf('自检通过')));
  assert.equal(report.externalRefs, 0, '页面不应引用任何外部资源');
  assert.deepEqual(report.lineCheck, { checked: 19, wrong: 0 });
});

test('示例：生成的页面数据能被引擎重新渲染，各类页签都正常', () => {
  const dir = freshExample();
  assert.equal(setup(dir).status, 0);
  const e = createEngine(dataOf(fs.readFileSync(pageOf(dir), 'utf8')));
  const base = e.initialState();
  assert.ok(e.renderMain(base).includes('<svg'), '总览应有架构图');
  const flows = e.renderMain({ ...base, tab: 'flows', open: new Set(['borrow']) });
  assert.equal((flows.match(/<article class="feat flow/g) || []).length, 2);
  // 步骤落在哪个端由引用目标决定；「续借」受开关控制，这一步自动带上状态标签
  assert.ok(flows.includes('管理后台</span><span class="flow-text">管理员在借阅记录里「通过」；点「驳回」则这次借阅不成立</span><a class="rel-chip" href="#f/admin-loan">借阅记录</a>'));
  assert.ok(/点「续借」，借期延长 30 天<\/span><a class="rel-chip" href="#f\/app-renew">续借<\/a><span class="tag tag-accent">受开关控制<\/span>/.test(flows));
  // 图书列表的卡片上能看到它所在的流程
  const admin = e.renderMain({ ...base, tab: 'admin', open: new Set(['admin-book']) });
  assert.ok(admin.includes('<span class="rel-label">所属流程</span><a class="rel-chip" href="#w/borrow">借书：从申请到归还</a>'));
  assert.equal((e.renderMain({ ...base, tab: 'admin' }).match(/<article class="feat/g) || []).length, 3);
  assert.equal((e.renderMain({ ...base, tab: 'app' }).match(/<article class="feat/g) || []).length, 5);
  assert.ok(e.renderMain({ ...base, tab: 'api' }).includes('id="d-report"'));
  assert.equal(e.renderMain({ ...base, tab: 'notes' }).match(/<section class="group" id="n-/g).length, 7, '须知有 6 个段落加维护说明');
});

test('示例：引用了不存在的文件或接口时，构建失败并指出是哪一条', () => {
  const dir = freshExample();
  assert.equal(setup(dir).status, 0);
  const file = path.join(dir, 'map', 'content.admin.js');
  const original = fs.readFileSync(file, 'utf8');
  const broken = (extra) => { fs.writeFileSync(file, original.replace("['GET /books/list', 'PUT /books/edit'],", extra)); return build(dir); };

  const ghostFile = original.replace("A('src/api/book.js', 'export const bookList'),", "A('src/api/book.js', 'export const bookList'), A('src/views/book/ghost.jsx', 'export default Ghost'),");
  fs.writeFileSync(file, ghostFile);
  const r1 = build(dir);
  assert.equal(r1.status, 1);
  assert.ok(r1.stderr.includes('文件不存在 [功能 admin-book] admin:src/views/book/ghost.jsx'), r1.stderr);

  // 注意不能用 /books/xxx 这种形式：它会被声明里的参数化路径 /books/{id} 合法地匹配上
  const r2 = broken("['GET /ghosts'],");
  assert.equal(r2.status, 1, r2.stderr);
  assert.ok(r2.stderr.includes('接口不存在 [功能 admin-book] GET /ghosts'), r2.stderr);

  const r3 = broken("['DELETE /books/list'],");
  assert.equal(r3.status, 1, r3.stderr);
  assert.ok(r3.stderr.includes('接口方法不符 [功能 admin-book] DELETE /books/list'), r3.stderr);
});

test('示例：流程的某一步引用了不存在的功能时，构建失败并指出是哪一步', () => {
  const dir = freshExample();
  assert.equal(setup(dir).status, 0);
  const file = path.join(dir, 'map', 'content.flows.js');
  const original = fs.readFileSync(file, 'utf8');
  // 把「管理员审核」那一步的功能名改掉，模拟功能改名后内容源没跟着改
  const renamed = original.replace("{ ref: 'f:admin-loan', text: '管理员在借阅记录里「通过」", "{ ref: 'f:admin-loans', text: '管理员在借阅记录里「通过」");
  assert.notEqual(renamed, original);
  fs.writeFileSync(file, renamed);
  const r = build(dir);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('流程 borrow第 4 步引用了不存在的条目：f:admin-loans（写成 f:功能id 或 s:业务域id）'), r.stderr);
  assert.equal(/^\s+at /m.test(r.stderr), false, '不该带堆栈');
});

test('示例：找不到地图目录时给出用法提示', () => {
  const r = build(os.tmpdir());
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('用法：node build.js <地图目录>'));
});

const check = (dir) => node(path.join(ROOT, 'scripts', 'check.js'), [path.join(dir, 'map')]);
// 把地图配置里的某一处改掉，得到一个可以反复构建的示例副本
function brokenExample(from, to) {
  const dir = freshExample();
  assert.equal(setup(dir).status, 0);
  const file = path.join(dir, 'map', 'config.js');
  const config = fs.readFileSync(file, 'utf8');
  assert.ok(config.includes(from), `示例的 config.js 里应当有 ${from}`);
  fs.writeFileSync(file, config.replace(from, to));
  return dir;
}

test('示例：仓库目录读不了时，构建和自检报真实原因（回归：被报成 commit 不存在、基线里找不到文件）', () => {
  const dir = brokenExample("dir: '../repos/admin'", "dir: '../repos/does-not-exist'");
  const r = build(dir);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('仓库目录读不了：admin'), r.stderr);
  assert.ok(r.stderr.includes(path.join(dir, 'repos', 'does-not-exist')), '报错里要带上读不了的那个目录');
  assert.equal(/commit 不存在|文件不存在/.test(r.stderr), false, r.stderr);
  const c = check(dir);
  assert.equal(c.status, 1);
  assert.ok(c.stderr.includes('仓库目录读不了：admin'), c.stderr);
  assert.equal(/基线里找不到文件/.test(c.stderr), false, c.stderr);
});

test('示例：目录在但不是 git 仓库时，报的是 git 的原话', () => {
  const dir = brokenExample("dir: '../repos/admin'", "dir: '../empty'");
  fs.mkdirSync(path.join(dir, 'empty'));
  const r = build(dir);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('仓库目录读不了：admin') && r.stderr.includes('not a git repository'), r.stderr);
});

test('示例：基线 commit 不存在时只报这一处（回归：每个代码条目都跟着报文件不存在）', () => {
  const dir = brokenExample('sha: baseline.admin', "sha: 'b'.repeat(40)");
  const r = build(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stderr.trim().split('\n'), ['构建失败，共 1 处：', `  - 基线 commit 不存在：admin ${'b'.repeat(40)}（先 fetch，或改成已有的 commit）`]);
  const c = check(dir);
  assert.equal(c.status, 1);
  assert.ok(c.stderr.includes(`基线里没有 commit：admin ${'b'.repeat(40)}`), c.stderr);
  assert.equal(/基线里找不到文件/.test(c.stderr), false, c.stderr);
});

test('自检：数据段里的正文不会被当成外部资源或占位符，数据段以外的照样拦住（回归：说明里写了 url(https://…) 就报「引用了外部资源」）', () => {
  const dir = freshExample();
  assert.equal(setup(dir).status, 0);
  const file = path.join(dir, 'map', 'content.admin.js');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace("intro: 'React 单页应用。", "intro: 'React 单页应用。背景图见 url(https://cdn.example.com/a.png)，样式里有 @import，模板占位符 __TITLE__。"));
  assert.equal(build(dir).status, 0);
  const good = check(dir);
  assert.equal(good.status, 0, good.stderr);
  assert.equal(JSON.parse(good.stdout.slice(0, good.stdout.indexOf('自检通过'))).externalRefs, 0);

  const page = pageOf(dir);
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('</style>', '/*__APP__*/</style>').replace('</head>', '<link rel="stylesheet" href="https://cdn.example.com/a.css"></head>'));
  const bad = check(dir);
  assert.equal(bad.status, 1);
  assert.ok(bad.stderr.includes('模板占位符没有被替换：/*__APP__*/') && bad.stderr.includes('页面引用了 1 处外部资源'), bad.stderr);
});

// 一个最小的地图目录：只有 config.js 和指定的内容文件，不需要代码仓
function tinyMap(config, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-map-tiny-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  fs.writeFileSync(path.join(dir, 'config.js'), `module.exports = ${config};\n`);
  return dir;
}
const WEB_TAB = "{ id: 'web', name: '前端', kind: 'features', source: './c.js' }";

test('构建入口：config.js 或内容文件写错时报出是哪一处，不带堆栈崩溃（回归：tabs 里有 null、内容文件有语法错误时直接抛异常）', () => {
  const cases = [
    ['tabs 里有 null', `{ title: 't', tabs: [null, ${WEB_TAB}] }`, "module.exports = { features: [] };\n", /tabs 第 1 项不是对象/],
    ['tabs 不是数组', `{ title: 't', tabs: { web: ${WEB_TAB} } }`, "module.exports = { features: [] };\n", /tabs 必须是数组/],
    ['内容文件有语法错误', `{ title: 't', tabs: [${WEB_TAB}] }`, 'module.exports = { features: [ };\n', /内容源加载失败：web \.\/c\.js（SyntaxError: .+/],
    ['内容文件不存在', `{ title: 't', tabs: [${WEB_TAB.replace('c.js', 'ghost.js')}] }`, "module.exports = { features: [] };\n", /内容源文件不存在：web \.\/ghost\.js/],
  ];
  for (const [name, config, content, re] of cases) {
    const r = node(path.join(ROOT, 'scripts', 'build.js'), [tinyMap(config, { 'c.js': content })]);
    assert.equal(r.status, 1, name + '\n' + r.stderr);
    assert.ok(re.test(r.stderr), `${name}：应报 ${re}，实际：\n${r.stderr}`);
    assert.equal(/^\s+at |^\w*Error:/m.test(r.stderr), false, `${name}：不该带堆栈，实际：\n${r.stderr}`);
    if (name === '内容文件不存在') assert.equal((r.stderr.match(/内容源/g) || []).length, 1, '同一个问题只报一次');
  }
  // config.js 自己有语法错误：带上 Node 的原话退出
  const bad = node(path.join(ROOT, 'scripts', 'build.js'), [tinyMap("{ title: 't', tabs: [ }")]);
  assert.equal(bad.status, 2, bad.stderr);
  assert.ok(/config\.js 加载失败/.test(bad.stderr) && /SyntaxError/.test(bad.stderr), bad.stderr);
});

test('示例：仓库没有配置 dir 时，构建和自检都直接说缺 dir（回归：构建说 commit 不存在，自检抛出 Node 的参数错误）', () => {
  const dir = brokenExample("dir: '../repos/admin', ", '');
  const r = build(dir);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('仓库缺少 dir：admin'), r.stderr);
  assert.equal(/commit 不存在|文件不存在/.test(r.stderr), false, r.stderr);
  const c = check(dir);
  assert.equal(c.status, 1);
  assert.ok(c.stderr.includes('仓库没有配置 dir：admin'), c.stderr);
  assert.equal(/TypeError|Received undefined/.test(c.stderr), false, c.stderr);
});

test('自检：产物里的行号、锚点、文件被改坏时会被发现（回归：这段反查一直没有反例测试）', () => {
  const dir = freshExample();
  assert.equal(setup(dir).status, 0);
  const page = pageOf(dir);
  const original = fs.readFileSync(page, 'utf8');
  const probe = original.match(/"repo":"admin","path":"src\/views\/book\/index\.jsx","line":\d+,"anchor":"export default BookList"/);
  assert.ok(probe, '示例产物里应当有图书列表页这一条代码入口');
  const wrong = /1 个代码条目的行号与基线 commit 对不上/;
  const cases = [
    ['行号改了', probe[0].replace(/"line":(\d+)/, (_, n) => `"line":${Number(n) + 1}`), wrong],
    ['锚点改了', probe[0].replace('export default BookList', 'NO-SUCH-ANCHOR'), wrong],
    ['文件改了', probe[0].replace('book/index.jsx', 'book/ghost.jsx'), /基线里找不到文件：admin:src\/views\/book\/ghost\.jsx/],
  ];
  for (const [name, from, re] of cases) {
    assert.notEqual(from, probe[0], name);
    fs.writeFileSync(page, original.replace(probe[0], from));
    const r = check(dir);
    assert.equal(r.status, 1, name);
    assert.ok(re.test(r.stderr), `${name}：应报 ${re}，实际：\n${r.stderr}`);
    if (name === '文件改了') assert.equal(JSON.parse(r.stdout).lineCheck.checked, 18, '读不到的文件不算「核对过」');
  }
  fs.writeFileSync(page, original);
  assert.equal(check(dir).status, 0);
});

test('自检：标题和左上角的项目名是作者写的文字，里面出现占位符或网址不算问题（回归）', () => {
  const dir = brokenExample("title: '星河图书 · 功能地图',", "title: '星河图书 __TITLE__ url(https://cdn.example.com/a.png)',");
  const file = path.join(dir, 'map', 'config.js');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace("brand: '星河图书',", "brand: '星河图书 @import',"));
  assert.equal(build(dir).status, 0);
  const c = check(dir);
  assert.equal(c.status, 0, c.stderr);
  assert.equal(JSON.parse(c.stdout.slice(0, c.stdout.indexOf('自检通过'))).externalRefs, 0);
});

// ---------- 以下各条对应第三轮复审里复现过的问题 ----------

test('示例：仓库的 dir 指向仓库里的子目录时，接口照常能核对（回归：列出来的文件路径相对子目录，接口全部收集不到）', () => {
  const dir = brokenExample("dir: '../repos/api'", "dir: '../repos/api/src'");
  const r = build(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(check(dir).status, 0);
  assert.equal(node(path.join(ROOT, 'scripts', 'smoke.js'), [path.join(dir, 'map')]).status, 0);
});

test('示例：文件名和类名是中文的控制器照样参与接口核对（回归：被静默跳过，接口被误报成不存在）', () => {
  const dir = freshExample();
  fs.writeFileSync(path.join(dir, 'repos', 'api', 'src', 'main', 'java', 'com', 'example', 'library', 'controller', '标签Controller.java'), [
    'package com.example.library.controller;',
    '@RestController',
    '@RequestMapping("/tags")',
    'public class 标签Controller {',
    '  @GetMapping("/list")',
    '  public String list() { return "[]"; }',
    '}',
  ].join('\n') + '\n');
  assert.equal(setup(dir).status, 0);
  const file = path.join(dir, 'map', 'content.admin.js');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace("['GET /books/list', 'PUT /books/edit'],", "['GET /books/list', 'PUT /books/edit', 'GET /tags/list'],"));
  const r = build(dir);
  assert.equal(r.status, 0, r.stderr);
});

test('构建入口：内容文件抛出的不是 Error、或什么都没导出、或 source 不是字符串时，报出原因且只报一次（回归：throw null 让构建带栈崩溃）', () => {
  const cases = [
    ['内容文件 throw null', "throw null;\n", /内容源加载失败：web \.\/c\.js（null）/],
    ['内容文件 throw 字符串', "throw 'boom';\n", /内容源加载失败：web \.\/c\.js（boom）/],
    ['内容文件导出 null', 'module.exports = null;\n', /内容文件 web（\.\/c\.js）没有导出一个对象/],
  ];
  for (const [name, content, re] of cases) {
    const r = node(path.join(ROOT, 'scripts', 'build.js'), [tinyMap(`{ title: 't', tabs: [${WEB_TAB}] }`, { 'c.js': content })]);
    assert.equal(r.status, 1, name + '\n' + r.stderr);
    assert.ok(re.test(r.stderr), `${name}：应报 ${re}，实际：\n${r.stderr}`);
    assert.equal(/^\s+at |^\w*Error:/m.test(r.stderr), false, `${name}：不该带堆栈，实际：\n${r.stderr}`);
    assert.ok(/构建失败，共 1 处/.test(r.stderr), `${name}：同一个问题只报一次，实际：\n${r.stderr}`);
  }
  // source 不是字符串：形状检查报一次，不再附带 Node 的原始报错
  const odd = node(path.join(ROOT, 'scripts', 'build.js'), [tinyMap(`{ title: 't', tabs: [{ id: 'web', name: '前端', kind: 'features', source: 42 }] }`)]);
  assert.equal(odd.status, 1);
  assert.ok(/source 必须是字符串/.test(odd.stderr) && !/paths\[1\]/.test(odd.stderr), odd.stderr);
  // output 不是字符串：自检和冒烟不跟着崩，按默认位置找产物
  const out = tinyMap("{ title: 't', output: ['x.html'], tabs: [] }");
  for (const script of ['check.js', 'smoke.js']) {
    const r = node(path.join(ROOT, 'scripts', script), [out]);
    assert.equal(r.status, 2, script + '\n' + r.stderr);
    assert.ok(/找不到产物/.test(r.stderr) && !/^\s+at /m.test(r.stderr), r.stderr);
  }
});

test('自检：标题位置留着没替换的占位符、项目名里被塞进外链图片时照样拦住（回归：剔除标题和项目名后留下了盲区）', () => {
  const dir = freshExample();
  assert.equal(setup(dir).status, 0);
  const page = pageOf(dir);
  const original = fs.readFileSync(page, 'utf8');
  const cases = [
    ['标题位置留着占位符', original.replace(/<title>[\s\S]*?<\/title>/, '<title>__TITLE__</title>'), /模板占位符没有被替换：__TITLE__/],
    ['项目名里被塞进外链图片', original.replace(/(<span class="brand-main">)[\s\S]*?(<\/span>)/, '$1<img src="https://evil.example/x.png">$2'), /页面引用了 1 处外部资源/],
  ];
  for (const [name, html, re] of cases) {
    assert.notEqual(html, original, name);
    fs.writeFileSync(page, html);
    const r = check(dir);
    assert.equal(r.status, 1, name);
    assert.ok(re.test(r.stderr), `${name}：应报 ${re}，实际：\n${r.stderr}`);
  }
  fs.writeFileSync(page, original);
  assert.equal(check(dir).status, 0);
});

test('示例：仓库的 dir 写成数组时构建报出类型错误，产物里不再出现 null（回归：构建报成功，自检和页面崩）', () => {
  const dir = brokenExample("dir: '../repos/admin'", "dir: ['../repos/admin']");
  const r = build(dir);
  assert.equal(r.status, 1);
  assert.ok(/dir 必须是字符串，不能是数组/.test(r.stderr), r.stderr);
  assert.equal(/^\s+at /m.test(r.stderr), false, r.stderr);
});

test('示例：仓库的 dir 指向子目录时，接口只从这个子目录里收集，仓库里别处的接口不算数（回归：子目录之外的接口也能通过校验）', () => {
  const dir = freshExample();
  fs.mkdirSync(path.join(dir, 'repos', 'api', 'other'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'repos', 'api', 'other', 'OtherController.java'), [
    'package other;', '@RestController', '@RequestMapping("/other")', 'public class OtherController {', '  @GetMapping("/x")', '  public String x() { return ""; }', '}',
  ].join('\n') + '\n');
  assert.equal(setup(dir).status, 0);
  const file = path.join(dir, 'map', 'content.admin.js');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace("['GET /books/list', 'PUT /books/edit'],", "['GET /books/list', 'PUT /books/edit', 'GET /other/x'],"));
  assert.equal(build(dir).status, 0, 'dir 是仓库根：仓库里的接口都算数');
  const config = path.join(dir, 'map', 'config.js');
  fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace("dir: '../repos/api'", "dir: '../repos/api/src'"));
  const r = build(dir);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('接口不存在 [功能 admin-book] GET /other/x'), r.stderr);
  assert.equal(/books\/list/.test(r.stderr), false, '子目录自己的接口照常能核对：' + r.stderr);
});
