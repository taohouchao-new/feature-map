'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../scripts/lib.js');

const SHA = 'a'.repeat(40);
const memoryIo = (files, missingCommit = []) => ({
  files,
  readFile: (repo, path) => (Object.prototype.hasOwnProperty.call(files, repo + ':' + path) ? files[repo + ':' + path] : null),
  listFiles: (repo) => Object.keys(files).filter((k) => k.startsWith(repo + ':')).map((k) => k.slice(repo.length + 1)),
  commitExists: (repo) => !missingCommit.includes(repo),
  exists: (p) => p.endsWith('/README.md'),
});

// 一份最小可用的输入；各个测试在它上面制造一种错误
function validInput() {
  const files = {
    'api:UserController.java': [
      '@RequestMapping("/users")', 'public class UserController {',
      '  @GetMapping(value = "list")', '  public R list() {}', '  @PostMapping("/add")', '  public R add() {}', '}',
    ].join('\n'),
    'admin:src/views/user/index.jsx': 'import x from 1\nexport default User',
    'api:PushTask.java': 'public class PushTask {\n  public void pushDaily() {}\n}',
  };
  const config = {
    title: '示例 · 功能地图', brand: '示例', output: '../功能地图.html', generatedAt: '2026-01-01',
    repos: {
      admin: { name: 'demo-admin', label: '管理后台', dir: '../../repos/admin', branch: 'main', sha: SHA, remote: 'github:acme/demo-admin', color: '#0052d9' },
      api: { name: 'demo-api', dir: '../../repos/api', branch: 'main', sha: SHA, remote: 'gitee:acme/demo-api', color: '#b45309' },
    },
    shortcuts: { 'v:': 'src/views/' },
    tabs: [
      { id: 'admin', name: '管理后台', kind: 'features', source: './content.admin.js', color: '#0052d9', desc: '运营人员使用' },
      { id: 'api', name: '后端', kind: 'backend', source: './content.api.js', color: '#b45309', desc: '提供接口' },
      { id: 'notes', name: '接手须知', kind: 'notes', source: './content.notes.js' },
    ],
    statuses: { offline: { label: '已下线', tone: 'neutral' } },
    endpoints: { spring: { repo: 'api', include: 'Controller\\.java$' } },
    architecture: {
      backend: { title: '后端', lines: ['demo-api'], href: '#api', chips: 'domains' },
      ends: [{ title: '管理后台', lines: ['{count:admin}'], href: '#admin', color: '#0052d9', roles: [{ title: '运营人员', lines: [] }], edge: 'HTTPS' }],
      externals: [{ title: 'MySQL', lines: [] }],
    },
    access: [{ end: '管理后台', color: '#0052d9', online: 'https://admin.example.com', api: 'https://api.example.com', local: 'npm run dev', localNote: '', pre: 'Node' }],
  };
  const sources = {
    admin: { intro: '管理后台说明', features: [{ id: 'user', group: '用户', name: '用户列表', status: 'active', domains: ['user'], desc: '用户列表', steps: ['用户', '列表'], effect: '查看用户', code: [{ repo: 'admin', path: 'v:user/index.jsx', anchor: 'export default' }], api: ['GET /users/list'], notes: '' }] },
    api: {
      intro: '后端说明',
      domains: [{ id: 'user', name: '用户', status: 'active', desc: '用户资料', controllers: ['UserController'], api: ['GET /users/list'], code: [{ repo: 'api', path: 'UserController.java', anchor: 'public class UserController' }], notes: '' }],
      timers: [{ name: '到期提醒', cron: '每天 09:00', desc: '给逾期未还的读者发提醒', code: [{ repo: 'api', path: 'PushTask.java', anchor: 'public void pushDaily' }] }],
      sockets: [], socketCode: [],
    },
    notes: {
      noEntry: [{ name: '实时通知', status: 'offline', desc: '小程序端还没有接收推送的页面', code: [{ repo: 'api', path: 'PushTask.java' }] }],
      deprecated: [{ name: '旧报表', summary: '已下线', policy: '引用 ADR 1 即可', doc: { title: 'ADR 1', path: './README.md' }, refs: ['f:user', 's:user'] }],
      dead: [{ repo: 'admin', path: 'v:user/index.jsx', note: '没有引用' }],
      docs: [{ title: 'README', path: './README.md', desc: '' }],
      securityNote: '安全问题单独登记',
    },
  };
  return { config, sources, io: memoryIo(files, []) };
}
const build = (input) => lib.assemble(input.config, input.sources, input.io, '/map');

test('远程地址：内置 github / gitlab / gitee，也支持自建地址与完全自定义模板', () => {
  const r = lib.resolveRemote('github:acme/demo');
  assert.equal(r.web, 'https://github.com/acme/demo');
  assert.equal(r.fileTpl, 'https://github.com/acme/demo/blob/{sha}/{path}#L{line}');
  assert.equal(r.commitTpl, 'https://github.com/acme/demo/commit/{sha}');
  assert.equal(lib.resolveRemote('gitlab:acme/demo').fileTpl, 'https://gitlab.com/acme/demo/-/blob/{sha}/{path}#L{line}');
  assert.equal(lib.resolveRemote('gitee:acme/demo').fileTpl, 'https://gitee.com/acme/demo/blob/{sha}/{path}#L{line}');
  assert.equal(lib.resolveRemote({ kind: 'gitlab', web: 'https://git.example.com/g/p' }).commitTpl, 'https://git.example.com/g/p/-/commit/{sha}');
  const custom = lib.resolveRemote({ web: 'https://x.test/r', file: '{web}/src/{sha}/{path}#L{line}', commit: '{web}/c/{sha}' });
  assert.equal(custom.fileTpl, 'https://x.test/r/src/{sha}/{path}#L{line}');
  assert.equal(custom.commitTpl, 'https://x.test/r/c/{sha}');
  assert.equal(lib.resolveRemote({ web: 'https://x.test/r', file: '{web}/src/{sha}' }), null, '自定义模板必须同时给 file 和 commit');
  assert.equal(lib.resolveRemote('svn:acme/demo'), null);
  assert.equal(lib.resolveRemote(undefined), null);
});

test('淡色：由主色算出，格式非法时返回 null', () => {
  assert.equal(lib.softColor('#000000'), '#e6e6e6');
  assert.equal(lib.softColor('#ffffff'), '#ffffff');
  assert.equal(lib.softColor('blue'), null);
});

