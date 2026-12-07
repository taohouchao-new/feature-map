'use strict';
// 管理后台的功能条目。c(仓库, 仓库内路径, 锚点)：行号由 build.js 在基线 commit 里按锚点查找，不用手写。
const c = (repo, path, anchor) => ({ repo, path, anchor });
const A = (path, anchor) => c('admin', path, anchor);
const F = (id, group, name, status, domains, desc, steps, effect, code, api, notes) => ({
  id, group, name, status, domains, desc, steps, effect, code, api: api || [], notes: notes || '',
});

module.exports = {
  intro: 'React 单页应用。路由都声明在 src/router.jsx，菜单由同一份配置生成；标了 hideInMenu 的页面只能从列表页的按钮进入。',
  features: [
    F('admin-book', '图书管理', '图书列表', 'active', ['book'],
      '全部图书的列表，支持筛选和上下架。',
      ['图书管理', '图书列表'],
      '按书名、作者筛选后点「查询」；顶部「新增图书」；行内「编辑」「上架 / 下架」。',
      [
        A('src/views/book/index.jsx', 'export default BookList'),
        A('src/api/book.js', 'export const bookList'),
      ],
      ['GET /books/list', 'PUT /books/edit'],
      '小程序只显示状态为「上架」的图书。'),

    F('admin-book-edit', '图书管理', '编辑图书', 'active', ['book'],
      '图书表单页，不在侧边栏里。',
      ['图书管理', '图书列表', '「新增图书」或行内「编辑」'],
      '填写书名、作者、ISBN、封面和简介，点「保存」。',
      [A('src/views/book/edit.jsx', 'export default BookEdit')],
      ['POST /books/add'],
      '保存后会同步写入搜索索引。'),

    F('admin-loan', '借阅管理', '借阅记录', 'active', ['loan'],
      '读者提交的借阅申请。',
      ['借阅管理', '借阅记录'],
      '行内「通过」「驳回」「标记归还」。',
      [A('src/views/loan/index.jsx', 'export default LoanList')],
      ['POST /loans/approve'],
      '读者在小程序点「立即借阅」后进入待审核，点「通过」才算借阅成功。'),
  ],
};
