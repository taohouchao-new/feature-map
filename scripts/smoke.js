#!/usr/bin/env node
'use strict';
// 产物冒烟测试。用法：node smoke.js <地图目录>
// 在 Node 里用一个最小的 DOM 桩把产物页面的脚本真正跑起来：逐个页签、逐条深链接、逐个站内链接渲染一遍，
// 再走一遍展开、复制、搜索、状态筛选、切换页签。它代替不了在真实浏览器里看效果，但能在没有浏览器工具的环境里
// 拦住「页面起不来」「某个锚点渲染出错」「计数和列表对不上」「链接指向不存在的段落」这类问题。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 刚好够页面脚本启动和响应事件的 DOM：写进元素的 HTML 都记下来，供检查
function stubDom() {
  const elements = new Map();
  const listeners = {};
  const calls = { lastById: null }; // 最近一次按 id 取过的元素，用来知道页面把锚点定位到了哪里
  // classList 要能真的增删：页面脚本靠 toggle 的返回值判断一个功能现在是展开还是收起
  const classList = () => {
    const names = new Set();
    const toggle = (name) => { if (names.has(name)) names.delete(name); else names.add(name); return names.has(name); };
    return { add: (n) => names.add(n), remove: (n) => names.delete(n), contains: (n) => names.has(n), toggle };
  };
  const make = () => ({
    innerHTML: '', textContent: '', value: '', hidden: false, id: '', dataset: {}, offsetHeight: 80, classList: classList(),
    style: { setProperty() {} },
    focus() {}, select() {}, setAttribute() {}, scrollIntoView() {}, getBoundingClientRect: () => ({ top: 0 }), closest: () => null, querySelector: () => null,
    addEventListener(type, fn) { (listeners[this.sel + ' ' + type] = listeners[this.sel + ' ' + type] || []).push(fn); },
  });
  const get = (sel) => { if (!elements.has(sel)) { elements.set(sel, make()); elements.get(sel).sel = sel; } return elements.get(sel); };
  const on = (key, type, fn) => { (listeners[key + ' ' + type] = listeners[key + ' ' + type] || []).push(fn); };
  const document = {
    documentElement: { style: { setProperty() {} } },
    body: { appendChild() {}, removeChild() {} },
    querySelector: get, querySelectorAll: () => [], createElement: make,
    getElementById: (id) => { calls.lastById = id; return get('#' + id); },
    addEventListener: (type, fn) => on('document', type, fn),
    execCommand: () => true,
  };
  const sandbox = {
    document,
    // 页面脚本优先用 navigator.clipboard 复制，没有这个 API 或写入被拒绝时退回 execCommand。
    // 这里把 clipboard 写成一调用就成功；后面的检查会分别拿掉它、让它失败，三条路在冒烟里都走得到
    navigator: { clipboard: { writeText: () => ({ then: (ok) => ok && ok() }) } },
    console,
    // 页面里的延时只有「提示自动消失」，不在冒烟范围内，不接真的定时器拖着进程
    setTimeout: () => 0, clearTimeout() {},
    location: { hash: '' },
    // 真实浏览器把 file:// 和 https 都算作安全上下文
    window: { scrollY: 0, scrollTo() {}, requestAnimationFrame: () => 0, isSecureContext: true, addEventListener: (type, fn) => on('window', type, fn) },
  };
  sandbox.globalThis = sandbox;
  // 事件处理里抛出的异常：浏览器里只会打到控制台，这里记下来报给调用方，不让它冒出来打断后面的检查
  const errors = [];
  const fire = (key, type, ev) => (listeners[key + ' ' + type] || []).forEach((fn) => {
    try { fn({ target: get(key), preventDefault() {}, ...ev }); } catch (e) { errors.push(`处理 ${type} 事件时抛错：${e.message}`); }
  });
  return { sandbox, get, calls, fire, classList, errors };
}

const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
const count = (html, re) => (html.match(re) || []).length;

