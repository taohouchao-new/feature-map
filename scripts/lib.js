'use strict';
// 构建库：校验内容源、在基线 commit 上定位行号、组装成页面数据（assets/engine.js 的输入）。
// 这里不碰磁盘和 git，文件访问全部通过传入的 io，方便测试。
// 内容源是别人写的数据：每个字段用之前先确认类型，不对就登记成错误，不让构建带着堆栈崩掉；
// 会进入页面链接的字段在这里就把关，不指望渲染时补救。
const path = require('node:path');

const ID_RE = /^[a-z][a-z0-9-]*$/;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const SHA_RE = /^[0-9a-f]{40}$/i;
const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'];
const TONES = ['neutral', 'warn', 'accent', 'danger'];
const KINDS = ['features', 'backend', 'notes', 'flows'];
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string' && x !== '';
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const asText = (x) => String(x == null ? '' : x);
// 内容里的字段类型，按字段名认：文字字段必须是字符串，列表字段必须是数组（其中一部分只能是字符串的数组）。
// 类型写错时不报错的话，数据会被静默丢掉，或者进了页面变成 [object Object]、让页面脚本起不来。
// 按字段名查而不是在每个用到的地方各写一遍，嵌套的结构（如处理口径里的 doc）也一起覆盖到。
// api 在访问方式里是一段文字，在功能和业务域里是「方法 路径」的数组，由调用方用 opts.apiAsList 说明是哪一种。
// steps 在功能里是字符串的数组，在流程里是 { ref, text } 的数组，由调用方用 opts.stepsAsObjects 说明是哪一种。
// 下面这几个字段是「以 id 为键」的映射，它们的键不是字段名，规则不适用
const TEXT_FIELDS = new Set(['id', 'name', 'label', 'title', 'desc', 'intro', 'group', 'effect', 'notes', 'note', 'summary', 'policy', 'text', 'ref', 'path', 'anchor', 'repo', 'api', 'branch', 'dir', 'sha', 'cron', 'edge', 'online', 'local', 'localNote', 'pre', 'status', 'source', 'href', 'kind', 'end', 'tab', 'output', 'brand', 'maintain', 'generatedAt', 'controllerLabel', 'timerNotes', 'socketNotes', 'securityNote', 'color', 'tone', 'include', 'prefix']);
const LIST_FIELDS = new Set(['tabs', 'features', 'flows', 'domains', 'timers', 'sockets', 'socketCode', 'code', 'steps', 'controllers', 'refs', 'lines', 'deadNotes', 'roles', 'ends', 'externals', 'access', 'noEntry', 'deprecated', 'conventions', 'dead', 'docs', 'order', 'list']);
const STRING_LIST_FIELDS = new Set(['steps', 'controllers', 'refs', 'lines', 'deadNotes', 'order', 'list']);
const ID_MAPS = new Set(['repos', 'statuses', 'shortcuts', 'titles']);
const typeName = (v) => ({ number: '数字', boolean: '布尔值', function: '函数', object: v === null ? '空值' : '对象', string: '一段文字' })[typeof v] || typeof v;
function checkShapes(node, at, fail, opts = {}) {
  const { apiAsList = false, stepsAsObjects = false, depth = 0 } = opts;
  // 循环引用或特别深的嵌套：报出来，不让检查自己栈溢出
  if (depth > 40) { fail(`${at.slice(0, -3)}嵌套得太深（超过 40 层）`); return; }
  let entries;
  try { entries = Object.entries(node); } catch (e) { fail(`${at.slice(0, -3)}里有读不出来的字段`); return; }
  // 子节点沿用同一套字段口径，只把深度加一
  const deeper = { apiAsList, stepsAsObjects, depth: depth + 1 };
  for (const [key, value] of entries) {
    // endpoints 由后面的接口来源逻辑自己校验（repo 在那里可以是字符串，也可以是数组）
    if (value == null || key === 'endpoints') continue;
    const field = at + key;
    const stringList = !stepsAsObjects && (STRING_LIST_FIELDS.has(key) || (apiAsList && key === 'api'));
    // 流程里的 steps 放的是对象，但仍然必须是数组
    const listField = stringList || LIST_FIELDS.has(key) || (stepsAsObjects && key === 'steps');
    const text = TEXT_FIELDS.has(key) && !(apiAsList && key === 'api');
    if (ID_MAPS.has(key)) {
      if (!isObj(value)) fail(`${field} 必须是以 id 为键的对象（现在写成了${typeName(value)}）`);
      else for (const [id, item] of Object.entries(value)) if (isObj(item)) checkShapes(item, `${field} 的 ${id} 的 `, fail, deeper);
    } else if (Array.isArray(value)) {
      if (stringList) {
        value.forEach((item, i) => { if (!isText(item)) fail(`${field} 第 ${i + 1} 项必须是字符串（现在写成了${typeName(item)}）`); });
      } else if (text) {
        fail(`${field} 必须是字符串，不能是数组`);
      } else {
        value.forEach((item, i) => { if (isObj(item)) checkShapes(item, `${field} 第 ${i + 1} 项的 `, fail, deeper); });
      }
    } else if (typeof value === 'string') {
      if (listField) fail(`${field} 必须是数组（现在写成了${typeName(value)}）`);
    } else if (text || listField) {
      fail(`${field} 必须${text ? '是字符串' : '是数组'}（现在写成了${typeName(value)}）`);
    } else if (isObj(value)) {
      checkShapes(value, `${field} 的 `, fail, deeper);
    }
  }
}
// 须知页签的段落：键是内容源里的字段名，值是默认标题，顺序就是默认的渲染顺序
const NOTE_TITLES = {
  noEntry: '页面上找不到入口的功能', deprecated: '已下线的功能', conventions: '通用约定与易踩点',
  dead: '没有入口的页面与代码', docs: '相关文档', security: '安全说明',
};
// 每种页签的内容文件会被读取的字段：[全部会读的, 其中承载内容的]。其余字段构建时提醒「不会被使用」
const CONTENT_FIELDS = {
  features: [['intro', 'features'], ['features']],
  backend: [['intro', 'controllerLabel', 'domains', 'timers', 'timerNotes', 'sockets', 'socketNotes', 'socketCode'], ['domains', 'timers', 'sockets']],
  // security 是段落的 id，内容文件里的字段名叫 securityNote
  notes: [['titles', 'order', ...Object.keys(NOTE_TITLES).filter((k) => k !== 'security'), 'deadNotes', 'securityNote'], ['noEntry', 'deprecated', 'conventions', 'dead', 'docs', 'securityNote']],
  flows: [['intro', 'flows'], ['flows']],
};
// 各托管平台的文件与提交地址。{web} 在这里替换，{sha}/{path}/{line} 留给页面渲染时替换
const HOSTS = {
  github: { web: (r) => 'https://github.com/' + r, file: '{web}/blob/{sha}/{path}#L{line}', commit: '{web}/commit/{sha}' },
  gitlab: { web: (r) => 'https://gitlab.com/' + r, file: '{web}/-/blob/{sha}/{path}#L{line}', commit: '{web}/-/commit/{sha}' },
  gitee: { web: (r) => 'https://gitee.com/' + r, file: '{web}/blob/{sha}/{path}#L{line}', commit: '{web}/commit/{sha}' },
};

