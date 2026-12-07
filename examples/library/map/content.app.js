'use strict';
// 小程序的功能条目。
const c = (repo, path, anchor) => ({ repo, path, anchor });
const P = (path, anchor) => c('app', path, anchor);
const F = (id, group, name, status, domains, desc, steps, effect, code, api, notes) => ({
  id, group, name, status, domains, desc, steps, effect, code, api: api || [], notes: notes || '',
});

module.exports = {
  intro: 'uni-app 微信小程序。页面都在 src/pages.json 登记，底部两个 tab：首页、我的。',
  features: [
    F('app-home', '首页', '首页', 'active', ['book'],
      '搜索入口和图书推荐。',
      ['底部 tab「首页」'],
      '在搜索框里输入书名或作者；下拉刷新推荐列表。',
      [P('src/pages/home/index.vue', '<template>')],
      ['GET /books/list']),

    F('app-book', '图书', '图书详情', 'active', ['book', 'loan'],
      '一本书的详情和借阅入口。',
      ['首页', '点某本书'],
      '查看书目信息；点「立即借阅」。',
      [P('src/pages/book/detail.vue', '<template>')],
      ['GET /books/{id}', 'POST /loans/borrow'],
      '借阅要先在管理后台审核通过。'),

    F('app-loans', '我的', '我的借阅', 'active', ['loan'],
      '自己在借的书。',
      ['底部 tab「我的」', '「我的借阅」'],
      '查看在借和已还的书。',
      [P('src/pages/mine/loans.vue', '<template>')],
      ['GET /loans/mine']),

    F('app-renew', '我的', '续借', 'switch', ['loan'],
      '给在借的书续借一次。',
      ['我的', '我的借阅', '「续借」'],
      '点「续借」，借期延长 30 天。',
      [P('src/pages/mine/loans.vue', '续借')],
      [],
      '受开关控制：配置项 renew.enabled 打开时才显示按钮。'),

    F('app-drift', '已下线', '图书漂流', 'offline', [],
      '已经下线的图书漂流（读者之间互相寄书），页面文件和路由登记还在仓库里。',
      ['（已经没有入口）'],
      '无法进入。',
      [P('src/pages/drift/index.vue', '<template>')],
      [],
      '不要在它上面做新功能，见「接手须知」。'),
  ],
};
