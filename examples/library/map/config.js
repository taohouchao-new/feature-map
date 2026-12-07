'use strict';
// 示例的基线 commit 由 setup.js 写进 baseline.json，这样示例可以反复初始化。
// 真实项目里把 sha 直接写在这里即可。
const baseline = require('./baseline.json');

module.exports = {
  title: '星河图书 · 功能地图',
  brand: '星河图书',
  output: '功能地图.html', // 相对本文件所在目录
  // 须知页签最后一行「维护本页」。不写时显示通用说明
  maintain: '本页是构建产物，不要直接修改。内容在 examples/library/map/（config.js 加各页签的内容文件），在技能目录下运行 node scripts/build.js examples/library/map 重新生成。',

  // 参与定位的代码仓。dir 是本地目录，remote 决定文件链接指向哪里（三种写法各演示一种）
  repos: {
    admin: { name: 'library-admin', label: '管理后台', dir: '../repos/admin', branch: 'main', sha: baseline.admin, remote: 'github:xinghe/library-admin', color: '#0052d9' },
    app: { name: 'library-mini', label: '小程序', dir: '../repos/app', branch: 'main', sha: baseline.app, remote: 'gitee:xinghe/library-mini', color: '#0e8a5f' },
    api: { name: 'library-api', label: '后端', dir: '../repos/api', branch: 'main', sha: baseline.api, remote: { kind: 'gitlab', web: 'https://git.xinghe.example/library/api' }, color: '#b45309' },
  },
  // 路径简写：内容源里写 'j:controller/X.java'，进页面和定位时展开成真实路径
  shortcuts: { 'j:': 'src/main/java/com/example/library/' },

  // 页签按这里的顺序出现。每个页签一个内容文件。业务流程放在各端前面：新人先走通一条流程，再按端找功能
  tabs: [
    { id: 'flows', name: '业务流程', kind: 'flows', source: './content.flows.js', color: '#5b32b5', desc: '借书、逾期提醒的完整过程，每一步都能点进对应的功能' },
    { id: 'admin', name: '管理后台', kind: 'features', source: './content.admin.js', color: '#0052d9', desc: '管理员维护图书、审核借阅' },
    { id: 'app', name: '小程序', kind: 'features', source: './content.app.js', color: '#0e8a5f', desc: '读者查书、借书、看自己的借阅' },
    { id: 'api', name: '后端', kind: 'backend', source: './content.api.js', color: '#b45309', desc: '给两端提供同一套接口' },
    { id: 'notes', name: '接手须知', kind: 'notes', source: './content.notes.js' },
  ],

  // 状态标签。'active' 不用定义，也不会显示标签。tone 决定标签的颜色：neutral / warn / accent / danger
  statuses: {
    offline: { label: '已下线', tone: 'neutral' },
    switch: { label: '受开关控制', tone: 'accent' },
    'no-ui': { label: '无界面入口', tone: 'warn' },
  },

  // 接口校验的来源。配置后，内容源里每条「方法 路径」都会回到基线 commit 上核对。
  // Spring 项目用 spring；别的技术栈可以在侦察时导出一份清单，写成 { list: ['GET /users', ...] }
  endpoints: { spring: { repo: 'api', include: 'Controller\\.java$' } },

  // 总览页的架构图：使用方 → 各端 → 后端 → 外部依赖，位置自动排布
  architecture: {
    backend: { title: '后端 · Spring Boot 单体', lines: ['library-api · JDK 17'], href: '#api', chips: 'domains' },
    ends: [
      { title: '管理后台', lines: ['React · library-admin', '{count:admin}'], href: '#admin', edge: 'HTTPS · /books/**、/loans/**', roles: [{ title: '管理员', lines: ['浏览器'], label: '使用' }] },
      { title: '小程序', lines: ['uni-app · library-mini', '{count:app}'], href: '#app', edge: 'HTTPS · 同一套接口', roles: [{ title: '读者', lines: ['微信'], label: '使用' }] },
    ],
    externals: [
      { title: 'MySQL、Redis', lines: ['业务数据、缓存'] },
      { title: '微信小程序', lines: ['登录、订阅消息'], bidirectional: true },
    ],
  },

  // 总览页的「访问方式」表。tab 写页签 id 时，颜色跟随该页签
  access: [
    { end: '管理后台', tab: 'admin', online: 'https://admin.xinghe.example', api: '接口地址写死为 https://api.xinghe.example', local: 'cd library-admin && pnpm dev', localNote: '端口 5173，没有代理', pre: 'Node 18、pnpm' },
    { end: '小程序', tab: 'app', online: '微信小程序，已上线', api: 'https://api.xinghe.example', local: 'cd library-mini && pnpm dev:mp-weixin', localNote: '用微信开发者工具导入 dist/dev/mp-weixin', pre: 'Node 18、pnpm、微信开发者工具' },
    { end: '后端', tab: 'api', online: 'https://api.xinghe.example', api: '8080 端口，由 nginx 转发', local: 'mvn package && java -jar target/library-api.jar', localNote: '依赖 MySQL 与 Redis', pre: 'JDK 17、Maven' },
  ],
};
