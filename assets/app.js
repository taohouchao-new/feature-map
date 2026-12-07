/*
 * 页面粘合层：持有 state，把引擎算出的 HTML 写进 DOM，并处理事件、锚点和滚动。
 * 页面上有什么、怎么算可见，都在 engine.js 里。
 */
(function () {
  'use strict';

  const E = FeatureMapEngine(DATA);
  let state = E.initialState();
  const $ = (sel) => document.querySelector(sel);

  // ---------- 渲染 ----------
  function render(scroll) {
    // 深链接会清掉搜索词，输入框要跟着变
    if ($('#search').value !== state.q) $('#search').value = state.q;
    $('#tabs').innerHTML = E.renderTabs(state);
    $('#main').innerHTML = E.renderMain(state);
    $('#side').innerHTML = E.renderSide(state);
    updateSearchCount();
    syncTopbar();
    if (scroll) scrollToFocus();
    spy();
  }
  let spyLock = null; // 最近一次定位到的元素及其滚动位置，见 scrollToFocus
  function scrollToFocus() {
    const el = E.sectionTarget(state) && document.getElementById(E.sectionTarget(state));
    if (!el) { spyLock = null; window.scrollTo(0, 0); return; }
    el.scrollIntoView({ block: 'start' });
    if (el.classList.contains('feat') || el.classList.contains('dom')) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    // 定位到的元素在页面末尾时滚不到顶，目录高亮以这次定位为准，直到用户自己滚动
    spyLock = { id: el.id, y: window.scrollY };
  }
  function updateSearchCount() {
    const q = state.q.trim();
    $('#search-clear').hidden = !q;
    const el = $('#search-count');
    if (!q) { el.textContent = ''; return; }
    const counts = E.counts(state);
    const n = counts[state.tab] == null ? counts.overview : counts[state.tab];
    el.textContent = E.searchCountText(n);
  }
  function syncTopbar() {
    document.documentElement.style.setProperty('--topbar-h', $('#topbar').offsetHeight + 'px');
  }
  function spy() {
    const links = document.querySelectorAll('#side .toc-link');
    if (!links.length) return;
    let current = null;
    if (spyLock) {
      if (Math.abs(window.scrollY - spyLock.y) < 30) current = [...links].find((a) => a.dataset.target === spyLock.id) || null;
      else spyLock = null;
    }
    if (!current) {
      const limit = $('#topbar').offsetHeight + 40;
      links.forEach((a) => { const el = document.getElementById(a.dataset.target); if (el && el.getBoundingClientRect().top <= limit) current = a; });
    }
    // 页面顶部还没滚到任何分组时，默认高亮第一项
    current = current || links[0];
    links.forEach((a) => a.classList.toggle('active', a === current));
  }

  // ---------- 复制与提示 ----------
  let toastTimer = null;
  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }
  function copyText(text) {
    const ok = () => toast('已复制：' + text);
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      let done = false;
      try { done = document.execCommand('copy'); } catch (e) { done = false; }
      document.body.removeChild(ta);
      if (done) ok(); else toast('复制失败，请手动选择文本');
    };
    // 浏览器提供 Clipboard API 就用它（Chrome 把 file:// 也算作安全上下文）；没有这个 API，
    // 或者写入被拒绝（权限、窗口没有焦点）时退回 execCommand
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, fallback);
    else fallback();
  }

  // ---------- 事件 ----------
  const update = (patch) => { state = { ...state, ...patch }; render(false); };
  $('#search').addEventListener('input', (e) => update({ q: e.target.value }));
  $('#search-clear').addEventListener('click', () => { update({ q: '' }); $('#search').focus(); });
  function toggle(art) {
    const open = art.classList.toggle('open');
    art.querySelector('.feat-head').setAttribute('aria-expanded', String(open));
    const next = new Set(state.open);
    if (open) next.add(art.id.slice(2)); else next.delete(art.id.slice(2));
    state = { ...state, open: next };
  }
  $('#main').addEventListener('click', (e) => {
    const copy = e.target.closest('.copy');
    if (copy) { copyText(copy.dataset.copy); return; }
    const head = e.target.closest('.feat-head');
    if (head) toggle(head.parentElement);
  });
  $('#main').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const head = e.target.closest('.feat-head');
    if (head) { e.preventDefault(); toggle(head.parentElement); }
  });
  $('#side').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) update({ status: chip.dataset.status });
  });
  function applyHash() {
    state = E.route(state, location.hash);
    render(true);
  }
  // 点了当前已经在的锚点不会触发 hashchange，这里补一次定位
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (a && a.getAttribute('href') === location.hash) applyHash();
  });
  let spyTick = false;
  window.addEventListener('scroll', () => {
    if (spyTick) return;
    spyTick = true;
    requestAnimationFrame(() => { spyTick = false; spy(); });
  }, { passive: true });
  window.addEventListener('resize', syncTopbar);
  window.addEventListener('hashchange', applyHash);

  $('#baseline').innerHTML = E.renderBaseline();
  applyHash();
})();
