# 侦察提示

侦察分两轮。第一轮只为对齐口径服务，只读关键文件（README、依赖清单、路由表、接口声明清单），不逐页读；第二轮才逐项功能地挖。凡是能从代码拿到的事实都自己查，不问用户。

## 第一轮：全貌

每个仓读根目录的 README、AGENTS.md / CLAUDE.md、依赖清单（`package.json`、`pom.xml`、`pyproject.toml`、`go.mod`）和构建配置，弄清：

- 有几个仓，各自的技术栈和入口（`src/main`、`pages.json`、启动类）；
- 哪几个是给人用的界面端，分别给谁用（运营、普通用户、现场终端）；
- 后端在哪，单体还是多个服务；
- 有没有现成的文档目录（`docs/`、ADR、交接材料）。先读它们，能省大量侦察，但上面的结论仍要回到代码核实；
- 各仓当前分支与 HEAD：`git -C <仓> status -sb`、`git -C <仓> rev-parse HEAD`。

产出一段「我看到的」：仓、端、技术栈、规模（路由数、控制器数）、可疑点，随对齐问题一起给用户。

## 第二轮：逐端深挖

对齐之后进行。有 Agent 工具时按端并发派只读子代理，每个子代理的 Brief 必须写明：

1. 一项功能一条记录，字段为：功能名、操作路径（逐级菜单和按钮的原文）、页面文件、请求函数、接口（方法 + 路径）、所属业务域、备注。
2. 每条记录附证据：文件路径加该行原文片段。
3. 额外单列：没有菜单入口的页面、被注释掉的路由、受开关或权限控制的功能、找不到调用方的接口。
4. 拿不准的写进「待确认」，不用「应该是」。

后端单独派一个：业务域划分、每个域的控制器与实现类、定时任务、WebSocket 端点、权限与开关的配置位置。

子代理返回后自己抽查：随机挑 5 条回到代码核对，有错就扩大抽查比例。

## 去哪里找

### 页面、路由与菜单

| 技术栈 | 路由登记处 | 菜单 |
|---|---|---|
| React Router | `createBrowserRouter(...)`、`<Routes>`、集中的路由配置数组（常在 `src/router`） | 路由配置里的 `title` / `hideInMenu`，或单独的菜单数组、侧边栏组件 |
| Vue Router | `src/router/index.ts` 的 `routes` | 同上；或后端下发的菜单 |
| uni-app | `src/pages.json` 的 `pages`、`subPackages`；`tabBar.list` 是底部 tab | 由页面里 `navigateTo` 的调用处决定从哪进入 |
| 微信小程序原生 | `app.json` 的 `pages`、`subPackages`、`tabBar` | 同上 |
| Taro | `app.config.ts` | 同上 |
| Next.js / Nuxt | `app/` 或 `pages/` 目录即路由 | 布局组件里的导航 |

操作路径是从菜单顶层到目标页面的逐级文案。菜单名从配置里抄，按钮名从页面代码里抄（`<Button>新增图书</Button>`、`t('xxx')` 对应的词条）。子路由只写了后半段时，真实 URL 是父级加子级。

### 前端调了哪些接口

- 请求封装一般在 `src/api/`、`src/services/`、`src/utils/request.*`。搜 `url:`、`baseURL` 和模板字符串里的路径。
- 页面上写**实际请求的完整路径**：`baseURL`、挂载前缀（`app.use('/api', router)`）、context-path、网关前缀都要算进去。开发代理会改写路径时，写线上实际到达后端的路径，并在通用约定里说明本地和线上的差别。
- 页面到请求函数的对应关系靠 import 追：页面引入了哪个函数、在哪一行调用。
- 前端调了、后端却没有对应声明的接口，单独记下来。这是现成的缺陷，写进该功能的备注和待确认清单，不写进它的接口列表。

### 后端接口声明