test('接口匹配：精确、路径参数、方法不符、PATCH', () => {
  const declared = new Map([['/users/list', new Set(['GET'])], ['/users/{id}', new Set(['GET', 'PATCH'])]]);
  const verdict = (api) => { const a = lib.parseApi(api); for (const [p, ms] of declared) { const v = lib.apiVerdict(p, ms, a); if (v !== null) return v; } return null; };
  assert.equal(verdict('GET /users/list'), 'ok');
  assert.equal(verdict('POST /users/list'), 'method');
  assert.equal(verdict('PATCH /users/42'), 'ok');
  assert.equal(verdict('DELETE /users/42'), 'method');
  assert.equal(verdict('GET /nope'), null);
  assert.equal(lib.parseApi('GET'), null);
  assert.equal(lib.parseApi('随便写'), null);
  assert.deepEqual(lib.parseApi('PATCH /a/b'), { method: 'PATCH', path: '/a/b' });
});

test('Spring 接口清单：类级根路径、无前导斜杠、路径参数、注释掉的映射都不出错', () => {
  const src = [
    '@RequestMapping("/business/user")', 'public class UserController {',
    '  @GetMapping(value = "userRoleAttr")', '  public R a() {}',
    '  @PostMapping(value = "/create", name = "x")', '  public R b() {}',
    '  @PutMapping', '  public R c() {}',
    '  @RequestMapping(value = "/sync", method = RequestMethod.POST)', '  public R d() {}',
    '  /*', '  @DeleteMapping("/commented")', '  public R e() {}', '  */',
    '  // @GetMapping("/also-commented")',
    '}', '// @RestController', '// class Other {', '//   @GetMapping("/other")', '// }',
  ].join('\n');
  const ep = lib.collectSpringEndpoints(() => ['UserController.java'], (p) => (p === 'UserController.java' ? src : null), /Controller\.java$/);
  const got = Object.fromEntries([...ep].map(([p, ms]) => [p, [...ms].sort().join(',')]));
  assert.deepEqual(got, {
    '/business/user/userRoleAttr': 'GET', '/business/user/create': 'POST', '/business/user': 'PUT', '/business/user/sync': 'POST',
  });
  const none = lib.collectSpringEndpoints(() => ['A.java'], () => '/*\n@RestController\nclass A {\n@GetMapping("/x")\n}\n*/', /A\.java$/);
  assert.equal(none.size, 0);
});

test('定位：按 anchor 在基线里找行号；未命中、文件不存在都要登记为错误', () => {
  const loc = lib.createLocator(memoryIo({ 'r:a.js': 'one\nexport default X\nthree\nexport default Y', 'r:b.js': 'x' }).readFile);
  assert.deepEqual(loc.locate({ repo: 'r', path: 'a.js', anchor: 'export default X' }, 'T'), { repo: 'r', path: 'a.js', line: 2, anchor: 'export default X', lines: 4 });
  assert.deepEqual(loc.locate({ repo: 'r', path: 'b.js' }, 'T'), { repo: 'r', path: 'b.js', line: 1, lines: 1 });
  assert.equal(loc.locate({ repo: 'r', path: 'a.js', anchor: 'nope' }, 'T'), null);
  assert.deepEqual(loc.errors, ['锚点未命中 [T] r:a.js ← nope']);
  assert.equal(loc.locate({ repo: 'r', path: 'zz.js' }, 'T2'), null);
  assert.equal(loc.errors[1], '文件不存在 [T2] r:zz.js');
  assert.equal(loc.locate({ repo: 'nope', path: 'a.js' }, 'T3'), null);
});

test('组装：产出页面数据，行号、链接、淡色、占位都算好', () => {
  const { data, errors, warnings } = build(validInput());
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.equal(data.repos.admin.fileTpl, 'https://github.com/acme/demo-admin/blob/{sha}/{path}#L{line}');
  assert.equal(data.repos.admin.soft, '#e6eefb');
  assert.equal(data.repos.api.label, 'demo-api', '没有 label 时用仓库名');
  assert.equal(data.tabs[0].color, '#0052d9');
  assert.equal(data.tabs[0].features[0].tab, 'admin');
  assert.equal(data.tabs[0].features[0].code[0].path, 'src/views/user/index.jsx', '路径简写要展开成真实路径');
  assert.equal(data.tabs[0].features[0].code[0].line, 2);
  assert.deepEqual(data.tabs[1].timers[0].code, [{ repo: 'api', path: 'PushTask.java', line: 2, anchor: 'public void pushDaily' }]);
  assert.deepEqual(data.architecture.backend.chips, ['用户'], "chips: 'domains' 展开成业务域名");
  const sections = data.tabs[2].sections.map((s) => s.id + ':' + s.type);
  assert.deepEqual(sections, ['noentry:noentry', 'deprecated:deprecated', 'dead:dead', 'docs:docs', 'security:security'], '没有数据的段落不出现；类型名是小写的');
  const refs = data.tabs[2].sections[1].items[0].refs;
  assert.deepEqual(refs, [{ href: '#f/user', label: '管理后台 · 用户列表' }, { href: '#s/user', label: '后端 · 用户' }]);
});