// ---------- 托管平台地址 ----------
// remote 可以是 'github:owner/repo'、{ kind: 'gitlab', web: 'https://自建地址/g/p' }，或 { web, file, commit } 全自定义。
// 地址模板会原样进入页面的 href 属性，所以只接受 http(s) 地址，模板里不能有引号、尖括号、空白和反斜杠，占位符只认下面四个
const WEB_RE = /^https?:\/\/[^\s"'<>\\]+$/i;
const TPL_RE = /^[^\s"'<>\\]*$/;
const isTemplate = (s) => typeof s === 'string' && TPL_RE.test(s) && !/\{(?!web\}|sha\}|path\}|line\})/.test(s);
function resolveRemote(remote) {
  const isString = typeof remote === 'string';
  const colon = isString ? remote.indexOf(':') : -1;
  const kind = colon > 0 ? remote.slice(0, colon) : isObj(remote) ? remote.kind : null;
  const host = own(HOSTS, kind) ? HOSTS[kind] : null;
  const r = isString ? (host ? { web: host.web(remote.slice(colon + 1)) } : null) : remote;
  if (!isObj(r)) return null;
  const pick = (value, key) => (host ? value || host[key] : value);
  const web = r.web;
  const file = pick(r.file, 'file');
  const commit = pick(r.commit, 'commit');
  if (!isText(web) || !WEB_RE.test(web) || !isTemplate(file) || !isTemplate(commit)) return null;
  const fileTpl = file.split('{web}').join(web);
  const commitTpl = commit.split('{web}').join(web);
  if (!WEB_RE.test(fileTpl) || !WEB_RE.test(commitTpl)) return null;
  return { web, fileTpl, commitTpl };
}
// 淡色用于仓库标签的底色：主色与白色按 1:9 混合
function softColor(hex) {
  if (!HEX_RE.test(hex || '')) return null;
  const mix = (c) => Math.round(c + (255 - c) * 0.9).toString(16).padStart(2, '0');
  return '#' + [1, 3, 5].map((i) => mix(parseInt(hex.slice(i, i + 2), 16))).join('');
}

// ---------- 接口 ----------
// 接口写成「方法 路径」。路径以 / 开头，根路径就是一个 /
function parseApi(text) {
  const m = String(text).match(new RegExp('^(' + METHODS.join('|') + ')\\s+(/\\S*)$'));
  return m ? { method: m[1], path: m[2] } : null;
}
// 声明里的一段路径可以是 {xxx}（匹配一段）、带 * 的片段，或者 ** （匹配任意多段，含零段）
const SEG_RE = new Map();
const segPattern = (seg) => {
  if (!SEG_RE.has(seg)) {
    const escaped = seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{[^{}]*\\\}/g, '[^/]+').replace(/\\\*/g, '[^/]*');
    SEG_RE.set(seg, new RegExp('^' + escaped + '$'));
  }
  return SEG_RE.get(seg);
};
// 返回 'ok'、'method'（路径对但方法不对）或 null（路径不对）
function apiVerdict(declared, methods, api) {
  const a = declared.split('/').filter(Boolean);
  const b = api.path.split('/').filter(Boolean);
  // 声明的第 i 段起，能否匹配路径的第 j 段起
  const match = (i, j) => {
    if (i === a.length) return j === b.length;
    if (a[i] === '**') return match(i + 1, j) || (j < b.length && match(i, j + 1));
    if (j === b.length) return false;
    return segPattern(a[i]).test(b[j]) && match(i + 1, j + 1);
  };
  return match(0, 0) ? (methods.has(api.method) ? 'ok' : 'method') : null;
}
// 字符串、字符、文本块到哪里结束：返回结束引号后面的位置，i 指向开头的引号。
// 文本块是 Java 15 的 """…"""，里面可以有引号、换行和注释符号；结束的三个引号前面是转义（\"""）时不算结束
function literalEnd(src, i) {
  if (src.startsWith('"""', i)) {
    for (let j = i + 3; j < src.length; j += 1) {
      if (!src.startsWith('"""', j)) continue;
      let back = 0;
      for (let k = j - 1; src[k] === '\\'; k -= 1) back += 1;
      if (back % 2 === 0) return j + 3;
    }
    return src.length;
  }
  let j = i + 1;
  while (j < src.length && src[j] !== src[i]) { if (src[j] === '\\') j += 1; j += 1; }
  return j + 1;
}
// 去掉 Java 注释，但保留换行，后面的解析不用再关心注释状态
function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const end = literalEnd(src, i);
      out += src.slice(i, end);
      i = end;
    } else if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, '');
      i = stop;
    } else if (src.startsWith('//', i)) {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}
