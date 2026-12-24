/* Java & Spring Boot Handbook — app shell: routing, sidebar, progress, search. */
(function () {
  const DATA = window.HANDBOOK || { sections: [] };
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = HL.esc;
  const CHECK = '<svg class="done" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>';
  const CHEV = '<svg class="chev" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>';

  // ---------- data ----------
  const sections = DATA.sections.map(s => ({ ...s, groups: s.groups.filter(g => g.topics.length) }));
  const secById = Object.fromEntries(sections.map(s => [s.id, s]));
  const flat = {};      // secId -> [topic...] in reading order
  const byKey = {};     // "sec/slug" -> topic
  sections.forEach(s => {
    flat[s.id] = [];
    s.groups.forEach((g, gi) => g.topics.forEach(t => {
      t.sec = s.id; t.group = g; t.gi = gi; t.key = s.id + '/' + t.id;
      t.edge = (((t.md.split(/^## Edge cases & gotchas\s*$/m)[1] || '').split(/^## /m)[0]).match(/^### /gm) || []).length;
      t.mins = Math.max(3, Math.round(t.words / 190));
      flat[s.id].push(t); byKey[t.key] = t;
    }));
  });
  const totals = {
    topics: Object.values(byKey).length,
    words: Object.values(byKey).reduce((a, t) => a + t.words, 0),
    edge: Object.values(byKey).reduce((a, t) => a + t.edge, 0),
  };

  // ---------- progress ----------
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  let done = new Set(store.get('hb-done', []));
  const saveDone = () => store.set('hb-done', [...done]);
  const secProgress = id => { const l = flat[id] || []; const n = l.filter(t => done.has(t.key)).length; return { n, of: l.length, pct: l.length ? Math.round(100 * n / l.length) : 0 }; };

  // ---------- helpers ----------
  const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1800); };
  const nfmt = n => n.toLocaleString('en-US');
  const cache = new Map();
  const renderTopic = t => { if (!cache.has(t.key)) cache.set(t.key, MD.render(t.md)); return cache.get(t.key); };
  let spy = null;

  // ---------- sidebar ----------
  function renderSidebar(secId, activeKey) {
    const sb = $('#sidebar');
    const s = secById[secId];
    if (!s) { sb.innerHTML = '<div class="sb-head"><div class="sb-title">Contents</div></div>' + sections.map(x => `<div class="group open"><button type="button"><b>${esc(x.title)}</b></button><ul style="display:block">${x.groups.map(g => `<li><a href="#/${x.id}">${esc(g.title)}</a></li>`).join('')}</ul></div>`).join(''); return; }
    const p = secProgress(secId);
    const active = byKey[activeKey];
    sb.innerHTML = `<div class="sb-head"><div class="sb-title">${esc(s.title)}</div><div class="progress"><i style="width:${p.pct}%"></i></div><div class="sb-meta">${p.n} of ${p.of} topics completed</div></div>` +
      s.groups.map((g, gi) => {
        const open = active ? active.group === g : gi === 0;
        const gd = g.topics.filter(t => done.has(t.key)).length;
        return `<div class="group${open ? ' open' : ''}"><button type="button" aria-expanded="${open}">${CHEV}<span>${esc(g.title)}</span><span class="count">${gd}/${g.topics.length}</span></button><ul>` +
          g.topics.map(t => `<li><a href="#/${t.key}" class="${t.key === activeKey ? 'active' : ''}"><span class="n">${t.num}</span><span>${esc(t.title)}</span>${done.has(t.key) ? CHECK : ''}</a></li>`).join('') + '</ul></div>';
      }).join('');
    const a = $('a.active', sb);
    if (a) requestAnimationFrame(() => { const r = a.getBoundingClientRect(), h = sb.getBoundingClientRect(); if (r.top < h.top + 60 || r.bottom > h.bottom - 40) sb.scrollTop += r.top - h.top - h.height / 3; });
  }

  // ---------- views ----------
  function setChrome(secId) {
    document.body.dataset.section = secId || 'home';
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === secId));
    document.body.classList.remove('nav-open');
    const layout = $('.layout');
    layout.style.gridTemplateColumns = secId ? '' : 'minmax(0,1fr)';
    $('#sidebar').style.display = secId ? '' : 'none';
  }

  function viewHome() {
    setChrome(null);
    document.title = DATA.title || 'Java & Spring Boot Handbook';
    const last = store.get('hb-last', null);
    const lt = last && byKey[last];
    const main = $('#main'); main.className = 'main no-toc wide';
    main.innerHTML = `<div class="article home">
      <section class="hero">
        <h1>Learn Java, Spring Boot &amp; SQL <em>the simple way.</em></h1>
        <p>Every topic starts with <b>why you need it</b>, explains it in plain words, then walks through the edge cases and gotchas that trip people up in real projects and interviews.</p>
        <div class="cta"><a class="btn primary" href="#/java">Start with Core Java</a><a class="btn" href="#/spring">Jump to Spring Boot</a><a class="btn" href="#/sql">Learn SQL</a><button class="btn" id="homeSearch" type="button">Search everything</button></div>
      </section>
      ${lt ? `<div class="resume"><div class="t"><small>Continue where you left off</small><b>${esc(lt.title)}</b></div><a class="btn primary" href="#/${lt.key}">Resume</a></div>` : ''}
      <div class="stats">
        <div class="stat"><b>${totals.topics}</b><span>in-depth topics</span></div>
        <div class="stat"><b>${nfmt(totals.edge)}</b><span>edge cases explained</span></div>
        <div class="stat"><b>${Math.round(totals.words / 1000)}k</b><span>words, plain language</span></div>
        <div class="stat"><b>${sections.map(s => secProgress(s.id).pct).reduce((a, b, _, arr) => a + b / arr.length, 0).toFixed(0)}%</b><span>of your progress</span></div>
      </div>
      <h2>How every topic is laid out</h2>
      <p class="sub">The same six steps each time, so you always know where to look.</p>
      <div class="flow">
        <div><b>Why do we need this?</b>The problem first, so the feature makes sense.</div>
        <div><b>The idea in plain words</b>A mental model or analogy. No jargon dump.</div>
        <div><b>How it works</b>Detailed explanation with runnable code.</div>
        <div><b>Edge cases &amp; gotchas</b>Surprising outputs, traps and the fixes.</div>
        <div><b>Recap</b>The few things worth remembering.</div>
        <div><b>Check yourself</b>Questions with hidden answers.</div>
      </div>
      <h2>Pick a path</h2>
      <p class="sub">Core Java first if you are new. Spring Boot builds directly on it. SQL stands on its own — start it any time.</p>
      <div class="cards">${sections.map(s => {
        const p = secProgress(s.id);
        return `<div class="card" data-s="${s.id}"><h3><span>${esc(s.title)}</span></h3><p>${esc(s.tagline || '')}</p>
          <ol>${s.groups.map(g => `<li><a href="#/${g.topics[0].key}"><span>${esc(g.title)}</span><small>${g.topics.length} topics</small></a></li>`).join('')}</ol>
          <a class="btn primary" href="#/${s.id}">${p.n ? 'Continue' : 'Start'} · ${p.n}/${p.of} done</a></div>`;
      }).join('')}</div>
    </div>`;
    $('#homeSearch').onclick = openSearch;
    window.scrollTo(0, 0);
  }

  function viewSection(secId) {
    const s = secById[secId]; if (!s) return viewHome();
    setChrome(secId); renderSidebar(secId, null);
    document.title = s.title + ' · ' + DATA.title;
    const main = $('#main'); main.className = 'main no-toc wide';
    const p = secProgress(secId);
    main.innerHTML = `<div class="article"><div class="crumbs"><a href="#/">Home</a><span>/</span><span>${esc(s.title)}</span></div>
      <h1>${esc(s.title)}</h1><p class="lede">${esc(s.tagline || '')}</p>
      <div class="meta"><span class="chip">${p.of} topics</span><span class="chip">${p.n} completed</span><span class="chip">${nfmt(flat[secId].reduce((a, t) => a + t.edge, 0))} edge cases</span></div>
      <div class="sec-index">${s.groups.map(g => `<section><h3>${esc(g.title)}</h3><div class="topic-list">${g.topics.map(t =>
        `<a class="topic-card" href="#/${t.key}"><span class="num">${t.num}</span><b>${esc(t.title)}</b><p>${esc(t.summary)}</p>${done.has(t.key) ? CHECK.replace('class="done"', 'class="tick"') : ''}</a>`).join('')}</div></section>`).join('')}</div></div>`;
    window.scrollTo(0, 0);
  }

  function viewTopic(key) {
    const t = byKey[key]; if (!t) return viewHome();
    setChrome(t.sec); renderSidebar(t.sec, key);
    store.set('hb-last', key);
    document.title = t.title + ' · ' + secById[t.sec].title;
    const r = renderTopic(t);
    const list = flat[t.sec], i = list.indexOf(t);
    let prev = list[i - 1], next = list[i + 1];
    let nextLabel = 'Next';
    if (!next) { const other = sections.find(s => s.id !== t.sec && flat[s.id].length && sections.indexOf(s) > sections.indexOf(secById[t.sec])); if (other) { next = flat[other.id][0]; nextLabel = 'Next section'; } }
    const main = $('#main'); main.className = 'main';
    const toc = r.toc.map(x => `<a href="#${x.id}" data-id="${x.id}" class="l${x.level}">${esc(x.text)}</a>`).join('');
    main.innerHTML = `<article class="article">
      <div class="crumbs"><a href="#/">Home</a><span>/</span><a href="#/${t.sec}">${esc(secById[t.sec].title)}</a><span>/</span><span>${esc(t.group.title.replace(/^\d+\s*·\s*/, ''))}</span></div>
      <h1>${esc(t.title)}</h1>
      <p class="lede">${esc(t.summary)}</p>
      <div class="meta"><span class="chip lvl-${t.level}">${esc(t.level)}</span><span class="chip">${t.mins} min read</span><span class="chip">${t.edge} edge cases</span>
        <span class="spacer"></span><button class="btn" id="doneTop" type="button"></button></div>
      <div id="body">${r.html}</div>
      <div class="done-bar"><button class="btn" id="doneBtn" type="button"></button></div>
      <nav class="pager">${prev ? `<a href="#/${prev.key}"><small>Previous</small><b>${esc(prev.title)}</b></a>` : '<span></span>'}${next ? `<a class="next" href="#/${next.key}"><small>${nextLabel}</small><b>${esc(next.title)}</b></a>` : ''}</nav>
    </article><nav class="toc" aria-label="On this page"><h4>On this page</h4>${toc}</nav>`;
    const paint = () => {
      const d = done.has(key);
      [$('#doneTop'), $('#doneBtn')].forEach(b => { b.className = 'btn' + (d ? ' done' : ''); b.innerHTML = (d ? '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg> Completed' : 'Mark as completed'); });
    };
    const toggle = () => { done.has(key) ? done.delete(key) : done.add(key); saveDone(); paint(); renderSidebar(t.sec, key); if (done.has(key)) toast('Nice — topic completed'); };
    paint(); $('#doneTop').onclick = toggle; $('#doneBtn').onclick = toggle;
    window.scrollTo(0, 0);
    setupSpy();
  }

  function setupSpy() {
    if (spy) spy.disconnect();
    const links = new Map($$('.toc a').map(a => [a.dataset.id, a]));
    if (!links.size) return;
    spy = new IntersectionObserver(es => {
      es.forEach(e => { if (e.isIntersecting) { links.forEach(l => l.classList.remove('active')); const l = links.get(e.target.id); if (l) l.classList.add('active'); } });
    }, { rootMargin: '-70px 0px -70% 0px' });
    [...links.keys()].forEach(id => { const el = document.getElementById(id); if (el) spy.observe(el); });
  }

  // ---------- router ----------
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    if (!h) return viewHome();
    // in-page anchors like #why-do-we-need-this are handled by the browser; only act on routes
    const parts = h.split('/');
    if (parts.length === 1 && secById[parts[0]]) return viewSection(parts[0]);
    if (parts.length === 2 && byKey[h]) return viewTopic(h);
    if (document.getElementById(h)) return; // anchor within the current topic
    viewHome();
  }
  addEventListener('hashchange', route);

  // ---------- search ----------
  const index = Object.values(byKey).map(t => {
    const plain = t.md.replace(/```[\s\S]*?```/g, m => m.replace(/^```.*$/gm, ' ')).replace(/^:::.*$/gm, ' ').replace(/[`*#>|_]/g, ' ').replace(/\s+/g, ' ');
    const heads = (t.md.match(/^###? .+$/gm) || []).map(h => h.replace(/^#+\s*/, '').replace(/[`*]/g, ''));
    return { t, title: t.title.toLowerCase(), summary: t.summary.toLowerCase(), heads, headsL: heads.map(h => h.toLowerCase()), plain, plainL: plain.toLowerCase() };
  });
  let sel = 0, shown = [];
  function search(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const res = [];
    for (const d of index) {
      let score = 0, ok = true;
      for (const w of terms) {
        let s = 0;
        if (d.title.includes(w)) s += 30 + (d.title.startsWith(w) ? 10 : 0);
        if (d.headsL.some(h => h.includes(w))) s += 12;
        if (d.summary.includes(w)) s += 6;
        let c = 0, p = -1; while ((p = d.plainL.indexOf(w, p + 1)) !== -1 && c < 8) c++;
        s += c;
        if (!s) { ok = false; break; }
        score += s;
      }
      if (ok) res.push({ d, score });
    }
    return res.sort((a, b) => b.score - a.score).slice(0, 14);
  }
  function snippet(d, terms) {
    const hh = d.heads.find(h => terms.some(w => h.toLowerCase().includes(w)));
    let text = '';
    const pos = terms.map(w => d.plainL.indexOf(w)).filter(p => p >= 0).sort((a, b) => a - b)[0];
    if (pos !== undefined) text = d.plain.slice(Math.max(0, pos - 60), pos + 120);
    else text = d.t.summary;
    let html = esc(text);
    terms.forEach(w => { html = html.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); });
    return (hh ? `<b>${esc(hh)}</b> — ` : '') + (pos > 60 ? '…' : '') + html + '…';
  }
  function paintResults() {
    const q = $('#q').value.trim(), box = $('#results');
    if (!q) { shown = []; box.innerHTML = `<div class="empty">Type to search ${totals.topics} topics — try “hashmap”, “transactional”, “pass by value”…</div>`; return; }
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    shown = search(q); sel = 0;
    box.innerHTML = shown.length ? shown.map((r, i) => `<a class="result${i === 0 ? ' sel' : ''}" href="#/${r.d.t.key}" data-i="${i}"><div class="r-top"><span>${esc(r.d.t.title)}</span><span class="r-sec">${esc(secById[r.d.t.sec].title)}</span></div><div class="r-snip">${snippet(r.d, terms)}</div></a>`).join('') : `<div class="empty">No topics match “${esc(q)}”.</div>`;
  }
  function openSearch() { $('#overlay').classList.add('open'); const q = $('#q'); q.value = ''; paintResults(); q.focus(); }
  function closeSearch() { $('#overlay').classList.remove('open'); }
  function moveSel(d) { const els = $$('.result'); if (!els.length) return; els[sel]?.classList.remove('sel'); sel = (sel + d + els.length) % els.length; els[sel].classList.add('sel'); els[sel].scrollIntoView({ block: 'nearest' }); }

  // ---------- events ----------
  $('#searchBtn').onclick = openSearch;
  $('#q').addEventListener('input', paintResults);
  $('#overlay').addEventListener('mousedown', e => { if (e.target.id === 'overlay') closeSearch(); });
  $('#results').addEventListener('click', e => { if (e.target.closest('.result')) closeSearch(); });
  addEventListener('keydown', e => {
    const open = $('#overlay').classList.contains('open');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open ? closeSearch() : openSearch(); return; }
    if (!open && e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); openSearch(); return; }
    if (!open) return;
    if (e.key === 'Escape') closeSearch();
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-1); }
    else if (e.key === 'Enter' && shown[sel]) { location.hash = '#/' + shown[sel].d.t.key; closeSearch(); }
  });
  $('#themeBtn').onclick = () => {
    const n = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = n; localStorage.setItem('hb-theme', n);
  };
  $('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
  $('#backdrop').onclick = () => document.body.classList.remove('nav-open');
  $('#sidebar').addEventListener('click', e => {
    const b = e.target.closest('.group > button');
    if (b) { const g = b.parentElement; g.classList.toggle('open'); b.setAttribute('aria-expanded', g.classList.contains('open')); }
    else if (e.target.closest('a')) document.body.classList.remove('nav-open');
  });
  document.addEventListener('click', e => {
    const btn = e.target.closest('button.copy');
    if (btn) {
      const code = btn.closest('figure').querySelector('pre').innerText;
      (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).catch(() => {
        const ta = document.createElement('textarea'); ta.value = code; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      }).finally(() => { btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = 'Copy'), 1400); });
      return;
    }
    const a = e.target.closest('.toc a');
    if (a) { e.preventDefault(); document.getElementById(a.dataset.id)?.scrollIntoView({ behavior: 'smooth' }); }
  });

  route();
})();