test('组装：拦住无效输入', async (t) => {
  const cases = [
    ['功能 id 重复', (i) => { i.sources.admin.features.push({ ...i.sources.admin.features[0] }); }, /功能 id 重复：user/],
    ['功能引用了不存在的业务域', (i) => { i.sources.admin.features[0].domains = ['ghost']; }, /引用了不存在的业务域 ghost/],
    ['状态没有定义', (i) => { i.sources.admin.features[0].status = 'beta'; }, /状态没有定义：功能 user beta/],
    ['状态的语气非法', (i) => { i.config.statuses.offline.tone = 'loud'; }, /语气非法：offline loud/],
    ['颜色不是十六进制', (i) => { i.config.tabs[0].color = 'red'; }, /颜色格式不对：admin red/],
    ['页签 id 重复', (i) => { i.config.tabs.push({ ...i.config.tabs[0] }); }, /页签 id 重复或非法：admin/],
    ['页签 id 与总览冲突', (i) => { i.config.tabs[0].id = 'overview'; }, /页签 id 重复或非法：overview/],
    ['代码条目的仓库不存在', (i) => { i.sources.admin.features[0].code[0].repo = 'ghost'; }, /仓库不存在 \[功能 user\] ghost/],
    ['接口不存在', (i) => { i.sources.admin.features[0].api = ['GET /ghost']; }, /接口不存在 \[功能 user\] GET \/ghost/],
    ['接口方法不符', (i) => { i.sources.admin.features[0].api = ['POST /users/list']; }, /接口方法不符 .*POST \/users\/list.*GET/],
    ['接口写法不合规', (i) => { i.sources.admin.features[0].api = ['GET']; }, /接口写法不合规/],
    ['基线 commit 不存在', (i) => { i.io = memoryIo({}, ['api']); }, /基线 commit 不存在：api/],
    ['文档链接不存在', (i) => { i.sources.notes.docs[0].path = './ghost.md'; }, /文档链接不存在：.*ghost\.md/],
    ['已下线功能引用了不存在的条目', (i) => { i.sources.notes.deprecated[0].refs = ['f:ghost']; }, /引用了不存在的条目：f:ghost/],
    ['须知的段落名不认识', (i) => { i.sources.notes.order = ['noentry', 'bogus']; }, /未知的段落名：bogus/],
    ['访问方式缺字段', (i) => { delete i.config.access[0].local; }, /访问方式 管理后台 缺少 local/],
    ['一个端的使用方超过两个', (i) => { i.config.architecture.ends[0].roles = [{ title: 'a' }, { title: 'b' }, { title: 'c' }]; }, /使用方最多 2 个：管理后台/],
    ['架构图的端指向不存在的页签', (i) => { i.config.architecture.ends[0].href = '#ghost'; }, /链接目标不存在：.*#ghost/],
    ['定时任务的锚点未命中', (i) => { i.sources.api.timers[0].code[0].anchor = 'nope'; }, /锚点未命中 \[定时任务 到期提醒\]/],
  ];
  for (const [name, breakIt, re] of cases) {
    await t.test(name, () => {
      const input = validInput();
      breakIt(input);
      const { errors } = build(input);
      assert.ok(errors.some((e) => re.test(e)), `应报错 ${re}，实际：${JSON.stringify(errors)}`);
    });
  }
});

test('组装：没有接口来源时不校验接口，但给出警告', () => {
  const input = validInput();
  delete input.config.endpoints;
  const { errors, warnings } = build(input);
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /没有配置 endpoints/);
});

test('组装：接口来源也可以是一份现成的清单文件', () => {
  const input = validInput();
  input.config.endpoints = { list: ['GET /users/list', 'POST /users/add'] };
  input.sources.admin.features[0].api = ['POST /users/list'];
  const { errors } = build(input);
  assert.ok(errors.some((e) => /接口方法不符/.test(e)));
});

test('接口匹配：同时有参数化路径和具体路径时，具体路径不被参数化路径抢匹配（回归）', () => {
  const input = validInput();
  input.io.files['api:UserController.java'] = input.io.files['api:UserController.java']
    .replace('  @PostMapping("/add")', '  @GetMapping("/{id}")\n  public R one() {}\n  @PostMapping("/add")');
  input.sources.admin.features[0].api = ['POST /users/add', 'GET /users/42'];
  const { errors } = build(input);
  assert.deepEqual(errors, []);
  // 真的写错方法时仍然要拦住，并且报的是匹配到的声明里的方法
  input.sources.admin.features[0].api = ['DELETE /users/42'];
  assert.ok(build(input).errors.some((e) => /接口方法不符 .*DELETE \/users\/42，接口里声明的是 GET/.test(e)));
});

test('组装：代码入口只指到文件头时提醒写得更精确', () => {
  const input = validInput();
  const long = Array.from({ length: 400 }, (_, i) => 'line ' + i).join('\n');
  input.io = memoryIo({ ...input.io.files, 'admin:src/views/user/index.jsx': long });
  input.sources.admin.features[0].code = [{ repo: 'admin', path: 'v:user/index.jsx' }];
  const { errors, warnings } = build(input);
  assert.deepEqual(errors, []);
  assert.ok(warnings.some((w) => /代码入口只指到文件头：功能 user src\/views\/user\/index\.jsx（共 400 行）/.test(w)), `应有提醒，实际：${JSON.stringify(warnings)}`);
});

test('定位：锚点在文件里出现多处时按第一处定位，并提醒一次', () => {
  const input = validInput();
  input.io.files['admin:src/views/user/index.jsx'] = 'export default A\nconst x = 1\nexport default B';
  // 同一个锚点被两个功能引用，提醒不能重复
  input.sources.admin.features.push({ ...input.sources.admin.features[0], id: 'user2' });
  const { data, errors, warnings } = build(input);
  assert.deepEqual(errors, []);
  assert.equal(data.tabs[0].features[0].code[0].line, 1);
  const hits = warnings.filter((w) => /锚点在文件里出现 2 处，按第一处（第 1 行）定位：功能 user src\/views\/user\/index\.jsx ← export default/.test(w));
  assert.equal(hits.length, 1, `应提醒一次，实际：${JSON.stringify(warnings)}`);
});

test('组装：不写 status 就是 active；后端页签可以改「控制器」一栏的标题（非 Spring 的后端）', () => {
  const input = validInput();
  delete input.sources.admin.features[0].status;
  delete input.sources.api.domains[0].status;
  input.sources.api.controllerLabel = '路由';
  const { data, errors } = build(input);
  assert.deepEqual(errors, []);
  assert.equal(data.tabs[1].controllerLabel, '路由');
  const engine = require('../assets/engine.js').createEngine(data);
  const backend = engine.renderMain({ ...engine.initialState(), tab: 'api' });
  assert.ok(backend.includes('<h4>路由</h4>') && !backend.includes('<h4>控制器</h4>'), '标题应换成内容源里写的');
  assert.ok(backend.includes('<h4>使用它的功能</h4>'), '别的栏不受影响');
  // 这一栏留空时显示通用的「未列出」，不替项目下结论
  input.sources.api.domains[0].controllers = [];
  delete input.sources.api.controllerLabel;
  const plain = require('../assets/engine.js').createEngine(build(input).data).renderMain({ ...engine.initialState(), tab: 'api' });
  assert.ok(plain.includes('<h4>控制器</h4>') && plain.includes('<span class="rel-label">未列出</span>'));
});

test('组装：仓库没有托管平台时不带链接，页面仍能渲染', () => {
  const input = validInput();
  delete input.config.repos.admin.remote;
  input.config.repos.admin.remote = 'svn://x/y';
  const { errors } = build(input);
  assert.ok(errors.some((e) => /远程地址无法解析：admin "svn:\/\/x\/y"/.test(e)), '写了 remote 但解析不了，要报错');
  delete input.config.repos.admin.remote;
  const { data, errors: none, warnings } = build(input);
  assert.deepEqual(none, []);
  assert.deepEqual(warnings, []);
  assert.equal(data.repos.admin.fileTpl, null);
  assert.equal(data.repos.admin.commitTpl, null);
  const engineOf = (d) => require('../assets/engine.js').createEngine(d);
  const page = (d) => engineOf(d).renderMain({ ...engineOf(d).initialState(), tab: 'admin' }) + engineOf(d).renderBaseline();
  const mixed = page(data);
  assert.ok(mixed.includes('<span class="ctrl" title="src/views/user/index.jsx:2">'), '没有托管平台的仓库，代码路径不带链接，但仍显示完整路径和行号');
  assert.ok(mixed.includes('demo-admin <code>aaaaaaa</code> main'), '基线行只显示 commit，不链接');
  assert.ok(mixed.includes('点击文件路径可在代码托管平台上打开'), '还有别的仓库带链接时，保留点击提示');
  delete input.config.repos.api.remote;
  const all = page(build(input).data);
  assert.ok(all.includes('内容基于代码阅读，未在线上验证。') && !all.includes('点击文件路径可在代码托管平台上打开'), '全部仓库都没有托管平台时，不再提示点击');
});