// 把字符串、字符、文本块的内容抹成空格（保留引号和换行；长度不变），用来在源码里定位注解和类声明：字符串里的同名文字不算数
function maskStrings(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c !== '"' && c !== "'") { out += c; i += 1; continue; }
    const end = literalEnd(src, i);
    const n = c === '"' && src.startsWith('"""', i) ? 3 : 1; // 两端各留几个引号
    out += src.slice(i, i + n) + src.slice(i + n, end - n).replace(/[^\n]/g, ' ') + src.slice(end - n, end);
    i = end;
  }
  return out;
}
// 找出全部映射注解，连同括号里的原文。括号可以跨行，所以按括号配对截取，不按行匹配
function findMappings(src) {
  const masked = maskStrings(src);
  const out = [];
  const re = /@(Get|Post|Put|Delete|Patch|Request)Mapping\b/g;
  let m;
  while ((m = re.exec(masked))) {
    let end = re.lastIndex;
    let args = '';
    while (end < masked.length && /\s/.test(masked[end])) end += 1;
    if (masked[end] === '(') {
      let depth = 0;
      let i = end;
      for (; i < masked.length; i += 1) {
        if (masked[i] === '(') depth += 1;
        else if (masked[i] === ')' && (depth -= 1) === 0) break;
      }
      args = src.slice(end + 1, i);
      end = i + 1;
    }
    out.push({ verb: m[1], args, at: m.index, end });
    re.lastIndex = end;
  }
  return out;
}
// 映射注解括号里的路径：value = "…"、path = "…"，可以写成数组，也可以是第一个位置参数。
// 一样都没写时路径是空串，表示直接挂在类级根路径上
function mappingPaths(args) {
  const named = args.match(/\b(?:value|path)\s*=\s*(\{[^}]*\}|"(?:[^"\\]|\\.)*")/);
  const positional = named ? null : args.match(/^\s*(\{[^}]*\}|"(?:[^"\\]|\\.)*")/);
  const found = [...((named || positional || { 1: '' })[1].matchAll(/"((?:[^"\\]|\\.)*)"/g))].map((x) => x[1]);
  return found.length ? found : [''];
}
// 从 Spring MVC 控制器里收集「路径 → 允许的方法」。类级根路径是紧挨着类声明的那一个 @RequestMapping，
// 方法级映射只取直接出现在类体里的那些；一个文件里有多个类（辅助类、嵌套类）时各算各的
function collectSpringEndpoints(listFiles, readFile, include) {
  const map = new Map();
  const add = (p, m) => {
    if (!map.has(p)) map.set(p, new Set());
    map.get(p).add(m);
  };
  // Spring 允许映射路径不带前导斜杠；拼出来的路径一律以 / 开头
  const join = (a, b) => {
    const full = [a, b].filter(Boolean).map((s) => String(s).replace(/^\/+|\/+$/g, '')).join('/');
    return full ? '/' + full : '/';
  };
  for (const file of listFiles().filter((f) => include.test(f))) {
    const text = readFile(file);
    if (text == null) continue;
    const src = stripComments(String(text));
    const masked = maskStrings(src);
    const mappings = findMappings(src);
    if (!mappings.length) continue;
    // 每个位置上的花括号深度：类体里的成员比类深一层，嵌套类、匿名类里的更深
    const depth = [];
    for (let i = 0, d = 0; i < masked.length; i += 1) {
      depth.push(d);
      if (masked[i] === '{') d += 1;
      else if (masked[i] === '}') d -= 1;
    }
    const classes = [];
    // 类名可以是中文等任意 Java 标识符
    const classRe = /(?<![@\w])(?:public\s+)?(?:abstract\s+)?(?:final\s+)?(?:class|interface)\s+[\p{L}\p{N}_$]+/gu;
    let found;
    while ((found = classRe.exec(masked))) {
      const open = masked.indexOf('{', found.index);
      let close = -1;
      for (let i = open, d = 0; i >= 0 && i < masked.length; i += 1) {
        if (masked[i] === '{') d += 1;
        else if (masked[i] === '}' && (d -= 1) === 0) { close = i; break; }
      }
      classes.push({ at: found.index, open, close, depth: depth[found.index] });
    }
    // 类级根路径：类声明之前最近的一个 @RequestMapping，中间只允许隔着别的注解和修饰符。
    // 出现成员的结尾（; 或 }）或某个类体的开头（{）就说明它属于前面的成员，不是这个类的。
    // 注解参数里的括号（如 @CrossOrigin(origins = {"*"})）要先跳过，里面的 { } ; 不是成员边界
    const adjacent = (from, to) => {
      let paren = 0;
      for (let i = from; i < to; i += 1) {
        const ch = masked[i];
        if (ch === '(') paren += 1;
        else if (ch === ')') paren -= 1;
        else if (paren === 0 && (ch === ';' || ch === '}' || ch === '{')) return false;
      }
      return true;
    };
    const rootOf = new Map();
    for (const c of classes) {
      const before = mappings.filter((x) => x.verb === 'Request' && x.end <= c.at).pop();
      if (before && adjacent(before.end, c.at)) rootOf.set(c, before);
    }
    const taken = [...rootOf.values()];
    for (const c of classes) {
      const methods = mappings.filter((x) => x.at > c.open && x.at < c.close && depth[x.at] === c.depth + 1 && !taken.includes(x));
      if (!methods.length && !rootOf.has(c)) continue;
      const roots = rootOf.has(c) ? mappingPaths(rootOf.get(c).args) : [''];
      for (const m of methods) {
        // @RequestMapping 没写 method 时接受所有方法
        const verbs = m.verb === 'Request' ? [...m.args.matchAll(/RequestMethod\.(\w+)/g)].map((x) => x[1]) : [m.verb.toUpperCase()];
        for (const root of roots) {
          for (const p of mappingPaths(m.args)) (verbs.length ? verbs : METHODS).forEach((v) => add(join(root, p), v));
        }
      }
    }
  }
  return map;
}

