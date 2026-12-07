# 示例：星河图书

一个虚构的「图书借阅平台」，用来演示这个 skill 的产物长什么样、内容源怎么写。三个代码仓都是假的，只保留了几十个能让行号定位的文件。

- `repos/admin`：React 管理后台
- `repos/app`：uni-app 小程序
- `repos/api`：Spring Boot 后端
- `map/`：地图目录，`config.js` 加四个内容源文件，真实项目里要写的就是这些

## 运行

```bash
node examples/library/setup.js
```

脚本会把 `repos/` 下的三个目录初始化成 git 仓并提交，记下基线 commit，然后构建并自检。生成的页面在 `map/功能地图.html`，双击打开即可。

改一改 `map/` 里的内容源再运行一次，能看到校验在起作用：

```bash
node scripts/build.js examples/library/map
node scripts/check.js examples/library/map
```