test('组装：接口来源可以是多个仓库（每个服务一个仓）', () => {
  const input = validInput();
  input.config.repos.pay = { name: 'demo-pay', dir: '../../repos/pay', branch: 'main', sha: SHA, remote: 'github:acme/demo-pay' };
  input.io.files['pay:PayController.java'] = '@RestController\npublic class PayController {\n  @PostMapping("/pay/notify")\n  public void n() {}\n}';
  input.config.endpoints = { spring: { repo: ['api', 'pay'], include: 'Controller\\.java$' } };
  input.sources.admin.features[0].api = ['GET /users/list', 'POST /pay/notify'];
  assert.deepEqual(build(input).errors, []);
  input.sources.admin.features[0].api = ['GET /pay/notify'];
  assert.ok(build(input).errors.some((e) => /接口方法不符 .*GET \/pay\/notify，接口里声明的是 POST/), '另一个仓库里的声明也要参与校验');
  input.config.endpoints.spring.repo = ['api', 'ghost'];
  assert.ok(build(input).errors.some((e) => /endpoints\.spring 指向未配置的仓库：ghost/));
  // 有 context-path 或网关前缀时：页面上的完整路径 = 前缀 + 控制器里声明的路径
  input.config.endpoints.spring.repo = 'api';
  input.config.endpoints.spring.prefix = '/gateway/';
  input.sources.admin.features[0].api = ['GET /gateway/users/list'];
  input.sources.api.domains[0].api = ['GET /gateway/users/list'];
  assert.deepEqual(build(input).errors, []);
  input.sources.admin.features[0].api = ['GET /users/list'];
  assert.ok(build(input).errors.some((e) => /接口不存在 .*GET \/users\/list/), '不带前缀的写法要对不上');
  input.config.endpoints.spring.prefix = 'gateway';
  assert.ok(build(input).errors.some((e) => /endpoints\.spring\.prefix 要以 \/ 开头：gateway/));
});

// ---------- 以下各条对应一次代码审查里复现过的问题 ----------

const springOf = (lines) => {
  const map = lib.collectSpringEndpoints(() => ['UserController.java'], () => lines.join('\n'), /Controller\.java$/);
  return Object.fromEntries([...map].map(([p, ms]) => [p, [...ms].sort().join('/')]));
};

test('Spring 接口清单：跨行的注解、数组路径、path =、与类声明同行的注解都要认（回归：这些写法会解析出错误的路径）', () => {
  // 类上的 path =
  assert.deepEqual(springOf(['@RequestMapping(path = "/users")', 'public class UserController {', '  @GetMapping("/list")', '}']), { '/users/list': 'GET' });
  // 注解跨行
  assert.deepEqual(springOf(['@RequestMapping("/users")', 'public class UserController {', '  @GetMapping(', '      value = "/list"', '  )', '}']), { '/users/list': 'GET' });
  // 数组：方法级
  assert.deepEqual(springOf(['@RequestMapping("/users")', 'public class UserController {', '  @GetMapping({"/a", "/b"})', '  @PostMapping(path = {"/c", "/d"})', '}']), { '/users/a': 'GET', '/users/b': 'GET', '/users/c': 'POST', '/users/d': 'POST' });
  // 数组：类级，每个根路径都要和方法路径组合
  assert.deepEqual(springOf(['@RequestMapping(value = {"/a", "/b"})', 'public class UserController {', '  @GetMapping("/list")', '}']), { '/a/list': 'GET', '/b/list': 'GET' });
  // 注解和类声明在同一行：它是类级根路径，不是方法
  assert.deepEqual(springOf(['@RestController @RequestMapping("/users") public class UserController {', '  @GetMapping("/list")', '}']), { '/users/list': 'GET' });
  // 只写了 method 的 @RequestMapping 落在类级根路径上
  assert.deepEqual(springOf(['@RequestMapping("/users")', 'public class UserController {', '  @RequestMapping(method = RequestMethod.DELETE)', '}']), { '/users': 'DELETE' });
  // 路径不带前导斜杠时，在拼接处补上
  assert.deepEqual(springOf(['@RequestMapping("users")', 'public class UserController {', '  @GetMapping("list")', '}']), { '/users/list': 'GET' });
  // 字符串里的同名文字不是注解
  assert.deepEqual(springOf(['@RequestMapping("/users")', 'public class UserController {', '  String tip = "@DeleteMapping(\\"/nope\\")";', '  @GetMapping("/list")', '}']), { '/users/list': 'GET' });
  // 带参数的注解里出现括号和引号时不截断
  assert.deepEqual(springOf(['@RequestMapping("/users")', 'public class UserController {', '  @GetMapping(value = "/search", produces = "application/json")', '}']), { '/users/search': 'GET' });
});

test('接口匹配：根路径、* 和 ** 通配（回归：GET / 被判成写法不合规，/files/** 匹配不到具体路径）', () => {
  assert.deepEqual(lib.parseApi('GET /'), { method: 'GET', path: '/' });
  const declared = new Map([['/', new Set(['GET'])], ['/files/**', new Set(['GET'])], ['/books/*', new Set(['GET'])], ['/img/*.png', new Set(['GET'])], ['/users/{id}', new Set(['GET'])]]);
  const verdict = (api) => { const a = lib.parseApi(api); for (const [p, ms] of declared) { const v = lib.apiVerdict(p, ms, a); if (v !== null) return v; } return null; };
  assert.equal(verdict('GET /'), 'ok');
  assert.equal(verdict('POST /'), 'method');
  assert.equal(verdict('GET /a'), null);
  assert.equal(verdict('GET /files/a/b/c.png'), 'ok');
  assert.equal(verdict('GET /files'), 'ok', '** 也可以匹配零段');
  assert.equal(verdict('GET /books/42'), 'ok');
  assert.equal(verdict('GET /books/42/reviews'), null);
  assert.equal(verdict('GET /img/a.png'), 'ok');
  assert.equal(verdict('GET /img/a.jpg'), null);
  assert.equal(verdict('GET /img/a/b.png'), null);
});

