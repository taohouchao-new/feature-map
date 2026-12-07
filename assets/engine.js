/*
 * 功能地图渲染引擎：只依赖传入的 DATA，产出 HTML 字符串和状态计算，不触碰 DOM。
 * 浏览器里由 app.js 调用；Node 里被测试直接 require。
 */
(function (root) {
  'use strict';

  const OVERVIEW = 'overview';
  // 没有配置颜色时，后端相关元素（业务域、接口标签）用的默认色
  const FALLBACK_COLOR = '#b45309';
  const FALLBACK_SOFT = '#fdf0dc';
  // 页面文案集中放这里，改文案时不用翻渲染逻辑
  const L = {
    overview: '总览',
    clear: '清除', status: '状态', all: '全部', none: '无', copy: '复制', feature: '功能', desc: '说明',
    arch: '整体架构', ends: '各端', access: '访问方式', guideTitle: '怎么用这个页面', startTitle: '从这里开始', inFlows: '所属流程',
    accessCols: ['端', '线上地址', '接口地址', '本地启动', '前置条件'],
    steps: '页面操作路径', code: '代码入口', api: '后端接口', related: '相关', moreFiles: '更多文件（{n}）',
    controllers: '控制器', noControllers: '未列出', keyApi: '关键接口', users: '使用它的功能',
    noUsers: '没有前端功能使用',
    domains: '业务域', timers: '定时任务', sockets: 'WebSocket 端点',
    timerCols: ['名称', '执行时间', '作用', '代码'], socketCols: ['端点', '名称', '说明'],
    unit: '{n} 项', unitTotal: '（共 {n} 项）', unitCount: '{n} 个', featureStats: '{n} 项功能，{g} 组', stepCount: '{n} 步', flowStats: '{n} 条流程，{s} 步',
    backendStats: '{n} 个业务域，{t} 个定时任务，{s} 个 WebSocket 端点', countFeature: '{n} 项功能',
    results: '{n} 条结果', noResults: '无结果', otherTabs: '其它页签里也有匹配：', otherCount: '{name} {n} 条',
    searchTitle: '「{q}」的搜索结果', empty: '没有匹配「{q}」的内容。换个关键词，或点右上角的「清除」。', emptyPlain: '没有匹配的内容。',
    baseline: '代码基线（{date}）：', baselineJoiner: '　·　',
    baselineTail: '。点击文件路径可在代码托管平台上打开对应代码行。内容基于代码阅读，未在线上验证。',
    baselineTailNoLink: '。内容基于代码阅读，未在线上验证。',
    viewCommit: '在代码托管平台上查看这个提交', domainPrefix: '后端 · ', jumpDomain: '跳到后端的这个业务域',
    maintain: '维护本页',
    maintainText: '本页是构建产物，不要直接修改。内容来自内容源文件（config.js 与各页签的内容文件），由构建脚本生成：行号按代码条目里的 anchor 在基线 commit 上查找，链接指向基线 commit，所以基线更新后页面不会悄悄指到别的版本。',
    guide: [
      ['找功能', '在右上角输入功能名、按钮文字、文件名或接口路径，匹配的功能会自动展开，关键词高亮显示。'],
      ['看操作路径', '点开一个功能，「页面操作路径」是从菜单或按钮一步步点进去的顺序，后面一句说明进去之后能看到什么、能做什么。'],
      ['看代码', '「代码入口」的第一项是主入口，其余收在「更多文件」里。点路径会在代码托管平台上打开基线版本的对应代码行，点「复制」复制「路径:行号」。'],
      ['串起各端', '「相关」里列出同一个后端业务域在其它端的别的功能，点一下就能跳过去；后端页签里每个业务域也列出使用它的前端功能。'],
    ],
    guideStatus: '注意状态标签',
    // 阅读顺序，放在总览最前面。带 {flows} 的那一条只在配置了流程页签时出现，页签名由引擎填进去
    start: [
      ['看全貌', '先看整体架构图，知道有哪几个端、各用什么技术、怎么连到后端。'],
      ['走一条流程', '到{flows}挑一条和手头任务相关的，按步骤从头走到尾，每一步都能点进对应的功能。'],
      ['看功能', '功能卡片写的是页面操作路径（怎么一步步点进去）和进去之后能做什么。'],
      ['进代码', '卡片里的代码入口直接落到基线版本的对应行，旁边是它调的后端接口。'],
    ],
  };
  const fmt = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : m));
  // 统计行里的第一个数字放大，和后面的说明文字区分开
  function statLine(tpl, vars) {
    let first = true;
    const sized = Object.fromEntries(Object.entries(vars).map(([k, v]) => {
      const out = first ? '<span class="big">' + v + '</span>' : v;
      first = false;
      return [k, out];
    }));
    return fmt(tpl, sized);
  }

  // ---------- 文本 ----------
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ESC[m]);
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const terms = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
  const isObj = (x) => Boolean(x) && typeof x === 'object';
  let TS = []; // 本次渲染要高亮的查询词，由 renderMain 设置
  // 在原文上按查询词切开，逐段转义，再给命中的段落包上高亮。不能先转义再匹配：
  // 查询词会落进 &amp;、&lt; 这类实体内部把它们切开，页面就会显示出多余的 amp;
  const hl = (text) => {
    const raw = String(text == null ? '' : text);
    if (!TS.length) return esc(raw);
    // 带捕获组的 split 会把命中的段落放在奇数位上
    return raw.split(new RegExp('(' + TS.map((t) => escRe(t)).join('|') + ')', 'gi')).map((part, i) => (i % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part))).join('');
  };
  // 查表用的对象不带原型：否则 #f/constructor 这样的锚点会命中 Object.prototype.constructor，页面直接白屏
  const lookup = (entries) => { const o = Object.create(null); entries.forEach(([k, v]) => { o[k] = v; }); return o; };
  // 估算 11.5px 字号下的文字宽度：ASCII 按半角算，其余按全角算
  const textWidth = (s) => [...String(s)].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 6.6 : 11.5), 0);
  const basename = (p) => p.split('/').pop();
  const matchAll = (text, ts) => ts.every((x) => text.toLowerCase().includes(x));

  function createEngine(DATA) {
    const TABS = [{ id: OVERVIEW, name: L.overview, kind: OVERVIEW }, ...DATA.tabs];
    const TAB_BY_ID = lookup(TABS.map((t) => [t.id, t]));
    const LIST_TABS = DATA.tabs.filter((t) => t.kind !== 'notes');
    const FEATURES = LIST_TABS.filter((t) => t.kind === 'features').flatMap((t) => t.features);
    const FEATURE_BY_ID = lookup(FEATURES.map((f) => [f.id, f]));
    const FLOWS = LIST_TABS.filter((t) => t.kind === 'flows').flatMap((t) => t.flows || []);
    const FLOW_BY_ID = lookup(FLOWS.map((w) => [w.id, w]));
    // 每个功能出现在哪些流程里：功能卡片的「所属流程」从这里取
    const FLOWS_OF = lookup(FEATURES.map((f) => [f.id, FLOWS.filter((w) => (w.steps || []).some((s) => s.kind === 'f' && s.id === f.id))]));
    // 业务域 id 在全部页签内唯一；这里记下每个业务域属于哪个后端页签
    const DOMAIN_TAB = lookup(LIST_TABS.filter((t) => t.kind === 'backend').flatMap((t) => (t.domains || []).map((d) => [d.id, t.id])));
    const domainOf = (id) => TAB_BY_ID[DOMAIN_TAB[id]].domains.find((d) => d.id === id);
    const NOTES = DATA.tabs.find((t) => t.kind === 'notes');
    const tabColor = (id) => (TAB_BY_ID[id] && TAB_BY_ID[id].color) || FALLBACK_COLOR;
    const tabSoft = (id) => (TAB_BY_ID[id] && TAB_BY_ID[id].soft) || FALLBACK_SOFT;
    const REPO = lookup(Object.entries(DATA.repos || {}));
    const STATUSES = lookup(Object.entries(DATA.statuses || {}));
    const repoColor = (key) => (REPO[key] && REPO[key].color) || FALLBACK_COLOR;
    const repoSoft = (key) => (REPO[key] && REPO[key].soft) || FALLBACK_SOFT;
    let focusIds = lookup([]); // 本次渲染里「锚点段落名 → 元素 id」的对照，渲染时填，定位时查

    // ---------- 可搜索的文本 ----------
    const paths = (list) => (list || []).map((c) => c.path).join(' ');
    const featureText = (f) => [f.name, f.desc, f.group, (f.steps || []).join(' '), f.effect, f.notes, (f.api || []).join(' '),
      (f.domains || []).map((id) => domainOf(id).name).join(' '), paths(f.code)].join('\n');
    const domainText = (d) => [d.name, d.desc, (d.controllers || []).join(' '), (d.api || []).join(' '), d.notes, paths(d.code)].join('\n');
    const timerText = (t) => [t.name, t.desc, t.cron, paths(t.code)].join('\n');
    const socketText = (tab) => (s) => [s.path, s.name, s.desc, paths(tab.socketCode)].join('\n');
    // 流程的一步落在哪个端、指向哪个条目：端名标签、链接文字和状态标签都从引用目标上取，内容里不用重复写
    const stepTarget = (s) => {
      if (s.kind === 'f' && FEATURE_BY_ID[s.id]) { const f = FEATURE_BY_ID[s.id]; return { tab: f.tab, name: f.name, status: f.status, href: '#f/' + f.id }; }
      if (s.kind === 's' && DOMAIN_TAB[s.id]) { const d = domainOf(s.id); return { tab: DOMAIN_TAB[s.id], name: d.name, status: d.status, href: '#s/' + d.id }; }
      return null;
    };
    // 步骤连它指向的功能名一起收进来：搜功能名时，包含它的流程也能被找到
    const flowText = (w) => [w.name, w.desc, w.notes, (w.steps || []).map((s) => s.text + ' ' + (stepTarget(s) ? stepTarget(s).name : '')).join('\n')].join('\n');

    // ---------- 状态、可见性、路由 ----------
    const initialState = () => ({ tab: OVERVIEW, q: '', status: 'all', open: new Set(), focus: null });
    function route(state, hash) {
      let raw = String(hash || '').replace(/^#/, '');
      try { raw = decodeURIComponent(raw); } catch (e) { raw = ''; }
      const parts = raw.split('/').filter(Boolean);
      const next = { ...state, open: new Set(state.open) };
      const f = parts[0] === 'f' && FEATURE_BY_ID[parts[1]];
      // 深链接要让人直接看到目标，所以清掉搜索词和筛选
      if (f) return { ...next, tab: f.tab, q: '', status: 'all', focus: 'f-' + f.id, open: next.open.add(f.id) };
      const w = parts[0] === 'w' && FLOW_BY_ID[parts[1]];
      if (w) return { ...next, tab: w.tab, q: '', status: 'all', focus: 'w-' + w.id, open: next.open.add(w.id) };
      if (parts[0] === 's' && DOMAIN_TAB[parts[1]]) return { ...next, tab: DOMAIN_TAB[parts[1]], q: '', status: 'all', focus: 'd-' + parts[1] };
      if (TAB_BY_ID[parts[0]]) {
        // 状态筛选是用来「在当前这一页里挑出某类条目」的；带到下一页，会让人莫名其妙地看到空白
        return { ...next, tab: parts[0], status: 'all', focus: parts.length > 1 ? parts.join('/') : null };
      }
      return { ...next, tab: OVERVIEW, focus: null };
    }
    // 每个页签在当前搜索词与状态筛选下还剩哪些条目。定时任务和 WebSocket 没有状态可筛，只按搜索词过滤
    function visibility(state) {
      const ts = terms(state.q);
      const byStatus = (item) => state.status === 'all' || item.status === state.status;
      const out = {};
      for (const tab of LIST_TABS) {
        out[tab.id] = tab.kind === 'features'
          ? { features: tab.features.filter((f) => matchAll(featureText(f), ts) && byStatus(f)), domains: [], timers: [], sockets: [], flows: [] }
          : tab.kind === 'flows'
            ? { features: [], domains: [], timers: [], sockets: [], flows: (tab.flows || []).filter((w) => matchAll(flowText(w), ts)) }
            : {
              features: [],
              domains: (tab.domains || []).filter((d) => matchAll(domainText(d), ts) && byStatus(d)),
              timers: (tab.timers || []).filter((t) => matchAll(timerText(t), ts)),
              sockets: (tab.sockets || []).filter((s) => matchAll(socketText(tab)(s), ts)),
              flows: [],
            };
      }
      return out;
    }
    const size = (v) => v.features.length + v.domains.length + v.timers.length + v.sockets.length + v.flows.length;
    // 搜索框里的结果数必须和列表里实际剩下的条目一致，所以两者共用同一份可见性计算
    function counts(state) {
      const vis = visibility(state);
      const out = { [OVERVIEW]: 0 };
      for (const tab of LIST_TABS) { out[tab.id] = size(vis[tab.id]); out[OVERVIEW] += out[tab.id]; }
      return out;
    }

    // ---------- 片段 ----------
    const fileUrl = (c) => {
      const r = REPO[c.repo];
      return r && r.fileTpl ? r.fileTpl.replace('{sha}', r.sha).replace('{path}', c.path.split('/').map(encodeURIComponent).join('/')).replace('{line}', c.line) : '';
    };
    const pathLink = (c, text) => {
      const href = fileUrl(c);
      const title = ' title="' + esc(c.path + ':' + c.line) + '"';
      return href
        ? '<a class="' + (text ? 'path' : 'ctrl') + '" href="' + esc(href) + '" target="_blank" rel="noopener"' + title + '>' + (text || '') + '</a>'
        : '<span class="ctrl"' + title + '>' + (text || '') + '</span>';
    };
    const codeItem = (c) => {
      const chip = '<span class="repo-chip" style="--c:' + repoColor(c.repo) + ';--soft:' + repoSoft(c.repo) + '">' + hl(isObj(REPO[c.repo]) ? REPO[c.repo].label || REPO[c.repo].name : c.repo) + '</span>';
      return '<li class="code-item">' + chip + pathLink(c, hl(c.path) + ':' + c.line) +
        '<button class="copy" type="button" data-copy="' + esc(c.path) + ':' + c.line + '">' + L.copy + '</button></li>';
    };
    const codeList = (list) => {
      if (!list || !list.length) return '<span class="rel-label">' + L.none + '</span>';
      const [first, ...rest] = list;
      let html = '<ul class="code-list">' + codeItem(first) + '</ul>';
      if (rest.length) html += '<details class="more"><summary>' + fmt(L.moreFiles, { n: rest.length }) + '</summary><ul class="code-list">' + rest.map(codeItem).join('') + '</ul></details>';
      return html;
    };
    const apiChip = (a) => {
      const m = String(a).match(/^(\S+)\s+(.*)$/);
      return m ? '<span class="api"><b>' + esc(m[1]) + '</b>' + hl(m[2]) + '</span>' : '<span class="api">' + hl(a) + '</span>';
    };
    const tag = (s) => {
      const st = STATUSES[s];
      return isObj(st) ? '<span class="tag tag-' + st.tone + '">' + hl(st.label) + '</span>' : '';
    };
    const notes = (text) => (text ? '<section class="sec"><p class="notes">' + hl(text) + '</p></section>' : '');
    const domChip = (id) => '<a class="rel-chip dom" href="#s/' + id + '" title="' + L.jumpDomain + '">' + L.domainPrefix + hl(domainOf(id).name) + '</a>';
    const featChip = (f) => '<a class="rel-chip" href="#f/' + f.id + '">' + hl(TAB_BY_ID[f.tab].name + ' · ' + f.name) + '</a>';
    const flowChip = (w) => '<a class="rel-chip" href="#w/' + w.id + '">' + hl(w.name) + '</a>';
    const empty = (state) => '<div class="empty">' + (state.q.trim() ? fmt(L.empty, { q: esc(state.q.trim()) }) : L.emptyPlain) + '</div>';
    const groupOrder = (tab) => [...new Set(tab.features.map((f) => f.group))];
    function crossHint(state) {
      if (!state.q.trim()) return '';
      const c = counts(state);
      const parts = LIST_TABS.filter((t) => t.id !== state.tab && c[t.id] > 0)
        .map((t) => '<a href="#' + t.id + '">' + fmt(L.otherCount, { name: esc(t.name), n: c[t.id] }) + '</a>');
      return parts.length ? '<p class="intro other">' + L.otherTabs + parts.join('') + '</p>' : '';
    }

    // ---------- 功能页签 ----------
    function featureHtml(f, state) {
      const open = state.q.trim() ? true : state.open.has(f.id);
      const related = FEATURES.filter((g) => g.tab !== f.tab && (g.domains || []).some((d) => (f.domains || []).includes(d)));
      const flows = FLOWS_OF[f.id] || [];
      return '<article class="feat' + (open ? ' open' : '') + '" id="f-' + f.id + '" style="--end:' + tabColor(f.tab) + '">' +
        '<div class="feat-head" role="button" tabindex="0" aria-expanded="' + open + '">' +
        '<span class="feat-dot"></span><span class="feat-name">' + hl(f.name) + '</span>' + tag(f.status) +
        '<span class="feat-desc">' + hl(f.desc) + '</span><span class="chev" aria-hidden="true">▾</span></div>' +
        '<div class="feat-body">' +
        '<section class="sec"><h4>' + L.steps + '</h4><ol class="steps">' + (f.steps || []).map((s) => '<li><span class="step">' + hl(s) + '</span></li>').join('') + '</ol><p class="effect">' + hl(f.effect) + '</p></section>' +
        '<section class="sec"><h4>' + L.code + '</h4>' + codeList(f.code) + '</section>' +
        ((f.api || []).length ? '<section class="sec"><h4>' + L.api + '</h4><div>' + f.api.map(apiChip).join('') + '</div></section>' : '') +
        notes(f.notes) +
        '<section class="sec"><h4>' + L.related + '</h4><div class="rel">' + (f.domains || []).map(domChip).join('') + related.map(featChip).join('') +
        // 这项功能出现在哪些流程里：从功能卡片能看到它所在的完整业务流程
        (flows.length ? '<div class="rel-end"><span class="rel-label">' + L.inFlows + '</span>' + flows.map(flowChip).join('') + '</div>' : '') +
        '</div></section>' +
        '</div></article>';
    }
    function featuresHtml(tab, state, vis) {
      let html = '<p class="intro">' + esc(tab.intro) + '</p>' + crossHint(state);
      let shown = 0;
      groupOrder(tab).forEach((group, idx) => {
        const all = tab.features.filter((f) => f.group === group);
        const list = vis.features.filter((f) => f.group === group);
        if (!list.length) return;
        const id = 'g-' + tab.id + '-' + idx;
        focusIds[tab.id + '/' + group] = id;
        shown += list.length;
        html += '<section class="group" id="' + id + '"><h2>' + hl(group) +
          '<span class="n">' + fmt(L.unit, { n: list.length }) + (list.length !== all.length ? fmt(L.unitTotal, { n: all.length }) : '') + '</span><span class="line"></span></h2>' +
          list.map((f) => featureHtml(f, state)).join('') + '</section>';
      });
      return html + (shown ? '' : empty(state));
    }

    // ---------- 流程页签 ----------
    // 流程卡片沿用功能卡片的结构：默认收起、点标题展开、搜索时展开，页面脚本的展开逻辑不用另写一套
    const flowStep = (s) => {
      const target = stepTarget(s);
      // 目标在数据里找不到时只显示文字（正常情况下构建已经拦住这种引用）
      return '<li>' +
        (target ? '<span class="flow-end" style="--c:' + tabColor(target.tab) + ';--soft:' + tabSoft(target.tab) + '">' + esc(TAB_BY_ID[target.tab].name) + '</span>' : '') +
        '<span class="flow-text">' + hl(s.text) + '</span>' +
        (target ? '<a class="rel-chip" href="' + target.href + '">' + hl(target.name) + '</a>' + tag(target.status) : '') +
        '</li>';
    };
    function flowHtml(w, state) {
      const open = state.q.trim() ? true : state.open.has(w.id);
      const steps = w.steps || [];
      return '<article class="feat flow' + (open ? ' open' : '') + '" id="w-' + w.id + '" style="--end:' + tabColor(w.tab) + '">' +
        '<div class="feat-head" role="button" tabindex="0" aria-expanded="' + open + '">' +
        '<span class="feat-dot"></span><span class="feat-name">' + hl(w.name) + '</span><span class="flow-count">' + fmt(L.stepCount, { n: steps.length }) + '</span>' +
        '<span class="feat-desc">' + hl(w.desc) + '</span><span class="chev" aria-hidden="true">▾</span></div>' +
        '<div class="feat-body"><ol class="flow-steps">' + steps.map(flowStep).join('') + '</ol>' + notes(w.notes) + '</div></article>';
    }
    function flowsHtml(tab, state, vis) {
      return '<p class="intro">' + esc(tab.intro) + '</p>' + crossHint(state) +
        vis.flows.map((w) => flowHtml(w, state)).join('') + (vis.flows.length ? '' : empty(state));
    }

    // ---------- 后端页签 ----------
    function domainHtml(d, tab) {
      const users = FEATURES.filter((f) => (f.domains || []).includes(d.id));
      const ends = LIST_TABS.filter((t) => t.kind === 'features');
      const byBase = new Map((d.code || []).map((c) => [basename(c.path), c]));
      const ctrl = (name) => {
        const file = [...byBase.keys()].find((b) => b.startsWith(name + '.'));
        const c = file && byBase.get(file);
        return c ? pathLink(c, hl(name)) : '<span class="ctrl">' + hl(name) + '</span>';
      };
      return '<article class="dom' + (isObj(STATUSES[d.status]) && STATUSES[d.status].tone === 'neutral' ? ' is-muted' : '') + '" id="d-' + d.id + '" style="--end:' + tabColor(tab.id) + '">' +
        '<h3>' + hl(d.name) + tag(d.status) + '</h3><p class="dom-desc">' + hl(d.desc) + '</p>' +
        '<section class="sec"><h4>' + esc(tab.controllerLabel || L.controllers) + '</h4><div>' + ((d.controllers || []).length ? d.controllers.map(ctrl).join('') : '<span class="rel-label">' + L.noControllers + '</span>') + '</div></section>' +
        '<section class="sec"><h4>' + L.keyApi + '</h4><div>' + ((d.api || []).length ? d.api.map(apiChip).join('') : '<span class="rel-label">' + L.none + '</span>') + '</div></section>' +
        '<section class="sec"><h4>' + L.code + '</h4>' + codeList(d.code) + '</section>' + notes(d.notes) +
        '<section class="sec"><h4>' + L.users + '</h4><div class="rel">' +
        // 每个端的「端名 + 功能标签」包成一组，窄屏换行时端名不会和自己的标签分家
        (users.length
          ? ends.map((t) => '<div class="rel-end"><span class="rel-label">' + esc(t.name) + '</span>' + (users.some((f) => f.tab === t.id) ? users.filter((f) => f.tab === t.id).map(featChip).join('') : '<span class="rel-label">' + L.none + '</span>') + '</div>').join('')
          : '<span class="rel-label">' + L.noUsers + '</span>') +
        '</div></section></article>';
    }
    // 段落标题右侧的数量：只有带条目的段落才有，须知段落不传
    const sectionHead = (id, title, n) => '<section class="group" id="' + id + '"><h2>' + title + (n == null ? '' : '<span class="n">' + fmt(L.unitCount, { n }) + '</span>') + '<span class="line"></span></h2>';
    function backendHtml(tab, state, vis) {
      const sec = (key) => 'sec-' + tab.id + '-' + key;
      let html = '<p class="intro">' + esc(tab.intro) + '</p>' + crossHint(state);
      html += sectionHead(sec('domains'), L.domains, vis.domains.length) + (vis.domains.length ? vis.domains.map((d) => domainHtml(d, tab)).join('') : empty(state)) + '</section>';
      if ((tab.timers || []).length) {
        html += sectionHead(sec('timers'), L.timers, vis.timers.length) + (vis.timers.length
          ? '<div class="table-scroll"><table class="table"><thead><tr>' + L.timerCols.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' +
            vis.timers.map((t) => '<tr><td class="nowrap">' + hl(t.name) + '</td><td class="nowrap">' + esc(t.cron) + '</td><td class="wrap">' + hl(t.desc) + '</td><td class="wrap">' + codeList(t.code) + '</td></tr>').join('') +
            '</tbody></table></div>' + notes(tab.timerNotes)
          : empty(state)) + '</section>';
      }
      if ((tab.sockets || []).length) {
        html += sectionHead(sec('sockets'), L.sockets, vis.sockets.length) + (vis.sockets.length
          ? '<div class="table-scroll"><table class="table"><thead><tr>' + L.socketCols.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' +
            vis.sockets.map((s) => '<tr><td class="mono nowrap">' + hl(s.path) + '</td><td class="nowrap">' + hl(s.name) + '</td><td class="wrap">' + hl(s.desc) + '</td></tr>').join('') +
            '</tbody></table></div><section class="sec"><h4>' + L.code + '</h4>' + codeList(tab.socketCode) + '</section>' + notes(tab.socketNotes)
          : empty(state)) + '</section>';
      }
      return html;
    }

    // ---------- 总览 ----------
    function searchResults(state) {
      if (!state.q.trim()) return '';
      const vis = visibility(state);
      const row = (name, items) => (items.length ? '<p><b>' + esc(name) + '</b>（' + items.length + '）</p><div class="rel">' + items.join('') + '</div>' : '');
      let html = '<div class="xres"><h3>' + fmt(L.searchTitle, { q: esc(state.q.trim()) }) + '</h3>';
      for (const tab of LIST_TABS) {
        const v = vis[tab.id];
        html += row(tab.name, tab.kind === 'flows' ? v.flows.map(flowChip) : v.features.map(featChip));
        if (tab.kind === 'backend') {
          html += row(tab.name + ' · ' + L.domains, v.domains.map((d) => '<a class="rel-chip dom" href="#s/' + d.id + '">' + hl(d.name) + '</a>'));
          html += row(tab.name + ' · ' + L.timers, v.timers.map((t) => '<a class="rel-chip" href="#' + tab.id + '/timers">' + hl(t.name) + '</a>'));
          html += row(tab.name + ' · ' + L.sockets, v.sockets.map((s) => '<a class="rel-chip" href="#' + tab.id + '/sockets">' + hl(s.path) + '</a>'));
        }
      }
      return html + '</div>';
    }
    function renderArchitecture() {
      const a = DATA.architecture;
      if (!a) return '';
      const W = 1040;
      const PAD = 50;
      const GAP = 24;
      const ends = a.ends || [];
      const exts = a.externals || [];
      // 四层各有固定纵坐标：使用方、各端、后端、外部依赖；层内按数量均分宽度
      const ROW = { role: { y: 18, h: 52 }, end: { y: 150, h: 100 }, backend: { y: 340, h: 110 }, ext: { y: 530, h: 56 } };
      const H = ROW.ext.y + ROW.ext.h + 18;
      const spread = (n, maxW, row) => {
        const w = n ? Math.min(maxW, (W - PAD * 2 - GAP * (n - 1)) / n) : 0;
        const x0 = (W - (n * w + GAP * (n - 1))) / 2;
        return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + GAP), y: row.y, w, h: row.h }));
      };
      const endBoxes = spread(ends.length, 260, ROW.end);
      const extBoxes = spread(exts.length, 270, ROW.ext);
      const bb = { x: (W - Math.min(660, W - PAD * 2)) / 2, y: ROW.backend.y, w: Math.min(660, W - PAD * 2), h: ROW.backend.h };
      const box = (b, title, subs, color) => {
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;
        return '<rect class="box" x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" rx="10"' + (color ? ' style="stroke:' + color + '"' : '') + '/>' +
          '<text class="t" x="' + cx + '" y="' + (cy + (subs.length ? 2 - subs.length * 8 : 6)) + '" text-anchor="middle">' + esc(title) + '</text>' +
          subs.map((s, i) => '<text class="s" x="' + cx + '" y="' + (cy + 20 - (subs.length - 1 - i) * 16) + '" text-anchor="middle">' + esc(s) + '</text>').join('');
      };
      // 架构图里的节点只链接到页签；别的东西（外链、javascript:）一律不做成可点的链接
      const wrap = (inner, href) => (typeof href === 'string' && href.startsWith('#') ? '<a href="' + esc(href) + '">' + inner + '</a>' : '<g>' + inner + '</g>');
      const colorOf = (href, own) => own || tabColor(String(href || '').replace('#', ''));
      const countOf = (id) => { const t = TAB_BY_ID[id]; return t && t.kind === 'features' ? fmt(L.countFeature, { n: t.features.length }) : ''; };

      // 业务域名排成不超过两行的标签；放不下的省略，并标出省略的数量
      const chips = a.backend.chips || [];
      const limit = bb.w - 32;
      const rows = [[]];
      let used = 0;
      chips.forEach((name) => {
        const w = textWidth(name) + 16;
        if (used + w > limit && rows[rows.length - 1].length) { rows.push([]); used = 0; }
        rows[rows.length - 1].push({ name, w });
        used += w + 8;
      });
      if (rows.length > 2) {
        const hidden = chips.slice(rows[0].length + rows[1].length).length;
        const left = limit - rows[1].reduce((n, c) => n + c.w + 8, 0);
        rows.splice(2);
        rows[1].push({ name: '+' + hidden, w: Math.max(textWidth('+' + hidden) + 16, left) });
      }
      let chipSvg = '';
      rows.forEach((row, r) => {
        const total = row.reduce((n, c) => n + c.w, 0) + 8 * (row.length - 1);
        let x = bb.x + (bb.w - total) / 2;
        const y = bb.y + 50 + r * 26;
        row.forEach((c) => {
          chipSvg += '<rect class="chip-box" x="' + x.toFixed(1) + '" y="' + y + '" width="' + c.w.toFixed(1) + '" height="22" rx="4"/>' +
            '<text class="chip-t" x="' + (x + c.w / 2).toFixed(1) + '" y="' + (y + 15) + '" text-anchor="middle">' + esc(c.name) + '</text>';
          x += c.w + 8;
        });
      });
      const b = a.backend;
      const bcx = bb.x + bb.w / 2;
      const backendSvg = wrap('<rect class="box" x="' + bb.x + '" y="' + bb.y + '" width="' + bb.w + '" height="' + bb.h + '" rx="10" style="stroke:' + colorOf(b.href, b.color) + '"/>' +
        '<text class="t" x="' + bcx + '" y="' + (bb.y + 25) + '" text-anchor="middle">' + esc(b.title) + '</text>' +
        (b.lines || []).map((s, i) => '<text class="s" x="' + bcx + '" y="' + (bb.y + 42 + i * 16) + '" text-anchor="middle">' + esc(s) + '</text>').join('') + chipSvg, b.href);

      let tops = '';
      let bottoms = '';
      let lines = '';
      let labels = '';
      ends.forEach((end, i) => {
        const eb = endBoxes[i];
        const cx = eb.x + eb.w / 2;
        // 页签 id 可以带连字符
        const subs = (end.lines || []).map((s) => String(s).replace(/\{count:([\w-]+)\}/g, (m, id) => countOf(id)));
        tops += wrap(box(eb, end.title, subs, colorOf(end.href, end.color)), end.href);
        (end.roles || []).forEach((role, j, all) => {
          // 同一个端的多个使用方并排画在它正上方
          const rw = Math.min(220, (eb.w - 16 * (all.length - 1)) / all.length);
          const rb = { x: cx - (rw * all.length + 16 * (all.length - 1)) / 2 + j * (rw + 16), y: ROW.role.y, w: rw, h: ROW.role.h };
          const rx = rb.x + rw / 2;
          tops += box(rb, role.title, role.lines || []);
          lines += '<path class="edge" d="M' + rx + ',' + (rb.y + rb.h) + ' L' + rx + ',' + (eb.y - 3) + '" marker-end="url(#arrow)"/>';
          if (role.label) labels += '<text class="lbl" x="' + (rx + 10) + '" y="' + (rb.y + rb.h + 48) + '">' + esc(role.label) + '</text>';
        });
        // 端到后端：在端中心正下方的直下，否则折到后端框内
        const tx = Math.max(bb.x + 110, Math.min(bb.x + bb.w - 110, cx));
        lines += tx === cx
          ? '<path class="edge" d="M' + cx + ',' + (eb.y + eb.h) + ' L' + cx + ',' + (bb.y - 3) + '" marker-end="url(#arrow)"/>'
          : '<path class="edge" d="M' + cx + ',' + (eb.y + eb.h) + ' L' + cx + ',292 L' + tx + ',292 L' + tx + ',' + (bb.y - 3) + '" marker-end="url(#arrow)"/>';
        // 标签放在端中心竖线的右侧，这样相邻两个端的标签不会往中间挤在一起；快超出右边界时改放左侧
        if (end.edge) {
          const overflow = cx + 10 + textWidth(end.edge) > W - 20;
          labels += '<text class="lbl" x="' + (overflow ? cx - 10 : cx + 10) + '" y="' + (tx === cx ? 298 : 286) + '"' + (overflow ? ' text-anchor="end"' : '') + '>' + esc(end.edge) + '</text>';
        }
      });
      exts.forEach((ext, i) => {
        const xb = extBoxes[i];
        const xc = xb.x + xb.w / 2;
        const sx = Math.max(bb.x + 60, Math.min(bb.x + bb.w - 60, xc));
        bottoms += box(xb, ext.title, ext.lines || []);
        lines += '<path class="edge" d="M' + sx + ',' + (bb.y + bb.h) + ' L' + xc + ',' + (xb.y - 3) + '" marker-end="url(#arrow)"' + (ext.bidirectional ? ' marker-start="url(#arrow)"' : '') + '/>';
      });
      return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(L.arch) + '">' +
        '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#c4cad8"/></marker></defs>' +
        tops + bottoms + backendSvg + lines + labels + '</svg>';
    }
    function endCard(tab) {
      const stats = tab.kind === 'features'
        ? statLine(L.featureStats, { n: tab.features.length, g: groupOrder(tab).length })
        : tab.kind === 'flows'
          ? statLine(L.flowStats, { n: tab.flows.length, s: tab.flows.reduce((n, w) => n + (w.steps || []).length, 0) })
          : statLine(L.backendStats, { n: (tab.domains || []).length, t: (tab.timers || []).length, s: (tab.sockets || []).length });
      return '<a class="endcard" style="--c:' + tabColor(tab.id) + '" href="#' + tab.id + '"><h3>' + esc(tab.name) + '</h3><p>' + stats + '</p><p>' + esc(tab.desc) + '</p></a>';
    }
    function guideItems() {
      const items = L.guide.map(([t, d]) => '<li><b>' + t + '</b>：' + d + '</li>');
      const labels = [...new Set(LIST_TABS.flatMap((t) => (t.kind === 'features' ? t.features : t.domains || []).map((x) => x.status)))]
        .filter((s) => isObj(STATUSES[s])).map((s) => '「' + esc(STATUSES[s].label) + '」');
      if (labels.length) items.push('<li><b>' + L.guideStatus + '</b>：' + labels.join('') + '标出了那些代码还在、但页面上未必能看到的功能' + (NOTES ? '，原因写在「' + esc(NOTES.name) + '」里' : '') + '。</li>');
      return items.join('');
    }
    // 阅读顺序放在总览最前面：读者打开先看到「先读什么」。没有配置流程页签时，「走一条流程」这一步无从谈起，整条去掉
    function startHtml() {
      const flowsTab = LIST_TABS.find((t) => t.kind === 'flows');
      const items = L.start.filter(([, text]) => flowsTab || !text.includes('{flows}'));
      return '<section class="card start" id="o-start"><h2>' + L.startTitle + '</h2><ol class="guide">' +
        items.map(([t, d]) => '<li><b>' + t + '</b>：' + d.replace('{flows}', () => (flowsTab ? '<a href="#' + flowsTab.id + '">「' + esc(flowsTab.name) + '」</a>' : '')) + '</li>').join('') + '</ol></section>';
    }
    function overviewHtml(state) {
      let html = searchResults(state) + startHtml() +
        (DATA.architecture ? '<section class="arch" id="o-arch">' + renderArchitecture() + '</section>' : '') +
        '<section class="group" id="o-ends"><h2>' + L.ends + '<span class="line"></span></h2><div class="cards">' + LIST_TABS.map(endCard).join('') + '</div></section>';
      if ((DATA.access || []).length) {
        html += '<section class="group" id="o-access"><h2>' + L.access + '<span class="line"></span></h2><div class="table-scroll"><table class="table"><thead><tr>' +
          L.accessCols.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' +
          DATA.access.map((a) => '<tr><td class="nowrap"><span class="repo-chip" style="--c:' + (a.color || FALLBACK_COLOR) + ';--soft:' + (a.soft || FALLBACK_SOFT) + '">' + esc(a.end) + '</span></td>' +
            '<td class="mono wrap">' + esc(a.online) + '</td><td class="wrap">' + esc(a.api) + '</td>' +
            '<td class="wrap"><span class="cmd">' + esc(a.local) + '</span>' + (a.localNote ? '<br><span class="rel-label">' + esc(a.localNote) + '</span>' : '') + '</td>' +
            '<td class="nowrap">' + esc(a.pre) + '</td></tr>').join('') +
          '</tbody></table></div></section>';
      }
      return html + '<section class="card" id="o-guide"><h2>' + L.guideTitle + '</h2><ol class="guide">' + guideItems() + '</ol></section>';
    }

    // ---------- 须知页签 ----------
    // 处理口径里出现的文档名做成链接，例如口径里写着「完整说明见 ADR 001」。在原文上切段、各段自己转义：
    // 不能在渲染好的 HTML 上做替换，文档名和高亮标签、实体重合时会把标签切坏
    const linkDoc = (text, doc) => {
      const raw = String(text == null ? '' : text);
      if (!doc || !doc.title || !raw.includes(doc.title)) return hl(raw);
      const link = '<a href="' + esc(doc.href) + '">' + hl(doc.title) + '</a>';
      const [before, ...rest] = raw.split(doc.title);
      return hl(before) + rest.map((piece) => link + hl(piece)).join('');
    };
    const SECTION_RENDER = {
      noentry: (s) => '<div class="table-scroll"><table class="table"><thead><tr><th>' + L.feature + '</th><th>' + L.desc + '</th><th>' + L.code + '</th></tr></thead><tbody>' +
        s.items.map((n) => '<tr><td class="nowrap"><b>' + hl(n.name) + '</b><br>' + tag(n.status) + '</td><td class="wrap desc">' + hl(n.desc) + '</td><td class="wrap">' + codeList(n.code) + '</td></tr>').join('') + '</tbody></table></div>',
      deprecated: (s) => '<div class="card">' + s.items.map((it) => '<p>' + hl(it.summary) + '</p><p>' + linkDoc(it.policy, it.doc) + '</p>' +
        ((it.refs || []).length ? '<div class="rel">' + it.refs.map((r) => '<a class="rel-chip' + (r.href.startsWith('#s/') ? ' dom' : '') + '" href="' + esc(r.href) + '">' + hl(r.label) + '</a>').join('') + '</div>' : '') + '</div>').join('') + '</div>',
      conventions: (s) => '<div class="card"><ul class="conv">' + s.items.map((c) => '<li><b>' + esc(c.title) + '</b><span>' + esc(c.text) + '</span></li>').join('') + '</ul></div>',
      dead: (s) => '<div class="table-scroll"><table class="table"><thead><tr><th>文件</th><th>' + L.desc + '</th></tr></thead><tbody>' +
        s.items.map((d) => '<tr><td class="wrap">' + codeList([d.code]) + '</td><td class="wrap">' + hl(d.note) + '</td></tr>').join('') + '</tbody></table></div>' +
        ((s.notes || []).length ? '<ul class="guide sec">' + s.notes.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul>' : ''),
      docs: (s) => '<div class="card"><ul class="doc-list">' + s.items.map((d) => '<li><a href="' + esc(d.href) + '">' + esc(d.title) + '</a><br><span>' + esc(d.desc || '') + '</span></li>').join('') + '</ul></div>',
      security: (s) => '<div class="card warn"><p class="effect" style="margin-top:0">' + esc(s.text) + '</p></div>',
    };
    function notesHtml(state) {
      let html = searchResults(state);
      for (const s of NOTES.sections) html += sectionHead('n-' + s.id, esc(s.title)) + SECTION_RENDER[s.type](s) + '</section>';
      // 维护说明可以按项目写（内容源在哪、用什么命令重新生成），没写时用通用说明
      return html + sectionHead('n-maintain', L.maintain) + '<div class="card"><p style="margin:0">' + esc(DATA.maintain || L.maintainText) + '</p></div></section>';
    }

    // ---------- 页面骨架 ----------
    function renderMain(state) {
      TS = terms(state.q);
      focusIds = lookup([]);
      if (state.tab === OVERVIEW) return overviewHtml(state);
      const tab = TAB_BY_ID[state.tab];
      if (tab.kind === 'features') return featuresHtml(tab, state, visibility(state)[tab.id]);
      if (tab.kind === 'flows') return flowsHtml(tab, state, visibility(state)[tab.id]);
      if (tab.kind === 'backend') return backendHtml(tab, state, visibility(state)[tab.id]);
      return notesHtml(state);
    }
    function renderSide(state) {
      const tab = TAB_BY_ID[state.tab];
      const link = (key, id, name, n) => {
        focusIds[state.tab + '/' + key] = id;
        return '<a class="toc-link" href="#' + state.tab + '/' + encodeURIComponent(key) + '" data-target="' + id + '">' + esc(name) + (n == null ? '' : '<span class="n">' + n + '</span>') + '</a>';
      };
      let links = '';
      if (state.tab === OVERVIEW) {
        links += link('start', 'o-start', L.startTitle);
        if (DATA.architecture) links += link('arch', 'o-arch', L.arch);
        links += link('ends', 'o-ends', L.ends);
        if ((DATA.access || []).length) links += link('access', 'o-access', L.access);
        links += link('guide', 'o-guide', L.guideTitle);
      } else if (tab.kind === 'features') {
        const vis = visibility(state)[tab.id];
        groupOrder(tab).forEach((group, idx) => {
          const n = vis.features.filter((f) => f.group === group).length;
          if (n) links += link(group, 'g-' + tab.id + '-' + idx, group, n);
        });
      } else if (tab.kind === 'flows') {
        // 流程不多，目录直接列每一条，链接就是深链接
        visibility(state)[tab.id].flows.forEach((w) => {
          links += '<a class="toc-link" href="#w/' + w.id + '" data-target="w-' + w.id + '">' + esc(w.name) + '<span class="n">' + fmt(L.stepCount, { n: (w.steps || []).length }) + '</span></a>';
        });
      } else if (tab.kind === 'backend') {
        const vis = visibility(state)[tab.id];
        if (vis.domains.length) links += link('domains', 'sec-' + tab.id + '-domains', L.domains, vis.domains.length);
        if (vis.timers.length) links += link('timers', 'sec-' + tab.id + '-timers', L.timers, vis.timers.length);
        if (vis.sockets.length) links += link('sockets', 'sec-' + tab.id + '-sockets', L.sockets, vis.sockets.length);
      } else {
        for (const s of NOTES.sections) links += link(s.id, 'n-' + s.id, s.title);
        links += link('maintain', 'n-maintain', L.maintain);
      }
      let html = '<p class="toc-title">' + esc(tab.name) + '</p><nav class="toc">' + (links || '<span class="rel-label">' + L.noResults + '</span>') + '</nav>';
      if (tab.kind === 'features' || tab.kind === 'backend') {
        const chips = [...new Set((tab.kind === 'features' ? tab.features : tab.domains || []).map((x) => x.status).filter((s) => isObj(STATUSES[s])))];
        const chip = (value, label) => '<button class="chip' + (state.status === value ? ' on' : '') + '" type="button" data-status="' + esc(value) + '">' + esc(label) + '</button>';
        if (chips.length) html += '<p class="toc-title">' + L.status + '</p><div class="chips">' + chip('all', L.all) + chips.map((s) => chip(s, STATUSES[s].label)).join('') + '</div>';
      }
      return html;
    }
    const renderTabs = (state) => TABS.map((t) => '<a class="tab' + (t.id === state.tab ? ' active' : '') + '" href="#' + t.id + '">' + esc(t.name) + '</a>').join('');
    function renderBaseline() {
      // 没有配置托管平台的仓库，commit 只显示不链接
      const entries = Object.values(REPO).map((r) => esc(r.name) + (r.commitTpl
        ? ' <a href="' + esc(r.commitTpl.replace('{sha}', r.sha)) + '" target="_blank" rel="noopener" title="' + L.viewCommit + '"><code>' + esc(r.short) + '</code></a> '
        : ' <code>' + esc(r.short) + '</code> ') + esc(r.branch));
      const linked = Object.values(REPO).some((r) => r.fileTpl);
      return fmt(L.baseline, { date: esc(DATA.generatedAt) }) + entries.join(L.baselineJoiner) + (linked ? L.baselineTail : L.baselineTailNoLink);
    }
    // 锚点里的段落名 → 元素 id；没有对应元素时返回 null，由调用方决定滚到哪里
    function sectionTarget(state) {
      if (!state.focus) return null;
      return focusIds[state.focus] || (/^[fdw]-/.test(state.focus) ? state.focus : null);
    }
    const searchCountText = (n) => (n ? fmt(L.results, { n }) : L.noResults);

    return { initialState, route, visibility, counts, renderMain, renderSide, renderTabs, renderBaseline, renderArchitecture, sectionTarget, searchCountText, tabs: TABS };
  }

  // Node 里按模块导出；浏览器里直接把工厂函数挂到全局，app.js 调用 FeatureMapEngine(DATA)
  if (typeof module === 'object' && module.exports) module.exports = { createEngine };
  else root.FeatureMapEngine = createEngine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