// ---------- 行号定位 ----------
// 每个代码条目是 { repo, path, anchor }：在基线 commit 的文件里找到第一处包含 anchor 的行。
// 用 anchor 而不是手写行号，是为了基线更新后能自动重新定位
function createLocator(readFile) {
  const cache = new Map();
  const errors = [];
  const warnings = [];
  const multiMatched = new Set(); // 同一个锚点常被多个功能引用，提醒只给一次
  const locate = (entry, where) => {
    const key = entry.repo + ':' + entry.path;
    if (!cache.has(key)) cache.set(key, readFile(entry.repo, entry.path));
    const text = cache.get(key);
    if (text == null) {
      errors.push(`文件不存在 [${where}] ${entry.repo}:${entry.path}`);
      return null;
    }
    const lines = String(text).split('\n');
    let idx = -1;
    let hits = 0;
    if (entry.anchor) lines.forEach((l, i) => { if (l.includes(entry.anchor)) { hits += 1; if (idx < 0) idx = i; } });
    else { idx = 0; hits = 1; }
    if (idx < 0) {
      errors.push(`锚点未命中 [${where}] ${entry.repo}:${entry.path} ← ${entry.anchor}`);
      return null;
    }
    // 锚点在文件里出现多次时取的是第一处；它不一定是你想要的那个，值得提醒
    const anchorKey = key + ' ← ' + entry.anchor;
    if (hits > 1 && !multiMatched.has(anchorKey)) {
      multiMatched.add(anchorKey);
      warnings.push(`锚点在文件里出现 ${hits} 处，按第一处（第 ${idx + 1} 行）定位：${where} ${entry.path} ← ${entry.anchor}，确认是不是你要的那一处`);
    }
    return { repo: entry.repo, path: entry.path, line: idx + 1, ...(entry.anchor ? { anchor: entry.anchor } : {}), lines: lines.length };
  };
  return { locate, errors, warnings };
}
// 行号进页面，行数只用来给提示，不进页面
const withoutLines = ({ lines, ...rest }) => rest;
// 文件很长而入口只指到文件头时，新人点进去还要自己找，值得提醒
const isFileHead = (located) => located.line <= 3 && located.lines > 300;