| 技术栈 | 声明位置 | 接口校验 |
|---|---|---|
| Spring MVC | 类上的 `@RequestMapping` 加方法上的 `@GetMapping` 等 | 内置，配 `endpoints.spring` |
| NestJS | `@Controller('x')` 加 `@Get('y')`；`main.ts` 里 `setGlobalPrefix('api/v1')` 设的全局前缀也是路径的一部分 | 清单文件 |
| Express / Koa / Fastify | `router.get('/x')`、`app.use('/p', router)` | 清单文件 |
| FastAPI | `@router.get("/x")` 加 `APIRouter(prefix=)` | 清单文件 |
| Django | `urls.py` 的 `path()`、`re_path()` | 清单文件 |
| Go | gin 的 `r.GET`、`Group`；chi、echo 类似 | 清单文件 |

清单文件：项目有 OpenAPI / Swagger 时，从 `openapi.json` 或 `/v3/api-docs` 整理；没有就按上表 grep 出「方法 + 路径」。清单里写完整路径（带挂载前缀、全局前缀），路径参数写成 `{id}` 而不是 `:id`：

```js
endpoints: { list: ['GET /api/v1/orders', 'POST /api/v1/orders/{id}/cancel', ...] }
```

整理不出来就不配 `endpoints`，构建会提醒「接口路径没有校验」，把这句话原样写进汇报。

### 定时任务

- Spring：`@Scheduled`（配合 `@EnableScheduling`）、Quartz、`@XxlJob`、PowerJob。
- Node：`cron.schedule`、`node-schedule`、Agenda、Bull 的重复任务。
- Python：APScheduler（`scheduled_job`、`add_job`）、Celery beat（`beat_schedule`）。
- 部署层：crontab、Kubernetes CronJob、云函数触发器。它们在部署资产里，不在代码里。

执行时间写成人读得懂的频率（「每天 09:00」「每 5 分钟」），从 cron 表达式或配置里核实，不凭方法名猜。

### WebSocket

- Spring：`@ServerEndpoint`、`WebSocketConfigurer#registerWebSocketHandlers`、STOMP 的 `@MessageMapping` 与 `@EnableWebSocketMessageBroker`。
- Node：Socket.IO 的 `io(`、`ws` 的 `WebSocketServer`、`connection` 监听。
- Python：FastAPI 的 `@app.websocket`、Channels 的 `Consumer`。

端点路径要带上注册时的前缀和通配，如 `/ws/notice/*`。

### 受开关控制的功能

- 配置项：`application*.yml`、`.env`、`config/*` 里的功能开关。
- Redis 开关：搜 `redisTemplate`、`stringRedisTemplate` 与功能名一起出现的位置。
- 前端条件渲染：`v-if="showXxx"`、`showXxx && ...`、`flags.xxx`。
- 权限与灰度：`permission`、`role`、白名单、`gray`。

写清三件事：开关在哪（配置键或 Redis 键）、默认开还是关、关掉后页面的表现（隐藏入口还是报错）。

### 没有入口的页面和接口

- 路由登记了但菜单里没有（`hideInMenu`、`hidden: true`）：多半是详情页、编辑页，从列表页的按钮进入。操作路径写「从某页的某按钮进入」，不算无入口。
- 页面文件在，但没有任何路由指向它：记到须知的「没有入口的页面与代码」。
- 后端接口在，但所有前端仓都搜不到调用：记到须知的「页面上找不到入口的功能」，并核对它是否被定时任务、第三方回调或别的服务调用。
- 只能直接输网址、或被跳转才能打开的页面（登录页、支付回调页）：算一项功能，操作路径写网址和跳转来源。
- 路径参数会匹配任意值，`/tasks/export` 这样的具体路径即使后端没实现，也会被 `/tasks/{id}` 接住。把前端的请求和后端的声明逐条对照，这类问题校验器发现不了。
- 「已下线」要有依据：产品的决定、ADR、公告。入口被移除但去留没定的，按「无界面入口」处理，列入待确认。

### 基线

- 默认取各仓主分支的 HEAD。远端能访问就先 `git fetch`，本地 HEAD 与远端不一致时问用户以哪个为准。没有远端、远端访问不了（内部项目、离线、用户说明不能访问）或 fetch 失败，就直接用本地 HEAD，并在汇报里写明没有与远端比对。
- 交接场景优先用线上发布的 commit 或 tag。
- 基线定下后，读文件一律用 `git show <sha>:<path>`，不读工作区。构建脚本也是这样读的。
