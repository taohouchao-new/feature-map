'use strict';
// 后端的业务域、定时任务与 WebSocket 端点。
const c = (repo, path, anchor) => ({ repo, path, anchor });
const K = (path, anchor) => c('api', path, anchor);

module.exports = {
  intro: 'Spring Boot 单体，接口直接挂在根路径下，管理后台和小程序共用同一套接口。',
  domains: [
    {
      id: 'book', name: '图书', status: 'active',
      desc: '图书的增删改查与上下架。',
      controllers: ['BookController'],
      code: [
        K('j:controller/BookController.java', 'public class BookController'),
        K('j:service/impl/BookServiceImpl.java', 'public class BookServiceImpl'),
      ],
      api: ['GET /books/list', 'GET /books/{id}', 'POST /books/add', 'PUT /books/edit'],
      notes: '新增图书时会同步写入搜索索引。',
    },
    {
      id: 'loan', name: '借阅', status: 'active',
      desc: '借阅申请、审核、归还与续借。',
      controllers: ['LoanController'],
      code: [K('j:controller/LoanController.java', 'public class LoanController')],
      api: ['POST /loans/borrow', 'POST /loans/approve', 'GET /loans/mine'],
      notes: '借阅要先在管理后台审核通过才算生效。',
    },
    {
      id: 'report', name: '旧报表', status: 'no-ui',
      desc: '旧版借阅报表接口，没有任何页面调用。',
      controllers: ['ReportController'],
      code: [K('j:controller/ReportController.java', 'public class ReportController')],
      api: ['GET /report/old'],
      notes: '待确认是否可以删除。',
    },
  ],
  timers: [
    { name: '逾期提醒', cron: '每天 09:00', desc: '给逾期未还的读者发送订阅消息。', code: [K('j:task/OverdueTask.java', 'public void remindOverdue')] },
  ],
  timerNotes: '进程内调度，没有分布式锁，多实例部署会重复发送。',
  sockets: [
    { path: '/ws/notice/*', name: '通知', desc: '把借阅审核结果实时推给小程序。' },
  ],
  socketNotes: '握手时用 query 参数 token 鉴权。',
  socketCode: [K('j:config/WebSocketConfig.java', 'registerWebSocketHandlers')],
};
