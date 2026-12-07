# 数据格式

地图目录里放一个 `config.js` 和每个页签一个内容文件，都是 CommonJS 模块，可以写注释和辅助函数。完整可运行的样例在 `examples/library/map/`。

## 通用约定

- **id**：小写字母、数字、连字符，如 `admin-book-edit`。功能 id、业务域 id 在全部页签内唯一，流程 id 在全部流程内唯一；页签 id 不能是 `overview`。
- **状态**：`status` 不写就是 `active`，不用定义，也不显示标签；其它取值必须先在 `statuses` 里定义。
- **代码条目**：`{ repo, path, anchor }`。`repo` 是 `config.repos` 的键；`path` 是仓库内路径，可以用 `shortcuts` 里的前缀简写；`anchor` 是目标行上的一段原文，构建时在基线 commit 的文件里找**第一处**包含它的行。省略 `anchor` 表示文件第 1 行。
- **接口**：`'方法 路径'`，如 `'GET /books/{id}'`。写实际请求的完整路径。路径参数写成 `{名字}`，它匹配任意值——所以 `/tasks/export` 会被 `/tasks/{id}` 接住，校验器不会把它当成「接口不存在」。
- **引用**：`'f:功能id'` 或 `'s:业务域id'`，用在流程的步骤和须知的 `refs` 里，构建时核对目标存在。
- **站内链接**：`#<页签id>`、`#<页签id>/<段落>`、`#f/<功能id>`、`#s/<业务域id>`、`#w/<流程id>`，构建时校验目标存在。
- **文档链接**：相对于产物所在目录的路径，或 `http(s)://` 开头的地址。相对路径会校验文件存在。

## config.js

| 字段 | 必填 | 说明 |
|---|---|---|
| `title` | 是 | 页面标题，显示在浏览器标签上 |
| `brand` | | 左上角的项目名，默认同 `title` |
| `output` | | 产物路径，相对本文件所在目录，默认 `功能地图.html`。写 `../功能地图.html` 可以把产物放到上一层 |
| `generatedAt` | | 顶栏显示的基线日期，默认构建当天 |
| `maintain` | | 须知页签最后一行「维护本页」的说明，默认是通用说明。里面出现的命令要保证别人照着能执行：写清从哪个目录运行、脚本在哪 |
| `repos` | 是 | 代码仓，键是仓库 id |
| `shortcuts` | | 路径简写前缀，如 `{ 'j:': 'src/main/java/com/x/' }` |
| `tabs` | 是 | 页签数组，按顺序显示 |
| `statuses` | | 状态标签；`active` 不用定义，也不显示标签 |
| `endpoints` | | 接口校验的来源 |
| `architecture` | | 总览页的架构图 |
| `access` | | 总览页的「访问方式」表 |

### repos.<id>

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 仓库名，显示在代码条目前的标签上 |
| `label` | | 标签上显示的简称（如「后端」），默认同 `name` |
| `dir` | 是 | 本地克隆目录，相对 `config.js`。写到仓库里的子目录也可以：代码路径一律从仓库根写起，接口只从这个子目录里收集 |
| `branch` | 是 | 分支名，显示在基线行 |
| `sha` | 是 | 基线 commit，40 位完整哈希 |
| `color` | | 仓库标签的颜色，`#rrggbb` |
| `remote` | | 托管平台，决定代码链接指向哪里 |

`remote` 的写法：

- `'github:owner/repo'`、`'gitlab:owner/repo'`、`'gitee:owner/repo'`
- `{ kind: 'gitlab', web: 'https://自建域名/组/项目' }`，用于自建的 GitLab 等
- `{ web, file, commit }` 全自定义。`file`、`commit` 是地址模板，可用 `{web}`、`{sha}`、`{path}`、`{line}`
- 不写：页面上的代码路径不带链接

### tabs[]

`{ id, name, kind, source, color, desc }`