// ---------- 组装 ----------
// notLoaded：装载阶段读不了的内容文件 { 页签id: 原因 }。报错集中在这里，同一个问题不会出现两种说法
function assemble(config, sources, io, baseDir, notLoaded) {
  const errors = [];
  const warnings = [];
  if (!isObj(config)) return { data: null, errors: ['config.js 没有导出一个对象'], warnings };
  const fail = (msg) => errors.push(msg);
  const warn = (msg) => warnings.push(msg);
  checkShapes(config, 'config.js 的 ', fail);
  const list = (v) => (Array.isArray(v) ? v : []);
  // 列表里不是对象的项报出来并跳过，后面才能放心地读字段
  const items = (v, where) => list(v).map((x, i) => { if (!isObj(x)) fail(`${where}第 ${i + 1} 项不是对象`); return x; }).filter(isObj);
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  };
  // 颜色是可选项：省略时由调用方决定回落到什么颜色
  const checkColor = (value, where) => {
    if (value == null) return null;
    if (!HEX_RE.test(value)) { fail(`颜色格式不对：${where} ${value}（要写成 #rrggbb）`); return null; }
    return value;
  };

  if (!isText(config.title)) fail('缺少 title');
  if (!list(config.tabs).length) fail('tabs 里至少要有一个页签');

  // 仓库：链接模板、颜色都从这里算好，页面渲染时不用再判断。
  // 这几张查表用对象不带原型：否则 id 为 constructor 之类的条目会查到 Object.prototype 上去
  const repos = Object.create(null);
  // 基线 commit 在克隆里读得到的仓库。读不了、或 commit 不在时只报一次原因：
  // 这时它的每个条目都读不到，再逐条报「文件不存在」「接口不存在」只会把人引去查路径
  const hasBaseline = Object.create(null);
  for (const [key, r] of Object.entries(isObj(config.repos) ? config.repos : {})) {
    if (!ID_RE.test(key)) fail(`仓库 id 非法：${key}`);
    if (!isObj(r)) { fail(`仓库配置不是对象：${key}`); continue; }
    const remote = r.remote == null ? null : resolveRemote(r.remote);
    // remote 可以不写：没有托管平台的仓库，页面上的代码路径就不带链接
    if (r.remote != null && !remote) fail(`远程地址无法解析：${key} ${JSON.stringify(r.remote)}`);
    if (!SHA_RE.test(r.sha || '')) fail(`commit 必须是 40 位完整哈希：${key} ${r.sha}`);
    for (const field of ['name', 'dir', 'branch', 'sha']) if (!r[field]) fail(`仓库缺少 ${field}：${key}`);
    hasBaseline[key] = false;
    if (SHA_RE.test(r.sha || '') && isText(r.dir)) {
      let state = 'missing';
      // io 抛错表示这个仓库根本读不了（目录不存在、不是 git 仓库、没装 git），和「commit 不存在」是两回事
      try { state = !io.commitExists || io.commitExists(key) ? 'ok' : 'missing'; }
      catch (e) { state = 'unreadable'; fail(`仓库目录读不了：${key}（${e.message}）`); }
      if (state === 'missing') fail(`基线 commit 不存在：${key} ${r.sha}（先 fetch，或改成已有的 commit）`);
      hasBaseline[key] = state === 'ok';
    }
    const color = checkColor(r.color, key);
    repos[key] = {
      name: asText(r.name), label: r.label || asText(r.name), branch: asText(r.branch), sha: r.sha, short: asText(r.sha).slice(0, 7), color,
      soft: softColor(color), web: remote && remote.web, fileTpl: remote && remote.fileTpl, commitTpl: remote && remote.commitTpl,
    };
  }
  const statuses = Object.create(null);
  for (const [id, s] of Object.entries(isObj(config.statuses) ? config.statuses : {})) {
    if (!ID_RE.test(id)) fail(`状态 id 非法：${id}（小写字母、数字、连字符）`);
    if (!isObj(s)) { fail(`状态配置不是对象：${id}`); continue; }
    if (!TONES.includes(s.tone)) fail(`状态的语气非法：${id} ${s.tone}（可选 ${TONES.join(' / ')}）`);
    if (!s.label) fail(`状态缺少 label：${id}`);
    statuses[id] = { label: s.label, tone: s.tone };
  }
  const locator = createLocator((repo, file) => (isObj(repos[repo]) ? io.readFile(repo, file) : null));
  // 路径简写只是为了让内容源短一点，进页面和定位用的都是展开后的真实路径
  const shortcuts = Object.entries(isObj(config.shortcuts) ? config.shortcuts : {}).sort((a, b) => b[0].length - a[0].length);
  for (const [prefix, full] of shortcuts) {
    if (/\s/.test(prefix) || !isText(full)) fail(`路径简写不合法：${prefix}`);
  }
  const expand = (p) => {
    for (const [prefix, full] of shortcuts) if (p.startsWith(prefix)) return full + p.slice(prefix.length);
    return p;
  };
  // 定位之前先确认仓库存在，否则报出来的是「文件不存在」，会误导人去查路径。
  // 没定位出来的条目已经报过错，这里剔掉：进页面的代码列表里不能有 null
  const locateAll = (entries, where) => items(entries, `${where} 的代码条目`).map((e) => {
    if (!isObj(repos[e.repo])) { fail(`仓库不存在 [${where}] ${e.repo}`); return null; }
    return locateEntry(e, where);
  }).filter(Boolean);
  function locateEntry(entry, where) {
    // 从 Windows 资源管理器复制来的路径带反斜杠，一律按 / 处理
    const file = typeof entry.path === 'string' ? expand(entry.path.replace(/\\/g, '/')) : '';
    if (!file) { fail(`代码条目缺少 path [${where}]`); return null; }
    if (entry.anchor != null && typeof entry.anchor !== 'string') { fail(`锚点必须是字符串 [${where}] ${file}`); return null; }
    // 这个仓库的基线读不到：文件自然也读不到，原因已经报过了
    if (!hasBaseline[entry.repo]) return null;
    const located = locator.locate({ ...entry, path: file }, where);
    if (located && isFileHead(located)) warn(`代码入口只指到文件头：${where} ${located.path}（共 ${located.lines} 行），建议把 anchor 写到具体的函数或区块`);
    return located && withoutLines(located);
  }

  // ---- 接口来源：配置了才校验接口，没配置就明确说出来，不让人以为校验过了 ----
  let endpointMap = null;
  // 配了来源、但用不上（repo 没写，或它指向的仓库基线都读不到）：这时不校验接口，原因已经报过，也不再提醒「没有配置 endpoints」
  let sourceUnusable = false;
  const ep = config.endpoints;
  if (isObj(ep) && isObj(ep.spring)) {
    // 每个服务一个仓库时，repo 写成仓库 id 的数组。字段名拼错或漏写时这里是空的，不报错的话接口校验会悄悄失效
    const repoKeys = [].concat(ep.spring.repo || []);
    if (!repoKeys.length) fail('endpoints.spring 缺少 repo：写仓库 id 或仓库 id 的数组');
    // 控制器里声明的是相对路径；有 context-path 或网关前缀时，页面上的完整路径要加上它才能对上
    const prefix = String(ep.spring.prefix || '').replace(/\/+$/, '');
    if (prefix && !prefix.startsWith('/')) fail(`endpoints.spring.prefix 要以 / 开头：${prefix}`);
    // 先单独验正则：等到读仓库时才报的话，仓库暂时读不了就看不到这个错
    let include = null;
    try { include = new RegExp(ep.spring.include || 'Controller\\.java$'); }
    catch (e) { fail(`endpoints.spring.include 不是合法的正则：${ep.spring.include}`); }
    endpointMap = new Map();
    const ready = [];
    for (const repo of repoKeys) {
      if (!isObj(repos[repo])) { fail(`endpoints.spring 指向未配置的仓库：${repo}`); continue; }
      // 基线读不到的仓库收不到接口，不算「收集不到」
      if (!hasBaseline[repo]) continue;
      ready.push(repo);
      if (!include) continue;
      for (const [p, methods] of collectSpringEndpoints(() => io.listFiles(repo), (f) => io.readFile(repo, f), include)) {
        const full = prefix + p;
        if (!endpointMap.has(full)) endpointMap.set(full, new Set());
        methods.forEach((m) => endpointMap.get(full).add(m));
      }
    }
    if (!ready.length) { endpointMap = null; sourceUnusable = true; }
    else if (!endpointMap.size) fail(`没有从 ${ready.join('、')} 里收集到任何接口，检查 endpoints.spring 的配置`);
  } else if (isObj(ep) && Array.isArray(ep.list)) {
    endpointMap = new Map();
    ep.list.forEach((text) => {
      const api = parseApi(text);
      if (!api) { fail(`接口清单写法不合规：${text}（要写成「方法 路径」，如 GET /users）`); return; }
      if (!endpointMap.has(api.path)) endpointMap.set(api.path, new Set());
      endpointMap.get(api.path).add(api.method);
    });
  } else if (ep != null) {
    fail('endpoints 配置不认识：需要 spring 或 list');
  }
  // 一个路径可能同时匹配多条声明（例如 /books/{id} 和 /books/add），所以要看完全部声明：
  // 有一条方法也对就算通过；路径都对但方法都不对，报出来并带上声明里的方法
  const checkApi = (apis, where) => {
    if (!endpointMap) return;
    list(apis).forEach((text) => {
      const api = parseApi(text);
      if (!api) { fail(`接口写法不合规 [${where}] ${text}（要写成「方法 路径」）`); return; }
      const declared = new Set();
      let hit = false;
      for (const [p, methods] of endpointMap) {
        const verdict = apiVerdict(p, methods, api);
        if (verdict === 'ok') { hit = true; break; }
        if (verdict === 'method') methods.forEach((m) => declared.add(m));
      }
      if (hit) return;
      if (declared.size) { fail(`接口方法不符 [${where}] ${text}，接口里声明的是 ${[...declared].join('/')}`); return; }
      fail(`接口不存在 [${where}] ${text}`);
    });
  };

  // ---- 页签内容 ----
  const tabIds = new Set();
  // 文档里的相对链接是相对产物所在目录写的，校验时也按这个目录找
  const outDir = path.dirname(path.resolve(baseDir || '.', isText(config.output) ? config.output : '功能地图.html'));
  // 文档链接只接受 http(s) 地址和相对产物目录的路径。只靠「文件存在」把关不够：
  // 产物目录里碰巧有个同名的文件，javascript:… 就混进来了
  const docProblem = (p) => {
    if (!isText(p)) return '文档链接缺少路径';
    if (/^https?:\/\//i.test(p)) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(p) || /^\/\//.test(p)) return '文档链接只能是 http(s) 地址或相对产物目录的路径';
    return io.exists && !io.exists(path.resolve(outDir, p)) ? '文档链接不存在' : null;
  };
  const requireFields = (obj, fields, where) => fields.forEach((f) => { if (obj[f] == null || obj[f] === '') fail(`${where}缺少 ${f}`); });
  // 不写 status 就是 active，不用定义
  const checkStatus = (status, where) => { if (status != null && status !== 'active' && !isObj(statuses[status])) fail(`状态没有定义：${where} ${status}`); };
  const featureIds = new Set();
  const domainIds = new Set();
  const flowIds = new Set();
  const built = Object.create(null);
  // 端的颜色默认跟随它链接到的页签，这样图里和页签上是同一个颜色
  const tabColorOf = (href) => { const t = typeof href === 'string' && isObj(built[href.slice(1)]) ? built[href.slice(1)] : null; return t && t.color; };
  // 引用目标所在的页签和显示名：功能是「页签名 · 功能名」，业务域是「后端页签名 · 业务域名」
  const refInfo = (kind, id) => {
    for (const t of rawTabs) {
      const src = isObj(sources) ? sources[t.id] : null;
      if (!isObj(src)) continue;
      const found = kind === 'f' && t.kind === 'features' ? list(src.features) : kind === 's' && t.kind === 'backend' ? list(src.domains) : [];
      const item = found.find((x) => isObj(x) && x.id === id);
      if (item) return { tab: t.id, label: `${t.name} · ${item.name}` };
    }
    return null;
  };
  // 页面内部的链接必须指向真实存在的目标，否则点下去没有任何反应
  const checkHref = (href, where) => {
    if (typeof href !== 'string' || !href.startsWith('#')) return;
    const target = href.slice(1);
    const [id, ...rest] = target.split('/');
    // 段落名可以写成原文，也可以写成编码后的形式（引擎生成的链接就是编码的）
    const decode = (part) => { try { return decodeURIComponent(part); } catch (e) { return part; } };
    const section = rest.join('/');
    const names = [section, decode(section)];
    const sectionsOf = (tabId) => {
      if (tabId === 'overview') return ['start', 'ends', 'guide'].concat(isObj(config.architecture) ? ['arch'] : [], list(config.access).length ? ['access'] : []);
      const tab = built[tabId];
      if (!tab) return [];
      if (tab.kind === 'features') return tab.features.map((f) => f.group);
      if (tab.kind === 'backend') return ['domains', 'timers', 'sockets'].filter((k) => list(tab[k]).length);
      return tab.sections.map((s) => s.id).concat('maintain');
    };
    // 总览是引擎自带的页签，不在 tabIds 里
    const hit = !rest.length ? tabIds.has(target) || target === 'overview' : (tabIds.has(id) || id === 'overview') && names.some((n) => sectionsOf(id).includes(n));
    if (!hit) fail(`链接目标不存在：${where}${href}`);
  };
  // 架构图里的节点只链接到页签
  const checkTabHref = (href, where) => {
    if (href == null || href === '') return;
    if (typeof href !== 'string' || !href.startsWith('#')) return fail(`architecture 里的 href 只能是站内链接（#页签id）：${where}${href}`);
    checkHref(href, where);
  };

  const rawTabs = items(config.tabs, 'tabs ');
  for (const tab of rawTabs) {
    if (!ID_RE.test(tab.id || '') || tab.id === 'overview' || tabIds.has(tab.id)) fail(`页签 id 重复或非法：${tab.id}（小写字母、数字、连字符，且不能用 overview）`);
    tabIds.add(tab.id);
    if (!KINDS.includes(tab.kind)) fail(`页签类型非法：${tab.id} ${tab.kind}（可选 ${KINDS.join(' / ')}）`);
    if (!tab.name) fail(`页签缺少 name：${tab.id}`);
    const loaded = isObj(sources) && own(sources, tab.id);
    if (!loaded || sources[tab.id] == null) {
      // 装载阶段读不了的文件（不存在、语法错误…），原因由 notLoaded 带进来；没带原因就是没配置，或者文件里没导出对象
      const why = isObj(notLoaded) && own(notLoaded, tab.id) ? notLoaded[tab.id] : null;
      const said = why === '文件不存在' ? `内容源文件不存在：${tab.id} ${tab.source}` : why ? `内容源加载失败：${tab.id} ${tab.source}（${why}）`
        : loaded ? `内容文件 ${tab.id}（${tab.source}）没有导出一个对象` : `内容源缺失：${tab.id}（检查 source 路径 ${tab.source}）`;
      fail(said);
      continue;
    }
    // 内容文件导出的是数组或别的值时，页签会整个消失；按字段名查类型，写错的逐个报出来
    if (!isObj(sources[tab.id])) { fail(`内容文件 ${tab.id}（${tab.source}）必须导出一个对象`); continue; }
    checkShapes(sources[tab.id], `内容文件 ${tab.id} 的 `, fail, { apiAsList: true, stepsAsObjects: tab.kind === 'flows' });
    // 每种页签只读固定的几个字段。拼错的字段名（feature 少个 s）、放错 kind 的整个文件都会让内容静默消失，所以提醒一句
    const [layout, content] = CONTENT_FIELDS[tab.kind];
    Object.keys(sources[tab.id]).filter((k) => !layout.includes(k)).forEach((k) => warn(`内容文件 ${tab.id}（${tab.source}）的 ${k} 不会被使用：${tab.kind} 页签只认 ${layout.join('、')}`));
    if (!content.some((k) => sources[tab.id][k] != null)) warn(`内容文件 ${tab.id}（${tab.source}）里没有 ${tab.kind} 页签要读的内容（${content.join('、')}），页签会是空的`);
  }
  // 引擎只渲染一个须知页签
  if (rawTabs.filter((t) => t.kind === 'notes').length > 1) fail('只能有一个 notes 页签');
  // 后端页签最先处理：业务域的 id 要先登记，功能页签和须知里的引用才能校验；功能其次；流程引用功能和业务域，排在这两者之后；须知放最后
  const RANK = { backend: 0, features: 1, flows: 2, notes: 3 };
  const ordered = rawTabs.filter((t) => isObj(sources) && isObj(sources[t.id])).sort((a, b) => (RANK[a.kind] || 0) - (RANK[b.kind] || 0));
  for (const tab of ordered) {
    const src = sources[tab.id];
    const color = tab.kind === 'notes' ? undefined : checkColor(tab.color, tab.id);
    const page = { id: tab.id, name: asText(tab.name), kind: tab.kind, color, soft: softColor(color), desc: asText(tab.desc), intro: asText(src.intro) };
    if (tab.kind === 'features') {
      built[tab.id] = { ...page, features: items(src.features, `页签「${tab.name}」的功能列表 `).map((f) => {
        const where = `功能 ${f.id}`;
        if (!ID_RE.test(f.id || '')) fail(`功能 id 非法：${f.id}（小写字母、数字、连字符）`);
        if (featureIds.has(f.id)) fail(`功能 id 重复：${f.id}`);
        featureIds.add(f.id);
        requireFields(f, ['name', 'desc', 'group', 'steps', 'effect'], `${where} `);
        checkStatus(f.status, where);
        list(f.domains).forEach((d) => { if (!domainIds.has(d)) fail(`功能 ${f.id} 引用了不存在的业务域 ${d}`); });
        checkApi(f.api, where);
        return {
          id: f.id, tab: tab.id, group: f.group, name: f.name, status: f.status, domains: list(f.domains), desc: f.desc,
          steps: list(f.steps), effect: f.effect, code: locateAll(f.code, where), api: list(f.api), notes: f.notes == null ? '' : f.notes,
        };
      }) };
    } else if (tab.kind === 'backend') {
      built[tab.id] = {
        ...page,
        // 这一栏默认叫「控制器」；不是 Spring 的后端可以改叫「路由」「接口模块」等
        controllerLabel: asText(src.controllerLabel),
        domains: items(src.domains, `页签「${tab.name}」的业务域列表 `).map((d) => {
          const where = `业务域 ${d.id}`;
          if (!ID_RE.test(d.id || '')) fail(`业务域 id 非法：${d.id}（小写字母、数字、连字符）`);
          if (domainIds.has(d.id)) fail(`业务域 id 重复：${d.id}`);
          domainIds.add(d.id);
          requireFields(d, ['name', 'desc'], `${where} `);
          checkStatus(d.status, where);
          checkApi(d.api, where);
          return {
            id: d.id, name: d.name, status: d.status, desc: d.desc, controllers: list(d.controllers).map(String), api: list(d.api),
            code: locateAll(d.code, where), notes: d.notes == null ? '' : d.notes,
          };
        }),
        timers: items(src.timers, `页签「${tab.name}」的定时任务列表 `).map((t) => {
          requireFields(t, ['name', 'cron', 'desc'], '定时任务 ');
          return { name: t.name, cron: t.cron, desc: t.desc, code: locateAll(t.code, `定时任务 ${t.name}`) };
        }),
        timerNotes: asText(src.timerNotes),
        sockets: items(src.sockets, `页签「${tab.name}」的 WebSocket 列表 `).map((s) => { requireFields(s, ['path', 'name', 'desc'], 'WebSocket 端点 '); return { path: s.path, name: s.name, desc: s.desc }; }),
        socketNotes: asText(src.socketNotes),
        socketCode: locateAll(src.socketCode, 'WebSocket'),
      };
    } else if (tab.kind === 'flows') {
      built[tab.id] = { ...page, flows: items(src.flows, `页签「${tab.name}」的流程列表 `).map((w) => {
        const where = `流程 ${w.id}`;
        if (!ID_RE.test(w.id || '')) fail(`流程 id 非法：${w.id}（小写字母、数字、连字符）`);
        if (flowIds.has(w.id)) fail(`流程 id 重复：${w.id}`);
        flowIds.add(w.id);
        requireFields(w, ['name', 'desc', 'steps'], `${where} `);
        const steps = items(w.steps, `${where}的步骤列表 `);
        // 只有一段的不是流程：写进功能的 effect 或须知的通用约定就够了
        if (list(w.steps).length && steps.length < 2) fail(`${where}至少要有 2 步`);
        return {
          id: w.id, tab: tab.id, name: w.name, desc: w.desc,
          steps: steps.map((s, i) => {
            const at = `${where}第 ${i + 1} 步`;
            requireFields(s, ['ref', 'text'], `${at} `);
            const [kind, id] = String(s.ref).split(':');
            // 每一步都要落到地图里已有的条目上：功能改名或下线后这里会报错，流程不会悄悄断链
            if (!refInfo(kind, id)) fail(`${at}引用了不存在的条目：${s.ref}（写成 f:功能id 或 s:业务域id）`);
            return { text: s.text, kind, id };
          }),
          notes: w.notes == null ? '' : w.notes,
        };
      }) };
    } else {
      built[tab.id] = { ...page, sections: noteSections(src) };
    }
  }
  function noteSections(src) {
    const titles = { ...NOTE_TITLES, ...(isObj(src.titles) ? src.titles : {}) };
    const order = Array.isArray(src.order) ? src.order : Object.keys(NOTE_TITLES);
    order.forEach((key) => { if (typeof key !== 'string' || !own(NOTE_TITLES, key)) fail(`未知的段落名：${key}（可选 ${Object.keys(NOTE_TITLES).join(' / ')}）`); });
    const sections = [];
    const add = (key, type, extra) => { if (src[key] != null && (typeof src[key] !== 'object' || Object.keys(src[key]).length)) sections.push({ id: key.toLowerCase(), title: asText(titles[key]), type, ...extra }); };
    order.forEach((key) => {
      if (key === 'noEntry') {
        add(key, 'noentry', { items: items(src[key], '无入口功能列表 ').map((n) => { requireFields(n, ['name', 'desc'], '无入口功能 '); checkStatus(n.status, `无入口功能 ${n.name}`); return { name: n.name, status: n.status, desc: n.desc, code: locateAll(n.code, `无入口功能 ${n.name}`) }; }) });
      } else if (key === 'deprecated') {
        add(key, key, {
          items: items(src[key], '已下线功能列表 ').map((it) => {
            requireFields(it, ['summary', 'policy'], '已下线功能 ');
            const doc = it.doc ? { title: asText(it.doc.title), href: asText(it.doc.path) } : null;
            if (doc && docProblem(doc.href)) fail(`${docProblem(doc.href)}：${doc.href}`);
            return {
              name: asText(it.name), summary: it.summary, policy: it.policy, doc,
              refs: list(it.refs).map((ref) => {
                const [kind, id] = String(ref).split(':');
                const target = refInfo(kind, id);
                if (!target) { fail(`引用了不存在的条目：${ref}（写成 f:功能id 或 s:业务域id）`); return null; }
                return { href: '#' + kind + '/' + id, label: target.label };
              }).filter(Boolean),
            };
          }),
        });
      } else if (key === 'conventions') {
        add(key, key, { items: items(src[key], '通用约定列表 ').map((c) => { requireFields(c, ['title', 'text'], '通用约定 '); return { title: c.title, text: c.text }; }) });
      } else if (key === 'dead') {
        add(key, key, {
          items: items(src[key], '无入口文件列表 ').map((d) => {
            const where = '无入口文件';
            requireFields(d, ['repo', 'path', 'note'], `${where} `);
            if (!isObj(repos[d.repo])) { fail(`仓库不存在 [${where}] ${d.repo}`); return null; }
            const located = locateEntry(d, where);
            return located && { code: located, note: d.note };
          }).filter(Boolean),
          notes: list(src.deadNotes).map(String),
        });
      } else if (key === 'docs') {
        add(key, key, { items: items(src[key], '相关文档列表 ').map((d) => { requireFields(d, ['title', 'path'], '相关文档 '); if (docProblem(d.path)) fail(`${docProblem(d.path)}：${d.path}`); return { title: d.title, href: d.path, desc: asText(d.desc) }; }) });
      } else if (key === 'security') {
        if (src.securityNote != null && src.securityNote !== '') sections.push({ id: key, title: asText(titles[key]), type: key, text: src.securityNote });
      }
    });
    return sections;
  }

  const apiUsed = rawTabs.some((t) => isObj(sources) && isObj(sources[t.id]) && (list(sources[t.id].features).some((f) => isObj(f) && list(f.api).length) || list(sources[t.id].domains).some((d) => isObj(d) && list(d.api).length)));
  if (!endpointMap && apiUsed && !sourceUnusable) warn('没有配置 endpoints，内容源里的接口路径没有校验');

  // ---- 架构图与访问方式 ----
  let architecture = null;
  if (config.architecture != null) {
    const a = config.architecture;
    if (!isObj(a)) fail('architecture 不是对象');
    else {
      const b = isObj(a.backend) ? a.backend : {};
      // 按显示宽度估字符数：全角算 1 个字宽，半角算半个。后端节点横跨整张图，不用提醒
      const warnLong = (text, max, where) => {
        const width = [...String(text)].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 0.5 : 1), 0);
        if (width > max) warn(`${where}的文字偏长，图里可能放不下（约 ${width} 个字宽，上限 ${max}）：${text}`);
      };
      requireFields(b, ['title'], 'architecture.backend ');
      checkTabHref(b.href, 'architecture.backend');
      if (list(b.lines).length > 1) fail('architecture.backend.lines 最多 1 行，再多会和下面的业务域标签重叠');
      architecture = {
        backend: {
          title: b.title, lines: list(b.lines).map(asText), href: typeof b.href === 'string' ? b.href : '',
          color: checkColor(b.color, 'architecture.backend') || tabColorOf(b.href),
          chips: b.chips === 'domains' ? rawTabs.flatMap((t) => (t.kind === 'backend' && isObj(built[t.id]) ? built[t.id].domains.map((d) => d.name) : [])) : list(b.chips).map(String),
        },
        ends: items(a.ends, 'architecture.ends ').map((end) => {
          if (!end.title) fail('architecture.ends 里有端缺少 title');
          if (list(end.roles).length > 2) fail(`使用方最多 2 个：${end.title}（并排放不下）`);
          if (list(end.lines).length > 2) fail(`architecture.ends 的说明最多 2 行：${end.title}`);
          checkTabHref(end.href, `architecture.ends ${end.title}`);
          warnLong(end.title, 15, `端 ${end.title} 的标题`);
          list(end.lines).forEach((line) => {
            // {count:页签id} 在页面上展开成「N 项功能」，只有功能页签有可数的条目
            for (const m of asText(line).matchAll(/\{count:([\w-]+)\}/g)) {
              if (!isObj(built[m[1]]) || built[m[1]].kind !== 'features') fail(`架构图里 {count:${m[1]}} 指向的页签不存在，或不是功能页签：${end.title}`);
            }
            warnLong(line, 20, `端 ${end.title} 的说明`);
          });
          const roles = items(end.roles, `端 ${end.title} 的使用方 `).map((r) => {
            if (!r.title) fail(`使用方缺少 title：${end.title}`);
            warnLong(r.title, 12, `使用方 ${r.title} 的标题`);
            list(r.lines).forEach((line) => warnLong(line, 16, `使用方 ${r.title} 的说明`));
            return { title: r.title, lines: list(r.lines).map(asText), label: asText(r.label) };
          });
          return {
            title: end.title, lines: list(end.lines).map(asText), href: typeof end.href === 'string' ? end.href : '', edge: asText(end.edge),
            color: checkColor(end.color, `architecture.ends ${end.title}`) || tabColorOf(end.href), roles,
          };
        }),
        externals: items(a.externals, 'architecture.externals ').map((x) => {
          if (!x.title) fail('architecture.externals 里有节点缺少 title');
          if (list(x.lines).length > 1) fail(`architecture.externals 的说明最多 1 行：${x.title}`);
          warnLong(x.title, 16, `外部依赖 ${x.title} 的标题`);
          list(x.lines).forEach((line) => warnLong(line, 22, `外部依赖 ${x.title} 的说明`));
          return { title: x.title, lines: list(x.lines).map(asText), bidirectional: Boolean(x.bidirectional) };
        }),
      };
    }
  }
  const access = items(config.access, '访问方式列表 ').map((x) => {
    requireFields(x, ['end', 'online', 'api', 'local', 'pre'], `访问方式 ${x.end} `);
    const color = checkColor(x.color, `访问方式 ${x.end}`) || tabColorOf('#' + x.tab);
    return { end: x.end, color: color || '#5b6b8c', soft: softColor(color) || '#eceff5', online: x.online, api: x.api, local: x.local, localNote: asText(x.localNote), pre: x.pre };
  });

  // 页面用不到路径简写：内容里的简写在定位时已经展开成真实路径
  const data = {
    title: config.title, brand: config.brand || config.title, generatedAt: config.generatedAt || today(),
    maintain: asText(config.maintain),
    repos, statuses,
    tabs: rawTabs.filter((t) => isObj(built[t.id])).map((t) => built[t.id]),
    architecture, access,
  };
  return { data, errors: [...errors, ...locator.errors], warnings: [...warnings, ...locator.warnings] };
}

module.exports = { resolveRemote, softColor, parseApi, apiVerdict, collectSpringEndpoints, createLocator, assemble };
