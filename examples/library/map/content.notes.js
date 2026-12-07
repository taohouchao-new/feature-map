'use strict';
// 接手须知：没有入口的功能、已下线的功能、通用约定、没有入口的文件、相关文档、安全说明。
// 只写出现的段落，顺序默认；想调整顺序或标题用 order 和 titles。
const c = (repo, path, anchor) => ({ repo, path, anchor });

module.exports = {
  titles: { deprecated: '已下线的图书漂流' },

  noEntry: [
    {
      name: '旧版借阅报表', status: 'no-ui',
      desc: '后端还有 /report/old 接口，但管理后台的菜单已经去掉，没有任何页面调用。',
      code: [c('api', 'j:controller/ReportController.java', 'public class ReportController')],
    },
    {
      name: '实时通知', status: 'no-ui',
      desc: '后端通过 WebSocket 推送借阅审核结果，小程序端还没有实现接收。',
      code: [c('api', 'j:config/WebSocketConfig.java', 'registerWebSocketHandlers')],
    },
  ],

  // 每一项：发生了什么（summary，功能名写在开头）、以后怎么处理（policy）、相关的页面与业务域（refs）、要引用的文档（doc）
  deprecated: [
    {
      summary: '小程序的图书漂流已经下线，页面文件和路由登记还在仓库里。',
      policy: '扫描和审查命中这些代码时，不作为新的问题上报，也不在它上面做新功能；完整说明见 README。',
      refs: ['f:app-drift'],
      doc: { title: 'README', path: '../README.md' },
    },
  ],

  conventions: [
    { title: '两端共用一套接口', text: '管理后台和小程序调的是根路径下的同一套接口，没有端前缀。响应里 code 为 200 才是成功。' },
    { title: '后台的真实 URL 是父级加子级', text: 'router.jsx 里子路由只写了后半段，实际地址会拼上父级，例如 /books/edit。' },
  ],

  dead: [
    { repo: 'admin', path: 'src/views/report/OldReport.jsx', note: '旧版借阅报表页面，没有路由指向它' },
    { repo: 'app', path: 'src/components/oldBanner.vue', note: '旧版首页公告条，没有引用' },
  ],
  deadNotes: ['构建脚本会提醒「代码入口只指到文件头」的条目，按提醒补上更精确的锚点。'],

  docs: [
    { title: '示例说明', path: '../README.md', desc: '这个示例是怎么搭起来的、怎么重新生成。' },
  ],

  securityNote: '安全与权限方面的问题单独登记在团队的待确认清单里，本页不展开。',
};