| 字段 | 说明 |
|---|---|
| `kind` | `features`（一个端的功能）、`backend`（后端）、`notes`（接手须知）、`flows`（业务流程） |
| `source` | 内容文件路径，相对 `config.js` |
| `color` | 页签主题色，`#rrggbb`。总览的架构图里，链接到这个页签的端默认用同一个颜色 |
| `desc` | 一句话说明，显示在总览页的端卡片上 |

### statuses.<id>

`{ label, tone }`。`tone` 取 `neutral`（灰）、`warn`（橙）、`accent`（蓝）、`danger`（红）。

### endpoints

- `{ spring: { repo, include, prefix } }`：从 Spring MVC 控制器里收集接口声明。`repo` 是仓库 id 或 id 数组（每个服务一个仓时用数组）；`include` 是匹配控制器文件名的正则，默认 `Controller\.java$`；`prefix` 是 context-path 或网关前缀（如 `/api`），会加在每条声明路径前面。
- `{ list: ['GET /api/users', ...] }`：现成的接口清单，用于其它技术栈。写完整路径（含挂载前缀、全局前缀），路径参数写 `{id}`，不写 `:id`。它是手工维护的，后端接口有增减时要跟着改，否则新接口要么报「接口不存在」，要么因为没写进 `api` 而根本没被校验。
- 不写：不校验接口，构建时提醒一次。

### architecture

```js
architecture: {
  backend: { title: '后端 · Spring Boot 单体', lines: ['library-api · JDK 17'], href: '#api', chips: 'domains' },
  ends: [
    { title: '管理后台', lines: ['React · library-admin', '{count:admin}'], href: '#admin', edge: 'HTTPS · /books/**', roles: [{ title: '管理员', lines: ['浏览器'], label: '使用' }] },
  ],
  externals: [{ title: 'MySQL、Redis', lines: ['业务数据、缓存'], bidirectional: true }],
}
```

图分四层，自上而下是：使用方（`roles`）→ 各端（`ends`）→ 后端（`backend`）→ 外部依赖（`externals`），位置自动排布。

- `{count:<页签id>}` 展开成「N 项功能」，页签必须是功能页签（`kind: 'features'`）；`chips: 'domains'` 展开成全部业务域的名称。
- `href` 指向页签，点节点跳转；`edge` 是端到后端连线上的文字；`bidirectional` 给外部依赖画双向箭头。
- 最下面一层表示「后端依赖什么、数据放在哪」。数据存在进程内存或本地文件里时，也放一项并写明（如「进程内存：任务数据，重启即清空」）。
- 限制：每个端最多 2 个使用方、2 行说明；`backend.lines` 最多 1 行；每个外部依赖最多 1 行说明。文字太长时构建会提醒。

### access[]

`{ end, tab, color, online, api, local, localNote, pre }`，对应表格的「端、线上地址、接口地址、本地启动、前置条件」五列。`tab` 写页签 id 时，颜色跟随该页签。`localNote` 显示在启动命令下方，可省略。

五列都是必填。项目文档里没有记录的（内部项目没有线上地址），写「文档未记录」，并列入待确认，不要留空、也不要猜一个地址。

## 功能页签的内容文件

```js
module.exports = {
  intro: '这一端的一句话说明：技术栈、路由登记在哪、菜单怎么生成',
  features: [
    {
      id: 'admin-book',
      group: '图书管理',                       // 分组，用菜单的一级名称
      name: '图书列表',
      status: 'active',                        // 可省略，省略即 active；或写 statuses 里定义的键
      desc: '全部图书的列表，支持筛选和上下架。',   // 一句话说明，收起时可见
      steps: ['图书管理', '图书列表'],           // 页面操作路径：逐级菜单、按钮的原文
      effect: '按书名、作者筛选后点「查询」；顶部「新增图书」；行内「编辑」「上架 / 下架」。',  // 进去之后能做什么
      code: [{ repo: 'admin', path: 'src/views/book/index.jsx', anchor: 'export default BookList' }],
      api: ['GET /books/list', 'PUT /books/edit'],
      domains: ['book'],                       // 所属业务域，决定「相关」里出现哪些跨端功能
      notes: '小程序只显示状态为「上架」的图书。',  // 可省略
    },
  ],
};
```

