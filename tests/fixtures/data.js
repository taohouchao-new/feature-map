'use strict';
// 引擎测试用的最小数据集：一个流程页签、两个功能页签、一个后端页签、一个须知页签。
const SHA = 'a'.repeat(40);
const repo = (name, color) => ({
  name, branch: 'main', sha: SHA, short: SHA.slice(0, 7), color,
  web: `https://github.com/acme/${name}`,
  fileTpl: `https://github.com/acme/${name}/blob/{sha}/{path}#L{line}`,
  commitTpl: `https://github.com/acme/${name}/commit/{sha}`,
});
const code = (r, path, line) => ({ repo: r, path, line, anchor: 'export default' });
const feature = (id, tab, group, name, status, domains) => ({
  id, tab, group, name, status, domains,
  desc: `${name}的说明`, steps: [group, name], effect: '进去之后能做的事',
  code: [code(tab, `src/views/${id}.jsx`, 10)], api: ['GET /api/users'], notes: '',
});

module.exports = {
  title: '示例平台 · 功能地图', brand: '示例平台', generatedAt: '2026-01-01',
  repos: { admin: repo('demo-admin', '#0052d9'), app: repo('demo-app', '#0e8a5f'), api: repo('demo-api', '#b45309') },
  statuses: {
    offline: { label: '已下线', tone: 'neutral' }, 'no-ui': { label: '无界面入口', tone: 'warn' },
    switch: { label: '受开关控制', tone: 'accent' }, vendor: { label: '外部团队维护', tone: 'danger' },
  },
  tabs: [
    {
      id: 'admin', name: '管理后台', kind: 'features', color: '#0052d9', desc: '运营人员使用', intro: '管理后台的说明',
      features: [feature('admin-user', 'admin', '用户', '用户列表', 'active', ['user']), feature('admin-report', 'admin', '报表', '旧报表', 'offline', ['stats'])],
    },
    {
      id: 'app', name: '小程序', kind: 'features', color: '#0e8a5f', desc: '微信用户使用', intro: '小程序的说明',
      features: [feature('app-home', 'app', '首页', '首页', 'switch', ['stats']), feature('app-profile', 'app', '我的', '个人资料', 'active', ['user'])],
    },
    {
      id: 'api', name: '后端', kind: 'backend', color: '#b45309', desc: '给两端提供同一套接口', intro: '后端的说明',
      domains: [
        { id: 'user', name: '用户', status: 'active', desc: '用户资料', controllers: ['UserController'], api: ['GET /api/users'], code: [code('api', 'UserController.java', 3)], notes: '' },
        { id: 'stats', name: '统计', status: 'offline', desc: '旧统计', controllers: [], api: [], code: [code('api', 'StatsController.java', 3)], notes: '' },
      ],
      timers: [{ name: '到期提醒', cron: '每天 09:00', desc: '给逾期未还的读者发提醒', code: [code('api', 'PushTask.java', 5)] }],
      timerNotes: '', sockets: [{ path: '/ws/notice/*', name: '通知', desc: '审核结果实时推送' }], socketNotes: '', socketCode: [],
    },
    {
      id: 'notes', name: '接手须知', kind: 'notes',
      sections: [
        { id: 'noentry', title: '找不到入口的功能', type: 'noentry', items: [{ name: '实时通知', status: 'vendor', desc: '小程序端还没有接收推送的页面', code: [code('api', 'WsConfig.java', 7)] }] },
        { id: 'deprecated', title: '已下线的功能', type: 'deprecated', items: [{ name: '旧报表', summary: '已经下线', policy: '引用 ADR 1 即可', refs: [{ href: '#f/admin-report', label: '管理后台 · 旧报表' }], doc: { title: 'ADR 1', href: '../adr/1.md' } }] },
        { id: 'conventions', title: '通用约定', type: 'conventions', items: [{ title: '共用接口', text: '两端调同一套接口' }] },
        { id: 'dead', title: '没有入口的页面与代码', type: 'dead', items: [{ code: code('app', 'src/pages/old.vue', 1), note: '没有引用' }], notes: [] },
        { id: 'docs', title: '相关文档', type: 'docs', items: [{ title: 'README', href: '../../README.md', desc: '' }] },
        { id: 'security', title: '安全说明', type: 'security', text: '安全问题单独登记' },
      ],
    },
    {
      id: 'flows', name: '业务流程', kind: 'flows', color: '#5b32b5', desc: '跨端的操作按先后顺序串起来', intro: '流程页签的说明',
      // 步骤里只存引用（kind + id）：端名、链接文字和状态标签由引擎从目标上取
      flows: [
        { id: 'user-flow', tab: 'flows', name: '用户：从新建到登录', desc: '运营在后台新建用户，用户在小程序补全资料', notes: '',
          steps: [{ text: '运营新建用户', kind: 'f', id: 'admin-user' }, { text: '系统保存用户资料', kind: 's', id: 'user' }, { text: '用户首次登录后填写资料', kind: 'f', id: 'app-profile' }] },
      ],
    },
  ],
  architecture: {
    backend: { title: '后端 · API', lines: ['demo-api'], href: '#api', chips: ['用户', '统计'] },
    ends: [
      { title: '管理后台', lines: ['React · demo-admin'], color: '#0052d9', href: '#admin', roles: [{ title: '运营人员', lines: ['浏览器'] }], edge: 'HTTPS · /api/**' },
      { title: '小程序', lines: ['uni-app · demo-app'], color: '#0e8a5f', href: '#app', roles: [{ title: '微信用户', lines: ['微信'] }], edge: '/test-api' },
    ],
    externals: [{ title: 'MySQL、Redis', lines: ['数据'] }, { title: '微信', lines: ['登录'], bidirectional: true }],
  },
  access: [{ end: '管理后台', color: '#0052d9', online: 'https://admin.example.com', api: 'https://api.example.com', local: 'npm run dev', localNote: '', pre: 'Node' }],
};