test('组装：有前缀时，不带前导斜杠的映射也能对上（回归：拼出 /apiusers/list）', () => {
  const input = validInput();
  input.io.files['api:UserController.java'] = '@RequestMapping("users")\npublic class UserController {\n  @GetMapping("/list")\n  public R list() {}\n}';
  input.config.endpoints.spring.prefix = '/api';
  input.sources.admin.features[0].api = ['GET /api/users/list'];
  input.sources.api.domains[0].api = ['GET /api/users/list'];
  assert.deepEqual(build(input).errors, []);
});

test('组装：没写 output 时，文档链接按地图目录（产物的默认位置）校验（回归：按上一级目录校验）', () => {
  const input = validInput();
  delete input.config.output;
  const asked = [];
  input.io.exists = (p) => { asked.push(p); return p === '/map/README.md'; };
  assert.deepEqual(build(input).errors, []);
  assert.ok(asked.length > 0 && asked.every((p) => p === '/map/README.md'), `应按 /map 找文档，实际找了：${JSON.stringify(asked)}`);
});

test('组装：字段缺失或为 null 时登记成错误，不抛异常（回归：构建以 TypeError 崩溃）', () => {
  const cases = [
    ['config 不是对象', (i) => { i.config = null; }, /没有导出一个对象/],
    ['文档没有 path', (i) => { i.sources.notes.docs = [{ title: 'README' }]; }, /相关文档 缺少 path/],
    ['处理口径的文档没有 path', (i) => { i.sources.notes.deprecated[0].doc = { title: 'README' }; }, /文档链接缺少路径/],
    ['代码条目没有 path', (i) => { i.sources.admin.features[0].code = [{ repo: 'admin' }]; }, /代码条目缺少 path/],
    ['代码条目是 null', (i) => { i.sources.admin.features[0].code = [null]; }, /代码条目\s*第 1 项不是对象/],
    ['锚点不是字符串', (i) => { i.sources.admin.features[0].code[0].anchor = 42; }, /锚点必须是字符串/],
    ['仓库配置是 null', (i) => { i.config.repos.api = null; }, /仓库配置不是对象：api/],
    ['commit 不是字符串', (i) => { i.config.repos.api.sha = 123456; }, /commit 必须是 40 位完整哈希/],
    ['功能是 null', (i) => { i.sources.admin.features.push(null); }, /功能列表\s*第 2 项不是对象/],
    ['状态配置是 null', (i) => { i.config.statuses.offline = null; }, /状态配置不是对象/],
    ['访问方式是 null', (i) => { i.config.access.push(null); }, /访问方式列表\s*第 2 项不是对象/],
    ['架构图的端是 null', (i) => { i.config.architecture.ends.push(null); }, /architecture\.ends 第 2 项不是对象/],
    ['定时任务缺字段', (i) => { i.sources.api.timers.push({ name: '只有名字' }); }, /定时任务 缺少 cron/],
  ];
  for (const [name, breakIt, re] of cases) {
    const input = validInput();
    breakIt(input);
    let out;
    assert.doesNotThrow(() => { out = build(input); }, name);
    assert.ok(out.errors.some((e) => re.test(e)), `${name}：应报错 ${re}，实际：${JSON.stringify(out.errors)}`);
  }
});

test('站内链接：带段落的链接要指向真实存在的段落（回归：只看页签在不在，#overview/arch 还被误拒）', () => {
  const problems = (href) => { const input = validInput(); input.config.architecture.backend.href = href; return build(input).errors; };
  assert.deepEqual(problems('#api'), []);
  assert.deepEqual(problems('#api/domains'), []);
  assert.deepEqual(problems('#api/timers'), []);
  assert.deepEqual(problems('#overview/arch'), []);
  assert.deepEqual(problems('#overview/access'), []);
  assert.deepEqual(problems('#overview/nope'), ['链接目标不存在：architecture.backend#overview/nope']);
  assert.deepEqual(problems('#api/nope'), ['链接目标不存在：architecture.backend#api/nope']);
  // 功能页签的段落是分组名，可以写原文，也可以写编码后的形式
  assert.deepEqual(problems('#admin/用户'), []);
  assert.deepEqual(problems('#admin/%E7%94%A8%E6%88%B7'), []);
  assert.deepEqual(problems('#admin/没有这个分组'), ['链接目标不存在：architecture.backend#admin/没有这个分组']);
  // 后端页签没有 WebSocket 时，#api/sockets 没有可定位的段落
  assert.deepEqual(problems('#api/sockets'), ['链接目标不存在：architecture.backend#api/sockets']);
});

test('须知：条目的必填字段要校验，只能有一个须知页签（回归：缺字段的内容静默进入产物）', () => {
  const input = validInput();
  input.sources.notes.noEntry = [{ status: 'offline' }];
  input.sources.notes.deprecated = [{ name: '旧报表' }];
  input.sources.notes.docs = [{ path: './README.md' }];
  input.sources.notes.dead = [{ repo: 'admin', path: 'src/views/old.jsx' }];
  const { errors } = build(input);
  for (const re of [/无入口功能 缺少 name/, /无入口功能 缺少 desc/, /已下线功能 缺少 summary/, /已下线功能 缺少 policy/, /相关文档 缺少 title/, /无入口文件 缺少 note/]) {
    assert.ok(errors.some((e) => re.test(e)), `应报错 ${re}，实际：${JSON.stringify(errors)}`);
  }
  const two = validInput();
  two.config.tabs.push({ id: 'notes2', name: '须知二', kind: 'notes', source: './content.notes2.js' });
  two.sources.notes2 = {};
  assert.ok(build(two).errors.some((e) => /只能有一个 notes 页签/.test(e)));
});

test('仓库读不了时报真实原因，这个仓库的条目不再逐条报「不存在」（回归：目录不存在被报成 commit 不存在、文件不存在）', () => {
  const input = validInput();
  // io 抛错表示这个仓库根本读不了（目录不存在、不是 git 仓库），和「基线里没有这个 commit」是两回事
  const boom = () => { throw new Error('/x/api 读不了：fatal: not a git repository'); };
  const base = input.io;
  input.io = { ...base, commitExists: (repo) => (repo === 'api' ? boom() : true), readFile: (repo, file) => (repo === 'api' ? boom() : base.readFile(repo, file)), listFiles: (repo) => (repo === 'api' ? boom() : base.listFiles(repo)) };
  const { data, errors } = build(input);
  assert.deepEqual(errors, ['仓库目录读不了：api（/x/api 读不了：fatal: not a git repository）']);
  // 其余内容照常组装，不能因为一个仓库读不了就丢掉整份地图
  assert.deepEqual(data.tabs.map((t) => t.id), ['admin', 'api', 'notes']);
  assert.equal(data.tabs[0].features[0].code[0].line, 2);
});