## 流程页签的内容文件

把一项业务从头到尾的经过按先后顺序写下来；跨端、跨角色的才值得写。完整可运行的样例在 `examples/library/map/content.flows.js`。

```js
module.exports = {
  intro: '这一页的一句话说明：流程按什么排、点了会跳到哪',
  flows: [
    {
      id: 'activity',                                 // 深链接 #w/activity
      name: '活动：从发布到签到',
      desc: '一句话说清这项业务从哪到哪。',                 // 收起时可见
      steps: [
        { ref: 'f:admin-activity-edit', text: '运营新建活动：填写名称、时间、形式后保存' },
        { ref: 'f:admin-activity', text: '在「活动数据」里「上架」，上架后小程序才能看到' },
        { ref: 'f:app-activity-card', text: '用户点「我要报名」，提交后进入待审核' },
        { ref: 's:points', text: '审核通过后，系统按积分规则发放积分' },
      ],
      notes: '容易踩的点（可省略）',
    },
  ],
};
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `id`、`name`、`desc`、`steps` | 是 | `desc` 说这项业务从哪到哪；`id` 在全部流程内唯一 |
| `steps[]` | 是 | `{ ref, text }`，至少 2 步，按发生的先后排列 |
| `notes` | | 容易踩的点：前提条件、分支（驳回、下架之后怎样） |

- **`ref` 是 `f:功能id` 或 `s:业务域id`**，必须指向已有的功能或业务域，构建时逐条核对。功能改名或下线后，引用它的流程会报「引用了不存在的条目」，不会悄悄断链。
- **这一步发生在哪个端，不用写**：页面从 `ref` 的目标上取。指向功能时用功能所在页签的名字和颜色，指向业务域时用后端页签的。目标带状态标签（已下线、受开关控制）时，这一步旁边自动显示同一个标签。
- **`text` 写这一步谁做什么**：主语用角色（运营、用户、系统），按钮和菜单用页面上的原文。后端做的事（定时任务、切面、回调）指向对应的业务域。
- 每一步末尾的链接跳到对应的功能卡片或业务域；功能卡片的「相关」里也列出「所属流程」。从流程能走到功能，从功能也能走回流程。

## 后端页签的内容文件

```js
module.exports = {
  intro: '…',
  controllerLabel: '路由',   // 可省略，默认叫「控制器」
  domains: [
    { id: 'book', name: '图书', status: 'active', desc: '…', controllers: ['BookController'], api: ['GET /books/list'], code: [...], notes: '…' },
  ],
  timers: [{ name: '逾期提醒', cron: '每天 09:00', desc: '…', code: [...] }],
  timerNotes: '进程内调度，多实例部署会重复发送。',
  sockets: [{ path: '/ws/notice/*', name: '通知', desc: '…' }],
  socketNotes: '握手时用 query 参数 token 鉴权。',
  socketCode: [...],
};
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `controllerLabel` | | 业务域里「控制器」一栏的标题。Spring 项目不用写；Express、FastAPI 等可以改叫「路由」「接口模块」 |
| `domains[]` | | 业务域，字段见下表 |
| `timers[]` | | `{ name, cron, desc, code }`。`cron` 写成人读得懂的频率，从代码里的表达式核实 |
| `timerNotes` | | 定时任务表格下方的说明，如调度方式、多实例的坑 |
| `sockets[]` | | `{ path, name, desc }`。`path` 带上注册时的前缀和通配 |
| `socketNotes`、`socketCode` | | WebSocket 的说明和代码入口 |

