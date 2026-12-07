#!/usr/bin/env node
'use strict';
// 构建功能地图。用法：node build.js <地图目录>
// 地图目录里放着 config.js 和各页签的内容源，产物路径写在 config.output。
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('./lib.js');

const ASSETS = path.join(__dirname, '..', 'assets');
const MAX_BUFFER = 256 * 1024 * 1024;
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 把数据、样式、脚本注入模板，得到不依赖任何外部资源的单文件页面。
// 只在模板自身上替换一遍：先换进去的内容（标题、数据）不会被后面的替换再扫到，正文里写到占位符也不受影响
function render(data) {
  const read = (file) => fs.readFileSync(path.join(ASSETS, file), 'utf8');
  const parts = {
    __TITLE__: escHtml(data.title), __BRAND__: escHtml(data.brand),
    // 数据里的 < 转成 \u003c，否则内容里一旦出现 </script> 会提前结束脚本块；JSON.parse 会把它还原
    __DATA__: JSON.stringify(data).replace(/</g, '\\u003c'),
    '/*__CSS__*/': read('style.css'), '/*__ENGINE__*/': read('engine.js'), '/*__APP__*/': read('app.js'),
  };
  return read('index.template.html').replace(/__TITLE__|__BRAND__|__DATA__|\/\*__(?:CSS|ENGINE|APP)__\*\//g, (mark) => parts[mark]);
}

// 内容源是 CommonJS 模块，可以写注释和辅助函数；每次都重新加载，避免同进程里拿到上一次的旧内容
function freshRequire(file) {
  delete require.cache[require.resolve(file)];
  return require(file);
}

// 在一个克隆里跑 git，返回的函数用来执行各个命令，读不到东西时返回 null。
// 目录不存在、不是 git 仓库、没装 git 的时候抛错并带上原因：这些情况下每条命令都会失败，
// 不能混同于「基线里没有这个 commit 或文件」
function openRepo(dir) {
  // git 的提示跟着系统语言变，固定成英文，报错和测试才有稳定的文字
  const opts = { encoding: 'utf8', maxBuffer: MAX_BUFFER, env: { ...process.env, LC_ALL: 'C' } };
  try {
    execFileSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    // stderr 的第一行是 git 的原话，比我们自己概括的原因准
    const said = String(e.stderr || '').trim().split('\n')[0];
    throw new Error(e.code === 'ENOENT' ? '没有找到 git 命令，请先安装 git' : said || `${dir} 读不了（目录不存在，或不是 git 仓库）`);
  }
  return (args) => {
    try { return execFileSync('git', ['-C', dir, ...args], { ...opts, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return null; }
  };
}

function load(dir) {
  const configFile = path.join(dir, 'config.js');
  if (!fs.existsSync(configFile)) {
    console.error(`找不到 ${configFile}`);
    console.error('用法：node build.js <地图目录>（目录里要有 config.js）');
    process.exit(2);
  }
  let config;
  try { config = freshRequire(configFile); }
  catch (e) { console.error(`${configFile} 加载失败：\n${why(e)}`); process.exit(2); }
  const sources = {};
  // 读不了的内容文件记下原因，交给 lib 随其它错误一起报：报错集中在一处，同一个问题不会出现两种说法
  const notLoaded = Object.create(null);
  for (const tab of Array.isArray(config && config.tabs) ? config.tabs : []) {
    // 不是对象的项、没写 source 或 source 不是路径的项，由 lib 报错
    if (!tab || typeof tab !== 'object' || typeof tab.source !== 'string' || !tab.source) continue;
    let file = tab.source;
    try {
      file = path.resolve(dir, tab.source);
      sources[tab.id] = freshRequire(file);
    } catch (e) {
      notLoaded[tab.id] = e && e.code === 'MODULE_NOT_FOUND' && !fs.existsSync(file) ? '文件不存在' : why(e);
    }
  }
  // 基线里的文件一律用 git show 读，不读工作区：这样行号和链接永远指向同一个 commit
  const gits = new Map();
  const git = (repoKey, args) => {
    const r = config.repos && config.repos[repoKey];
    if (!r || !r.dir || !r.sha) return null;
    // 第一次用到某个仓库时确认它的目录能跑 git：读不了就抛错，由 lib 把原因报出来
    if (!gits.has(repoKey)) gits.set(repoKey, openRepo(path.resolve(dir, r.dir)));
    return gits.get(repoKey)(args);
  };
  const sha = (repoKey) => (config.repos[repoKey] && config.repos[repoKey].sha) || '';
  const io = {
    readFile: (repoKey, file) => git(repoKey, ['show', sha(repoKey) + ':' + file]),
    // 列出基线里的文件，路径相对仓库根，和 git show 的口径一致。
    // --full-tree：dir 写到仓库里的子目录时，默认列出来的是相对子目录的路径；
    // 再按这个子目录在仓库里的位置筛一遍，接口就只从它里面收集，仓库里别处的不算数。
    // core.quotePath=false：文件名里有中文时不加引号转义，否则匹配不上控制器的文件名
    listFiles: (repoKey) => {
      const prefix = (git(repoKey, ['rev-parse', '--show-prefix']) || '').replace(/\r?\n$/, '');
      return (git(repoKey, ['-c', 'core.quotePath=false', 'ls-tree', '--full-tree', '-r', '--name-only', sha(repoKey)]) || '').split('\n').filter((f) => f && f.startsWith(prefix));
    },
    commitExists: (repoKey) => git(repoKey, ['cat-file', '-e', sha(repoKey) + '^{commit}']) !== null,
    exists: (p) => fs.existsSync(p),
  };
  return { config, sources, io, notLoaded };
}

// 加载文件时抛出来的不一定是 Error（throw null、throw 'x' 都有）：统一变成一行原因。
// 语法错误时，新版 Node 的 message 里不带 Error 字样，旧版把文件路径和代码摘录也放在 message 里
function why(e) {
  if (!(e instanceof Error)) return e && typeof e.message === 'string' ? e.message.split('\n')[0] : String(e);
  const said = String(e.message).split('\n').find((l) => /\bError\b/.test(l)) || String(e.message).split('\n')[0];
  return /\bError\b/.test(said) ? said : [e.name !== 'Error' && e.name, said].filter(Boolean).join(': ');
}

const summarize = (tab) => {
  if (tab.kind === 'features') return `${tab.features.length} 项功能，${new Set(tab.features.map((f) => f.group)).size} 组`;
  if (tab.kind === 'backend') return `${tab.domains.length} 个业务域，${tab.timers.length} 个定时任务，${tab.sockets.length} 个 WebSocket 端点`;
  if (tab.kind === 'flows') return `${tab.flows.length} 条流程，${tab.flows.reduce((n, w) => n + w.steps.length, 0)} 步`;
  return `${tab.sections.length} 个段落`;
};

function main() {
  const dir = path.resolve(process.argv[2] || '.');
  const { config, sources, io, notLoaded } = load(dir);
  const { data, errors, warnings } = lib.assemble(config, sources, io, dir, notLoaded);
  if (errors.length) {
    console.error(`构建失败，共 ${errors.length} 处：`);
    errors.forEach((e) => console.error('  - ' + e));
    return 1;
  }
  warnings.forEach((w) => console.warn('提醒：' + w));
  const html = render(data);
  const out = path.resolve(dir, typeof config.output === 'string' && config.output ? config.output : '功能地图.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  // 产物在当前目录之外很远的层级时，相对路径会是一长串 ../，不如绝对路径清楚
  const shown = path.relative(process.cwd(), out);
  console.log(`已生成 ${shown.startsWith('..') ? out : shown}（${Math.round(Buffer.byteLength(html) / 1024)} KB）`);
  for (const tab of data.tabs) console.log('  ' + tab.name + '：' + summarize(tab));
  if (warnings.length) console.log(`有 ${warnings.length} 条提醒，见上面以「提醒：」开头的行。`);
  return 0;
}

if (require.main === module) process.exit(main());
module.exports = { render, load, openRepo };