function runSmoke(html) {
  const problems = [];
  const report = { tabs: [], features: 0, domains: 0, flows: 0 };
  const dom = stubDom();
  let data;
  try {
    // 产物里的两个脚本按原样执行；末尾把数据带出来，后面的检查要知道有哪些页签和条目
    vm.runInContext(scriptsOf(html) + '\n;globalThis.__data = DATA;', vm.createContext(dom.sandbox), { filename: 'page.html' });
    data = dom.sandbox.__data;
  } catch (e) {
    return { problems: ['页面脚本启动失败：' + e.message], report };
  }
  const check = (ok, msg) => { if (!ok) problems.push(msg); };
  const main = () => dom.get('#main').innerHTML;
  const go = (hash) => { dom.calls.lastById = null; dom.sandbox.location.hash = hash; dom.fire('window', 'hashchange'); return main(); };
  const search = (q) => { dom.fire('#search', 'input', { target: { value: q } }); return main(); };
  const filterBy = (status) => dom.fire('#side', 'click', { target: { closest: (sel) => (sel === '.chip' ? { dataset: { status } } : null) } });
  const active = () => (dom.get('#tabs').innerHTML.match(/class="tab active" href="#([^"]+)"/) || [])[1];
  const countText = () => dom.get('#search-count').textContent;
  const tabsOf = (kind) => data.tabs.filter((t) => t.kind === kind);
  // 第一个有功能的页签、第一个有定时任务的页签：后面的搜索、复制、展开都在它们上面做
  const first = tabsOf('features').find((t) => t.features.length);
  const backend = tabsOf('backend').find((t) => t.timers.length);
  // 渲染结果里出现这些写法，几乎都是文案键或字段名写错了。内容源自己写到这些词（如说明里提到 undefined）不算，
  // 所以拿命中的词去数据里找一遍。只找数据里的文字：数据里总有结构性的 null（architecture: null 之类），
  // 把它们算进去的话 null 就永远查不出来
  const strings = [];
  (function collect(v) { if (typeof v === 'string') strings.push(v); else if (Array.isArray(v)) v.forEach(collect); else if (v && typeof v === 'object') Object.values(v).forEach(collect); })(data);
  const written = strings.join('\n');
  const sane = (out, where) => {
    // 整段文字就是 undefined 或 null 时，数据里得有一处文字正好等于它才算作者写的；别的写法只要数据里出现过就算
    const bare = [...out.matchAll(/>(undefined|null)</g)].map((m) => m[1]).filter((w) => !strings.includes(w));
    const part = [...out.matchAll(/(undefined 个|null 个)|(\[object )|[：:](undefined|null)\b/g)].map((m) => m[1] || m[2] || m[3]).filter((w) => !written.includes(w));
    const odd = bare[0] || part[0];
    check(!odd, `${where}的渲染结果里出现了 ${odd && odd.trim()}，多半是文案键或字段名写错了`);
  };

  // 每个页签：数据里有几条，页面上就渲染出几条；左侧目录指向的段落都在；页签高亮正确
  const links = new Set();
  for (const id of ['overview', ...data.tabs.map((t) => t.id)]) {
    const tab = data.tabs.find((t) => t.id === id);
    const name = tab ? tab.name : '总览';
    const out = go('#' + id);
    const unit = !tab ? [] : tab.kind === 'features' ? ['项功能', /<article class="feat/g] : tab.kind === 'flows' ? ['条流程', /<article class="feat flow/g] : tab.kind === 'backend' ? ['个业务域', /<article class="dom/g] : ['个段落', /<section class="group" id="n-(?!maintain")/g];
    // 总览的段落：阅读顺序、架构图、各端、访问方式、使用说明
    const items = unit.length ? count(out, unit[1]) : count(out, /<section class="(?:arch|group|card(?: start)?)" id="o-/g);
    report.tabs.push(`${name}：${items} ${unit.length ? unit[0] : '个段落'}`);
    // 本来就没有条目的页签显示空态提示，不算渲染失败；所以比的是「数据里的条数」而不是「有没有东西」
    const expected = !tab ? 0 : tab.kind === 'features' ? tab.features.length : tab.kind === 'flows' ? tab.flows.length : tab.kind === 'backend' ? (tab.domains || []).length + (tab.timers || []).length + (tab.sockets || []).length : tab.sections.length;
    // 后端页签里定时任务和 WebSocket 是表格行，表头是 <tr><th>，不会被算进去
    const shown = tab && tab.kind === 'backend' ? count(out, /<article class="dom|<tr><td/g) : items;
    if (tab) check(shown === expected, `页签「${name}」的条目数对不上：数据里 ${expected} 条，页面上渲染出 ${shown} 条`);
    else check(shown > 0, '总览渲染出来是空的');
    sane(out, `页签「${name}」`);
    check(active() === id, `锚点 #${id} 没有高亮对应的页签`);
    for (const sel of ['#side', '#main', '#tabs']) for (const m of dom.get(sel).innerHTML.matchAll(/href="(#[^"]+)"/g)) links.add(m[1]);
    for (const m of dom.get('#side').innerHTML.matchAll(/data-target="([^"]+)"/g)) check(out.includes(`id="${m[1]}"`), `页签「${name}」的目录链接指向了不存在的元素 #${m[1]}`);
  }
  const baseline = dom.get('#baseline').innerHTML;
  check(/代码基线/.test(baseline), '顶栏的基线行没有渲染出来');
  check(Object.values(data.repos).every((r) => baseline.includes('<code>' + r.short + '</code>')), '顶栏的基线行没有列出全部代码仓的 commit');

  // 深链接：每条功能、每个业务域都要能打开并定位
  for (const tab of data.tabs) {
    for (const f of tab.features || []) {
      report.features += 1;
      check(go('#f/' + f.id).includes(`class="feat open" id="f-${f.id}"`), `深链接 #f/${f.id} 没有打开并展开目标`);
    }
    for (const d of tab.domains || []) {
      report.domains += 1;
      check(go('#s/' + d.id).includes(`id="d-${d.id}"`), `深链接 #s/${d.id} 找不到目标业务域`);
    }
    for (const w of tab.flows || []) {
      report.flows += 1;
      check(go('#w/' + w.id).includes(`class="feat flow open" id="w-${w.id}"`), `深链接 #w/${w.id} 没有打开并展开目标流程`);
    }
  }
  // 页面上出现过的每个站内链接：要落到对应的页签；带段落的，要找得到那个段落
  const ownerTab = (href) => {
    const [kind, id] = href.slice(1).split('/');
    if (kind === 'f') return data.tabs.find((t) => (t.features || []).some((f) => f.id === id)).id;
    if (kind === 's') return data.tabs.find((t) => (t.domains || []).some((d) => d.id === id)).id;
    if (kind === 'w') return data.tabs.find((t) => (t.flows || []).some((w) => w.id === id)).id;
    try { return decodeURIComponent(href.slice(1)).split('/')[0]; } catch (e) { return ''; }
  };
  for (const href of links) {
    const out = go(href);
    const want = ownerTab(href);
    check(active() === want, `链接 ${href} 没有落到对应的页签（应在「${want}」，当前高亮的是「${active()}」）`);
    if (href.slice(1).includes('/')) check(dom.calls.lastById && out.includes(`id="${dom.calls.lastById}"`), `链接 ${href} 找不到要定位到的段落`);
  }
  for (const hash of ['#f/not-exist', '#s/not-exist', '#w/not-exist', '#no-such-tab', '#%%%']) {
    sane(go(hash), '非法锚点的回落结果');
    check(active() === 'overview', `非法锚点 ${hash} 没有回落到总览`);
  }

  // 展开/收起与复制：页面脚本里真正改 DOM 的交互
  if (first) {
    const f = first.features[0];
    const opened = () => go('#' + first.id).includes(`class="feat open" id="f-${f.id}"`);
    // 页面脚本靠 classList.toggle 的返回值判断现在是展开还是收起，所以要给它一个真的会翻转的元素
    const art = { id: 'f-' + f.id, classList: dom.classList(), querySelector: () => ({ setAttribute() {} }), closest: () => null };
    const onHead = { closest: (sel) => (sel === '.feat-head' ? { parentElement: art } : null) };
    go('#f/' + f.id); // 深链接会把它展开
    art.classList.add('open');
    dom.fire('#main', 'click', { target: onHead });
    check(!opened(), `点标题收起「${f.name}」后，重新渲染它还开着`);
    dom.fire('#main', 'keydown', { key: 'Enter', target: onHead });
    check(opened(), `按 Enter 展开「${f.name}」后，重新渲染它没有展开`);

    // 属性值是转义过的，页面脚本从 dataset 里拿到的是浏览器解出来的原文
    const copied = (go('#' + first.id).match(/data-copy="([^"]+)"/) || [])[1];
    check(copied || !first.features.some((x) => (x.code || []).length), `页签「${first.name}」有代码入口，却没有渲染出复制按钮`);
    if (copied) {
      const text = copied.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      const clickCopy = () => dom.fire('#main', 'click', { target: { closest: (sel) => (sel === '.copy' ? { dataset: { copy: text } } : null) } });
      const done = '点「复制」后没有出现复制成功的提示';
      const shown = () => dom.get('#toast').textContent === '已复制：' + text;
      // 三种环境各点一次：有 Clipboard API；没有（或不在安全上下文）；有但写入被拒绝，应退回 execCommand
      const cases = [
        ['有 Clipboard API', () => {}],
        ['没有 Clipboard API', () => { delete dom.sandbox.navigator.clipboard; }],
        ['Clipboard API 写入被拒绝', () => { dom.sandbox.navigator.clipboard = { writeText: () => ({ then: (ok, reject) => reject && reject() }) }; }],
      ];
      for (const [where, arrange] of cases) {
        arrange();
        clickCopy();
        check(shown(), `${done}（${where}时）`);
        dom.get('#toast').textContent = '';
      }
    }
  }

  // 搜索：计数要和列表里实际剩下的条目一致；总览的计数是各页签之和。
  // 没有可搜的条目时也照样搜：这时各处的计数都该是「无结果」，不能是空白。
  // 名字先转成字符串：数据不规范时（构建已经拦住）冒烟自己不该崩
  const word = first ? String(first.features[0].name).slice(0, 2) : backend ? String(backend.timers[0].name).slice(0, 2) : '功能';
  search(word);
  if (first) {
    go('#' + first.id);
    const shown = count(main(), /<article class="feat/g);
    check(countText() === (shown ? `${shown} 条结果` : '无结果'), `在「${first.name}」搜「${word}」：计数显示「${countText()}」，列表里实际 ${shown} 条`);
  }
  const perTab = data.tabs.filter((t) => t.kind !== 'notes').map((t) => { go('#' + t.id); return Number((countText().match(/\d+/) || [])[0] || 0); });
  go('#overview');
  const total = perTab.reduce((a, b) => a + b, 0);
  check(countText() === (total ? `${total} 条结果` : '无结果'), `在总览搜「${word}」：各页签合计 ${total} 条，总览显示「${countText()}」`);
  sane(main(), '总览的搜索结果区');
  const hit = tabsOf('backend').find((t) => t.timers.some((x) => String(x.name).includes(word)));
  if (hit) check(main().includes(`href="#${hit.id}/timers"`), `总览搜「${word}」：命中的定时任务没有链接到后端页签`);
  const injected = search('<img src=x onerror=alert(1)>');
  check(!/<img src=x/.test(injected), '搜索词里的 HTML 没有被转义');
  sane(injected, '总览的搜索结果区');
  dom.fire('#search-clear', 'click');
  check(countText() === '', '清除搜索词后，结果计数没有清掉');

  // 状态筛选：剩下来的条目与所选状态相符；计数在筛选之后仍然对得上；切到别的页签要复位
  const statusTab = tabsOf('features').find((t) => t.features.some((f) => f.status && f.status !== 'active'));
  if (statusTab) {
    const status = statusTab.features.find((f) => f.status && f.status !== 'active').status;
    const label = (data.statuses[status] || {}).label || status;
    go('#' + statusTab.id);
    check(count(main(), /<article class="feat/g) === statusTab.features.length, `页签「${statusTab.name}」初始没有显示全部功能`);
    filterBy(status);
    const left = statusTab.features.filter((f) => f.status === status).length;
    check(count(main(), /<article class="feat/g) === left, `在「${statusTab.name}」筛「${label}」：应剩 ${left} 项，实际 ${count(main(), /<article class="feat/g)} 项`);
    if (left) {
      search(word);
      const n = count(main(), /<article class="feat/g);
      check(countText() === (n ? `${n} 条结果` : '无结果'), `在「${statusTab.name}」筛「${label}」后搜「${word}」：计数显示「${countText()}」，列表里实际 ${n} 条`);
      dom.fire('#search-clear', 'click');
    }
    const other = tabsOf('features').find((t) => t.id !== statusTab.id);
    if (other) {
      go('#' + other.id);
      check(count(main(), /<article class="feat/g) === other.features.length, `在「${statusTab.name}」筛「${label}」后切到「${other.name}」：应显示全部 ${other.features.length} 项，实际 ${count(main(), /<article class="feat/g)} 项（筛选被带到了下一页）`);
    }
  }
  const backendWithStatus = tabsOf('backend').find((t) => t.timers.length && (t.domains || []).some((d) => d.status && d.status !== 'active'));
  if (backendWithStatus) {
    const tab = backendWithStatus;
    const section = (out, key) => { const at = out.indexOf(`id="sec-${tab.id}-${key}"`); return at < 0 ? '' : out.slice(at, out.indexOf('</section>', at)); };
    go('#' + tab.id);
    const before = ['timers', 'sockets'].map((key) => section(main(), key));
    filterBy(tab.domains.find((d) => d.status && d.status !== 'active').status);
    check(before.every((sec, i) => sec === section(main(), ['timers', 'sockets'][i])), `在「${tab.name}」按状态筛选后，定时任务或 WebSocket 部分跟着变了（它们没有状态可筛）`);
  }
  problems.push(...[...new Set(dom.errors)].map((e) => '页面脚本' + e));
  return { problems, report };
}

function main() {
  const dir = path.resolve(process.argv[2] || '.');
  const configFile = path.join(dir, 'config.js');
  if (!fs.existsSync(configFile)) {
    console.error(`找不到 ${configFile}`);
    console.error('用法：node smoke.js <地图目录>');
    return 2;
  }
  const config = require(configFile);
  const file = path.resolve(dir, config && typeof config.output === 'string' && config.output ? config.output : '功能地图.html');
  if (!fs.existsSync(file)) {
    console.error(`找不到产物 ${file}，先运行 build.js`);
    return 2;
  }
  const { problems, report } = runSmoke(fs.readFileSync(file, 'utf8'));
  for (const line of report.tabs) console.log('  ' + line);
  console.log(`  深链接：${report.features} 项功能、${report.domains} 个业务域、${report.flows} 条流程`);
  if (problems.length) {
    console.error(`冒烟失败，共 ${problems.length} 处：`);
    problems.slice(0, 30).forEach((p) => console.error('  - ' + p));
    if (problems.length > 30) console.error(`  …还有 ${problems.length - 30} 处`);
    return 1;
  }
  console.log('冒烟通过：页面脚本在最小 DOM 里启动成功，并跑完了全部页签、站内链接和交互。显示效果仍需在真实浏览器里打开确认。');
  return 0;
}

if (require.main === module) process.exit(main());
module.exports = { runSmoke };