test('基线 commit 不存在时只报这一处，不再给这个仓库的每个代码条目都报「文件不存在」（回归）', () => {
  const { errors } = build({ ...validInput(), io: memoryIo({}, ['api']) });
  assert.deepEqual(errors.filter((e) => /api/.test(e)), [`基线 commit 不存在：api ${SHA}（先 fetch，或改成已有的 commit）`]);
});

test('代码条目：Windows 风格的反斜杠路径按 / 处理（回归：被判成文件不存在）', () => {
  const input = validInput();
  input.sources.admin.features[0].code = [{ repo: 'admin', path: 'src\\views\\user\\index.jsx', anchor: 'export default' }];
  const { data, errors } = build(input);
  assert.deepEqual(errors, []);
  assert.equal(data.tabs[0].features[0].code[0].path, 'src/views/user/index.jsx');
});

// ---------- 以下各条对应复审里复现过的问题 ----------

test('组装：接口来源写错时要报错，不能悄悄关掉接口校验（回归：拼错 repo 之后三道检查全绿）', () => {
  for (const endpoints of [{ spring: { repositories: 'api' } }, { spring: {} }, { spring: { repo: [] } }]) {
    const input = validInput();
    input.config.endpoints = endpoints;
    input.sources.admin.features[0].api = ['GET /this-endpoint-does-not-exist'];
    const { errors, warnings } = build(input);
    assert.deepEqual(errors, ['endpoints.spring 缺少 repo：写仓库 id 或仓库 id 的数组'], JSON.stringify(endpoints));
    assert.deepEqual(warnings, [], '报了配置错误，就不再提醒「没有配置 endpoints」');
  }
});

test('组装：列表写成对象、内容文件导出数组时要报错，不能静默丢掉整页签或整条数据（回归）', () => {
  const cases = [
    ['features 写成对象', (i) => { i.sources.admin.features = { user: i.sources.admin.features[0] }; }, /内容文件 admin 的 features 必须是数组（现在写成了对象）/],
    ['code 写成单个对象', (i) => { i.sources.admin.features[0].code = i.sources.admin.features[0].code[0]; }, /内容文件 admin 的 features 第 1 项的 code 必须是数组/],
    ['steps 写成一句话', (i) => { i.sources.admin.features[0].steps = '用户 › 列表'; }, /features 第 1 项的 steps 必须是数组/],
    ['refs 里不是字符串', (i) => { i.sources.notes.deprecated[0].refs = [42]; }, /refs 第 1 项必须是字符串（现在写成了数字）/],
    ['内容文件导出数组', (i) => { i.sources.notes = [1, 2]; }, /内容文件 notes（\.\/content\.notes\.js）必须导出一个对象/],
    ['tabs 不是数组', (i) => { i.config.tabs = { admin: i.config.tabs[0] }; }, /config\.js 的 tabs 必须是数组/],
    ['架构图的 ends 不是数组', (i) => { i.config.architecture.ends = { a: 1 }; }, /config\.js 的 architecture 的 ends 必须是数组/],
  ];
  for (const [name, breakIt, re] of cases) {
    const input = validInput();
    breakIt(input);
    let out;
    assert.doesNotThrow(() => { out = build(input); }, name);
    assert.ok(out.errors.some((e) => re.test(e)), `${name}：应报错 ${re}，实际：${JSON.stringify(out.errors)}`);
  }
});

test('组装：文字字段写成数字或对象时要报错（回归：业务域的 name 写成数字，构建和自检都过，页面白屏）', () => {
  const cases = [
    ['业务域的 name 是数字', (i) => { i.sources.api.domains[0].name = 2024; }, /内容文件 api 的 domains 第 1 项的 name 必须是字符串（现在写成了数字）/],
    ['功能的 desc 是对象', (i) => { i.sources.admin.features[0].desc = { text: 'x' }; }, /内容文件 admin 的 features 第 1 项的 desc 必须是字符串（现在写成了对象）/],
    ['页签的 name 是数字', (i) => { i.config.tabs[0].name = 1; }, /config\.js 的 tabs 第 1 项的 name 必须是字符串/],
    ['架构图端的说明里有数字', (i) => { i.config.architecture.ends[0].lines = [2026]; }, /lines 第 1 项必须是字符串（现在写成了数字）/],
    ['功能的 api 里有数字', (i) => { i.sources.admin.features[0].api = [42]; }, /api 第 1 项必须是字符串/],
    ['仓库的 dir 是数字', (i) => { i.config.repos.api.dir = 42; }, /config\.js 的 repos 的 api 的 dir 必须是字符串/],
    ['处理口径的文档名是数字', (i) => { i.sources.notes.deprecated[0].doc.title = 7; }, /doc 的 title 必须是字符串/],
  ];
  for (const [name, breakIt, re] of cases) {
    const input = validInput();
    breakIt(input);
    const { errors } = build(input);
    assert.ok(errors.some((e) => re.test(e)), `${name}：应报错 ${re}，实际：${JSON.stringify(errors)}`);
  }
  // 不写（undefined 或 null）的文字字段照旧表示「没有」
  const input = validInput();
  input.sources.admin.features[0].notes = null;
  input.sources.api.domains[0].status = undefined;
  assert.deepEqual(build(input).errors, []);
});