业务域的字段：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id`、`name`、`desc` | 是 | 业务域名用业务语言（「图书」「借阅」），不用包名。`id` 是前端功能 `domains` 引用的键 |
| `status` | | 不写即 `active` |
| `controllers[]` | | Spring 写控制器类名；别的技术栈写路由器、接口模块的名字。留空时页面显示「未列出」 |
| `api[]` | | 这个业务域的关键接口 |
| `code[]` | | 接口声明所在的文件和实现文件 |
| `notes` | | 这个域容易踩的点 |

`controllers` 里的名字如果和 `code` 里某个条目的文件名（不含扩展名）对得上，页面上会把它渲染成可点的链接。

## 须知页签的内容文件

只写有内容的段落。`order` 调整段落顺序，`titles` 改段落标题，这两个里面用的键是 `noEntry`、`deprecated`、`conventions`、`dead`、`docs`、`security`；只有安全说明的内容字段叫 `securityNote`。

| 字段 | 页面上的段落 | 每一项的字段 |
|---|---|---|
| `noEntry[]` | 页面上找不到入口的功能 | `{ name, status, desc, code }` |
| `deprecated[]` | 已下线的功能 | `{ summary, policy, refs, doc }`。功能名写在 `summary` 的开头，没有单独的名字字段 |
| `conventions[]` | 通用约定与易踩点 | `{ title, text }` |
| `dead[]` | 没有入口的页面与代码 | `{ repo, path, anchor, note }`；`deadNotes[]` 是表格下方的补充说明 |
| `docs[]` | 相关文档 | `{ title, path, desc }` |
| `securityNote` | 安全说明 | 一段文字。写漏洞细节的登记处，不写细节本身 |

页面文件和路由被整个删除、又没有下线决定的，这三个段落都没有可指的代码：从功能列表移除，写进汇报的待确认清单，不硬造条目。

`deprecated` 的写法：

```js
deprecated: [
  {
    summary: '小程序的图书漂流已经下线，页面文件和路由登记还在仓库里。',
    policy: '扫描和审查命中这些代码时，不作为新的问题上报，也不在它上面做新功能；完整说明见 README。',
    refs: ['f:app-drift'],                     // 关联的功能与业务域：f:功能id、s:业务域id
    doc: { title: 'README', path: '../README.md' },  // 处理口径所在的文档
  },
],
```

## 写法要点

- **字段类型写错时构建会报出是哪一项。** 列表字段（`features`、`code`、`steps`…）必须是数组，文字字段（`name`、`desc`、`title`…）必须是字符串：`code: { repo, path }`、`name: 2024` 这类写法会被拦下，不会悄悄丢掉或让页面打不开。
- **操作路径用页面上的原文。** 菜单名、按钮名、tab 名逐级抄下来；从按钮进入的页面写成「列表页 › 行内『编辑』」这种能照着点的形式。组件库自带的默认文案不在仓库里时（如 antd 弹窗的确认按钮），写它的作用，不硬编一个词。
- **锚点要能唯一指到一行。** 选组件、函数、类的声明，或路由字符串、映射注解。`export default`、`<template>` 这类片段在一个文件里常出现多次，构建会提醒「锚点在文件里出现 N 处」，这时回到基线文件确认第一处是不是目标。
- **不要只指到文件头。** 大文件把锚点写到具体的函数；构建会提醒「代码入口只指到文件头」。
- **接口只列这项功能真正用到的**，一般 1～5 个。写实际请求的完整路径，含挂载前缀、context-path、网关前缀；路径参数用 `{id}`。前端调了、后端没有的接口不写进来，写进 `notes`。
- **`desc` 说它是什么，`effect` 说进去之后能做什么**，`notes` 放容易踩的点（前置条件、和别的功能的区别）。
- **流程只写跨端、跨角色的过程。** 单个端里点几下的事写在功能的 `effect` 里。某一步在地图上找不到对应的功能时（线下环节、源码没拿到），不硬凑一步，写进流程的 `notes`。
- **业务域按「一组相关的接口」划分**，一个业务域对应一组路由或控制器。