test('组装：include 不是合法的正则时照常报错，哪怕仓库的基线暂时读不到（回归：要等目录修好才冒出来）', () => {
  const input = validInput();
  input.config.endpoints.spring.include = '[';
  input.io = memoryIo({}, ['api']);
  assert.ok(build(input).errors.some((e) => /endpoints\.spring\.include 不是合法的正则：\[/.test(e)));
});

test('Spring 接口清单：一个文件里有多个类时各算各的（回归：辅助类在前会记错路径，第二个类的映射被算成第一个类的方法）', () => {
  // 辅助类在前：真正的控制器在后面
  assert.deepEqual(springOf(['class Dto { int id; }', '@RestController', '@RequestMapping("/books")', 'public class BookController {', '  @GetMapping("/list")', '  public R list() {}', '}']), { '/books/list': 'GET' });
  // 两个控制器：后面的不能借用前面的根路径
  assert.deepEqual(springOf(['@RestController @RequestMapping("/books") public class BookController {', '  @GetMapping("/list") public R list() {}', '}', '@RestController @RequestMapping("/users") public class UserController {', '  @PostMapping("/add") public R add() {}', '}']), { '/books/list': 'GET', '/users/add': 'POST' });
  // 嵌套类里的映射不算外层类的
  assert.deepEqual(springOf(['@RestController @RequestMapping("/books") public class BookController {', '  @GetMapping("/list") public R list() {}', '  static class Inner {', '    @GetMapping("/inner") public R inner() {}', '  }', '}']), { '/books/list': 'GET', '/inner': 'GET' });
  // 类级根路径只认紧挨着类声明的那一个：上一个类的方法上的注解不算
  assert.deepEqual(springOf(['@RequestMapping("/a") public class A {', '  @GetMapping("/x") public R x() {}', '}', 'class Helper {', '  @GetMapping("/y") public R y() {}', '}']), { '/a/x': 'GET', '/y': 'GET' });
  // 方法里的匿名类、代码块里的映射不算
  assert.deepEqual(springOf(['@RequestMapping("/a") public class A {', '  Object o = new Object() {', '    @GetMapping("/anon") public void anon() {}', '  };', '  { @GetMapping("/block") void x() {} }', '  @GetMapping("/x") public R x() {}', '}']), { '/a/x': 'GET' });
});

// ---------- 以下各条对应第三轮复审里复现过的问题 ----------

test('组装：文字字段写成数组时要报错（回归：name 写成数组渲染成逗号串，dir 写成数组后产物里出现 null、自检崩溃）', () => {
  const cases = [
    ['功能的 name 是数组', (i) => { i.sources.admin.features[0].name = ['用户列表', '详情']; }, /features 第 1 项的 name 必须是字符串，不能是数组/],
    ['仓库的 dir 是数组', (i) => { i.config.repos.api.dir = ['../../repos/api']; }, /repos 的 api 的 dir 必须是字符串，不能是数组/],
    ['output 是数组', (i) => { i.config.output = ['../功能地图.html']; }, /config\.js 的 output 必须是字符串，不能是数组/],
    ['代码条目的 repo 是数组', (i) => { i.sources.admin.features[0].code[0].repo = ['admin']; }, /repo 必须是字符串，不能是数组/],
    ['安全说明是对象', (i) => { i.sources.notes.securityNote = { text: 'x' }; }, /securityNote 必须是字符串（现在写成了对象）/],
  ];
  for (const [name, breakIt, re] of cases) {
    const input = validInput();
    breakIt(input);
    const { errors } = build(input);
    assert.ok(errors.some((e) => re.test(e)), `${name}：应报错 ${re}，实际：${JSON.stringify(errors)}`);
  }
  // 就算有代码条目没定位出来，进页面的列表里也不能有 null
  const input = validInput();
  input.config.repos.admin.dir = [];
  input.io = memoryIo({}, []);
  const out = build(input);
  assert.ok(out.errors.length > 0);
  assert.ok(JSON.stringify(out.data).includes('null') === false || !/"code":\[null\]/.test(JSON.stringify(out.data)), '代码列表里不能出现 null');
});

test('组装：功能和业务域的 api 必须是数组，访问方式的 api 必须是一段文字（回归：api 写成字符串后接口既不校验也不显示）', () => {
  const at = (breakIt, re) => { const input = validInput(); breakIt(input); const { errors } = build(input); assert.ok(errors.some((e) => re.test(e)), `应报错 ${re}，实际：${JSON.stringify(errors)}`); };
  at((i) => { i.sources.admin.features[0].api = 'GET /users/list'; }, /内容文件 admin 的 features 第 1 项的 api 必须是数组/);
  at((i) => { i.sources.api.domains[0].api = 'GET /users/list'; }, /内容文件 api 的 domains 第 1 项的 api 必须是数组/);
  at((i) => { i.config.access[0].api = ['https://api.example.com']; }, /config\.js 的 access 第 1 项的 api 必须是字符串/);
});

test('组装：内容文件里有当前页签不会读取的字段时提醒（回归：feature 少个 s、kind 放错时整块内容静默消失，三道检查全绿）', () => {
  const typo = validInput();
  typo.sources.admin.feature = typo.sources.admin.features;
  delete typo.sources.admin.features;
  const { warnings } = build(typo);
  assert.ok(warnings.some((w) => /内容文件 admin（\.\/content\.admin\.js）的 feature 不会被使用：features 页签只认 intro、features$/.test(w)), JSON.stringify(warnings));
  assert.ok(warnings.some((w) => /内容文件 admin（\.\/content\.admin\.js）里没有 features 页签要读的内容（features），页签会是空的/.test(w)), JSON.stringify(warnings));
  // 须知的内容放进了功能页签
  const misplaced = validInput();
  misplaced.sources.admin = { noEntry: misplaced.sources.notes.noEntry };
  const second = build(misplaced).warnings;
  assert.ok(second.some((w) => /内容文件 admin（\.\/content\.admin\.js）的 noEntry 不会被使用/.test(w)), JSON.stringify(second));
  assert.ok(second.some((w) => /页签会是空的/.test(w)), JSON.stringify(second));
  // 写对了的内容文件没有这种提醒
  const { warnings: none } = build(validInput());
  assert.deepEqual(none, []);
});

test('Spring 接口清单：类级根路径和类声明之间夹着带数组参数的注解时，根路径不能丢（回归：@CrossOrigin(origins = {"*"}) 之后接口被报不存在）', () => {
  for (const between of ['@SuppressWarnings({"unchecked"})', '@CrossOrigin(origins = {"*"})', '@Api(tags = {"用户"})', '@CrossOrigin(origins = "*", maxAge = 3600)']) {
    assert.deepEqual(springOf([`@RequestMapping("/users") ${between}`, 'public class UserController {', '  @GetMapping("/list")', '}']), { '/users/list': 'GET' }, between);
  }
});

test('Spring 接口清单：文本块（"""…"""）里的引号、网址、注释符号和代码样例都不影响解析（回归：整个控制器的接口丢失，或凭空造出接口）', () => {
  const withBody = (...body) => ['@RestController', '@RequestMapping("/users")', 'public class UserController {', ...body, '  @GetMapping("/list")', '  public R list() {}', '}'];
  const only = { '/users/list': 'GET' };
  // 文本块里的代码样例与注释符号
  assert.deepEqual(springOf(withBody('  static final String DOC = """', '    示例 class Fake { @GetMapping("/fake") } /* 不是接口 */ // 也不是', '    """;')), only);
  // 文本块里带引号的 JSON 和网址
  assert.deepEqual(springOf(withBody('  String json() {', '    return """', '      {"url": "http://x.test/a", "q": "v"}', '      """;', '  }')), only);
  // 单引号与 --
  assert.deepEqual(springOf(withBody('  static final String SQL = """', "    select * from t where a = 'x' -- @DeleteMapping(\"/no\")", '    """;')), only);
  // 结束的三个引号前面是转义时不提前结束；文本块后面的普通字符串照常被抹掉
  assert.deepEqual(springOf(withBody('  static final String T = """', '    a\\"""b', '    """ + "@GetMapping(\\"/no\\")";', '  @GetMapping("/list") public R list() {}')), only);
});

test('Spring 接口清单：类名是中文时照样认（回归：整个类被跳过）', () => {
  assert.deepEqual(springOf(['@RestController', '@RequestMapping("/users")', 'public class 用户控制器 {', '  @GetMapping("/list")', '  public R list() {}', '}']), { '/users/list': 'GET' });
});

test('架构图：{count:页签id} 要指向功能页签，站内链接可以指向总览（回归：写错 id 静默留下占位符；#overview 被误拒）', () => {
  const count = (line) => { const input = validInput(); input.config.architecture.ends[0].lines = [line]; return build(input); };
  assert.deepEqual(count('{count:admin}').errors, []);
  for (const line of ['{count:ghost}', '{count:api}', '{count:notes}']) {
    const { errors, data } = count(line);
    assert.ok(errors.some((e) => /架构图里 \{count:[\w-]+\} 指向的页签不存在，或不是功能页签：管理后台/.test(e)), `${line} 应报错，实际：${JSON.stringify(errors)}`);
  }
  const href = (where) => { const input = validInput(); input.config.architecture.backend.href = where; return build(input).errors; };
  assert.deepEqual(href('#overview'), []);
  assert.deepEqual(href('#nope'), ['链接目标不存在：architecture.backend#nope']);
});

// ---------- 业务流程 ----------

// 在最小可用的输入上加一个流程页签；各个测试在它上面制造一种情况
function flowsInput() {
  const input = validInput();
  input.config.tabs.push({ id: 'flows', name: '业务流程', kind: 'flows', source: './content.flows.js', color: '#5b32b5', desc: '按先后顺序串起各端的操作' });
  input.sources.flows = {
    intro: '流程说明',
    flows: [{ id: 'user', name: '用户：从新建到登录', desc: '运营新建用户后，用户在小程序补全资料', steps: [{ ref: 'f:user', text: '运营新建用户' }, { ref: 's:user', text: '系统保存用户资料' }], notes: '容易踩的点' }],
  };
  return input;
}

test('流程：步骤只存引用；页签写在功能页签前面时，引用照样校验，页签顺序按 config.tabs', () => {
  const input = flowsInput();
  input.config.tabs.unshift(input.config.tabs.pop());
  const { data, errors, warnings } = build(input);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(data.tabs.map((t) => t.id), ['flows', 'admin', 'api', 'notes'], '页签顺序按 config.tabs，不按处理顺序');
  const [flow] = data.tabs[0].flows;
  assert.equal(flow.tab, 'flows');
  assert.deepEqual(flow.steps, [{ text: '运营新建用户', kind: 'f', id: 'user' }, { text: '系统保存用户资料', kind: 's', id: 'user' }]);
  assert.equal(flow.notes, '容易踩的点');
});

test('流程：步骤必须指向已有的功能或业务域，至少两步；缺字段和类型写错都要报出来', async (t) => {
  const cases = [
    ['引用了不存在的功能', (i) => { i.sources.flows.flows[0].steps[0].ref = 'f:ghost'; }, /流程 user第 1 步引用了不存在的条目：f:ghost（写成 f:功能id 或 s:业务域id）/],
    ['引用少了前缀', (i) => { i.sources.flows.flows[0].steps[0].ref = 'user'; }, /流程 user第 1 步引用了不存在的条目：user/],
    ['引用了不存在的业务域', (i) => { i.sources.flows.flows[0].steps[1].ref = 's:ghost'; }, /流程 user第 2 步引用了不存在的条目：s:ghost/],
    ['只有一步', (i) => { i.sources.flows.flows[0].steps.pop(); }, /流程 user至少要有 2 步/],
    ['流程 id 重复', (i) => { i.sources.flows.flows.push({ ...i.sources.flows.flows[0] }); }, /流程 id 重复：user/],
    ['流程 id 非法', (i) => { i.sources.flows.flows[0].id = 'User'; }, /流程 id 非法：User/],
    ['缺少 desc', (i) => { delete i.sources.flows.flows[0].desc; }, /流程 user 缺少 desc/],
    ['步骤缺少 text', (i) => { delete i.sources.flows.flows[0].steps[0].text; }, /流程 user第 1 步 缺少 text/],
    ['flows 写成了对象', (i) => { i.sources.flows.flows = {}; }, /内容文件 flows 的 flows 必须是数组（现在写成了对象）/],
    // steps 在功能里是字符串的数组：流程里写成同样的形状不能被当成合法
    ['steps 写成了字符串', (i) => { i.sources.flows.flows[0].steps = '一步'; }, /内容文件 flows 的 flows 第 1 项的 steps 必须是数组（现在写成了一段文字）/],
    ['步骤写成了字符串', (i) => { i.sources.flows.flows[0].steps = ['一步', '两步']; }, /流程 user的步骤列表 第 1 项不是对象/],
    ['text 写成了数字', (i) => { i.sources.flows.flows[0].steps[0].text = 42; }, /steps 第 1 项的 text 必须是字符串（现在写成了数字）/],
    ['ref 写成了对象', (i) => { i.sources.flows.flows[0].steps[0].ref = { id: 'user' }; }, /steps 第 1 项的 ref 必须是字符串（现在写成了对象）/],
  ];
  for (const [name, breakIt, re] of cases) {
    await t.test(name, () => {
      const input = flowsInput();
      breakIt(input);
      let out;
      assert.doesNotThrow(() => { out = build(input); }, name);
      assert.ok(out.errors.some((e) => re.test(e)), `应报错 ${re}，实际：${JSON.stringify(out.errors)}`);
    });
  }
});

test('流程：内容文件里放了别的页签的字段时提醒；#overview/start 是合法的站内链接', () => {
  const input = flowsInput();
  input.sources.flows.features = input.sources.admin.features;
  const { warnings } = build(input);
  assert.ok(warnings.some((w) => /内容文件 flows（\.\/content\.flows\.js）的 features 不会被使用：flows 页签只认 intro、flows$/.test(w)), JSON.stringify(warnings));
  const other = validInput();
  other.config.architecture.backend.href = '#overview/start';
  assert.deepEqual(build(other).errors, []);
});
