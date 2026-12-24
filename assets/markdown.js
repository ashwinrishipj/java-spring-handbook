/* Small purpose-built Markdown renderer for the handbook's content format.
   MD.render(markdown) -> { html, toc: [{id, text, level}], sections: [{id, title}] } */
(function (root) {
  const { esc, highlight } = root.HL || require('./highlight.js');

  const ICONS = {
    why: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    tip: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6M10 22h4"/>',
    note: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    warn: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    edge: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    interview: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  };
  const TITLES = { why: 'Why this exists', tip: 'Tip', note: 'Note', warn: 'Watch out', edge: 'Edge case', interview: 'Interview angle' };
  const LANG_LABEL = { java: 'Java', xml: 'XML', yaml: 'YAML', yml: 'YAML', properties: 'Properties', sql: 'SQL', json: 'JSON', bash: 'Shell', sh: 'Shell',
    shell: 'Shell', console: 'Shell', dockerfile: 'Dockerfile', http: 'HTTP', text: 'Text', plaintext: 'Text', output: 'Output', kotlin: 'Kotlin', groovy: 'Groovy',
    gradle: 'Gradle', html: 'HTML', css: 'CSS', js: 'JavaScript', javascript: 'JavaScript', diff: 'Diff', toml: 'TOML' };

  const slugify = t => t.toLowerCase().replace(/[`*_]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';

  function inline(src) {
    const codes = [];
    let s = src.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (m, t, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/&lt;(\/?)(br|kbd|sub|sup)&gt;/g, '<$1$2>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
      url = url.replace(/&amp;/g, '&');
      if (!/^(https?:|#|\/|\.|mailto:)/.test(url)) return text;
      const ext = /^https?:/.test(url);
      return `<a href="${esc(url)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${text}</a>`;
    });
    s = s.replace(/\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\w])_(?=\S)([^_\n]+?)(?<=\S)_(?![\w])/g, '$1<em>$2</em>');
    s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => '<code>' + esc(codes[+i]) + '</code>');
    return s;
  }

  function codeBlock(lang, attrs, code) {
    lang = (lang || '').toLowerCase();
    const tm = attrs.match(/title\s*=\s*"([^"]*)"/);
    const title = tm ? tm[1] : '';
    const label = LANG_LABEL[lang] || (lang ? lang : 'Text');
    const isOut = lang === 'output';
    const body = isOut ? esc(code) : highlight(code, lang);
    return `<figure class="code${isOut ? ' is-output' : ''}${lang === 'text' ? ' is-text' : ''}"><div class="code-head"><span class="code-lang">${esc(label)}</span>` +
      (title ? `<span class="code-title">${esc(title)}</span>` : '') +
      `<button class="copy" type="button" aria-label="Copy code">Copy</button></div><pre><code>${body}</code></pre></figure>`;
  }

  const FENCE = /^(\s*)```\s*([\w+-]*)\s*(.*)$/;
  const LI = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const isTableSep = l => l.includes('|') && l.includes('-') && /^[\s|:-]+$/.test(l);

  function splitRow(line) {
    line = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    const cells = []; let cur = '', inCode = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '\\' && line[i + 1] === '|') { cur += '|'; i++; continue; }
      if (ch === '`') inCode = !inCode;
      if (ch === '|' && !inCode) { cells.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  function startsBlock(lines, i) {
    const l = lines[i];
    if (/^\s*$/.test(l)) return true;
    if (FENCE.test(l) || /^:::/.test(l) || /^#{2,4}\s/.test(l) || /^>\s?/.test(l) || /^\s*---+\s*$/.test(l)) return true;
    if (LI.test(l)) return true;
    if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) return true;
    return false;
  }

  function renderList(items) {
    // items: [{indent, ordered, start, text, extra:[html]}] -> nested html
    let pos = 0;
    function build(minIndent) {
      const first = items[pos];
      const tag = first.ordered ? 'ol' : 'ul';
      let html = `<${tag}${first.ordered && first.start > 1 ? ` start="${first.start}"` : ''}>`;
      const base = first.indent;
      while (pos < items.length && items[pos].indent >= base) {
        if (items[pos].indent > base) break;
        const it = items[pos++];
        html += '<li>' + inline(it.text) + it.extra.join('');
        if (pos < items.length && items[pos].indent > base) html += build(items[pos].indent);
        html += '</li>';
      }
      return html + `</${tag}>`;
    }
    let out = '';
    while (pos < items.length) out += build(items[pos].indent);
    return out;
  }

  function parseBlocks(lines, ctx, top) {
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) { i++; continue; }
      let m = line.match(FENCE);
      if (m) {
        const indent = m[1].length, lang = m[2], attrs = m[3];
        const buf = []; i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { buf.push(lines[i].slice(Math.min(indent, lines[i].search(/\S|$/)))); i++; }
        i++;
        out.push(codeBlock(lang, attrs, buf.join('\n')));
        continue;
      }
      m = line.match(/^:::\s*([a-z]+)\s*(.*)$/);
      if (m) {
        const type = m[1], title = m[2].trim();
        const buf = []; let inF = false; i++;
        while (i < lines.length) {
          if (/^\s*```/.test(lines[i])) inF = !inF;
          if (!inF && /^:::\s*$/.test(lines[i])) break;
          buf.push(lines[i]); i++;
        }
        i++;
        const inner = parseBlocks(buf, ctx, false).join('');
        if (type === 'qa') {
          out.push(`<details class="qa"><summary><span class="qa-q">Q</span><span>${inline(title)}</span></summary><div class="qa-a">${inner}</div></details>`);
        } else {
          const icon = ICONS[type] || ICONS.note;
          out.push(`<aside class="callout c-${type}"><div class="callout-title"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span>${title ? inline(title) : (TITLES[type] || type)}</span></div><div class="callout-body">${inner}</div></aside>`);
        }
        continue;
      }
      m = line.match(/^(#{2,4})\s+(.*?)\s*#*\s*$/);
      if (m) {
        const level = m[1].length, text = m[2];
        let id = slugify(text); let n = 2; const base = id;
        while (ctx.ids.has(id)) id = base + '-' + n++;
        ctx.ids.add(id);
        if (top) {
          if (level === 2) { ctx.toc.push({ id, text: text.replace(/[`*]/g, ''), level: 2 }); out.push({ h2: true, id, text }); }
          else { ctx.toc.push({ id, text: text.replace(/[`*]/g, ''), level }); out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`); }
        } else out.push(`<h${level}>${inline(text)}</h${level}>`);
        i++; continue;
      }
      if (/^\s*---+\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const head = splitRow(line), seps = splitRow(lines[i + 1]);
        const al = seps.map(s => /^:-+:$/.test(s) ? 'center' : /-:$/.test(s) ? 'right' : '');
        i += 2; const rows = [];
        while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) { rows.push(splitRow(lines[i])); i++; }
        const cell = (t, k, tag) => `<${tag}${al[k] ? ` style="text-align:${al[k]}"` : ''}>${inline(t)}</${tag}>`;
        out.push('<div class="table-wrap"><table><thead><tr>' + head.map((c, k) => cell(c, k, 'th')).join('') + '</tr></thead><tbody>' +
          rows.map(r => '<tr>' + head.map((_, k) => cell(r[k] || '', k, 'td')).join('') + '</tr>').join('') + '</tbody></table></div>');
        continue;
      }
      if (/^>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
        out.push('<blockquote>' + parseBlocks(buf, ctx, false).join('') + '</blockquote>');
        continue;
      }
      m = line.match(LI);
      if (m) {
        const items = [];
        while (i < lines.length) {
          const l = lines[i];
          const lm = l.match(LI);
          if (lm) {
            items.push({ indent: lm[1].length, ordered: /\d/.test(lm[2]), start: parseInt(lm[2], 10) || 1, text: lm[3], extra: [] });
            i++; continue;
          }
          if (/^\s*$/.test(l)) {
            let j = i; while (j < lines.length && /^\s*$/.test(lines[j])) j++;
            if (j < lines.length && (LI.test(lines[j]) || /^\s{2,}\S/.test(lines[j])) && !/^:::/.test(lines[j].trim())) { i = j; continue; }
            break;
          }
          const last = items[items.length - 1];
          const fm = l.match(FENCE);
          if (fm && fm[1].length >= 1) {
            const indent = fm[1].length, buf = []; i++;
            while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { buf.push(lines[i].slice(Math.min(indent, lines[i].search(/\S|$/)))); i++; }
            i++; last.extra.push(codeBlock(fm[2], fm[3], buf.join('\n')));
            continue;
          }
          if (/^\s{2,}\S/.test(l) || !startsBlock(lines, i)) { last.text += ' ' + l.trim(); i++; continue; }
          break;
        }
        out.push(renderList(items));
        continue;
      }
      // paragraph
      const buf = [line.trim()]; i++;
      while (i < lines.length && !startsBlock(lines, i)) { buf.push(lines[i].trim()); i++; }
      out.push('<p>' + inline(buf.join(' ')) + '</p>');
    }
    return out;
  }

  function render(md) {
    const ctx = { ids: new Set(), toc: [] };
    const items = parseBlocks(md.replace(/\r\n/g, '\n').split('\n'), ctx, true);
    let html = '', open = false, n = 0; const sections = [];
    for (const it of items) {
      if (typeof it === 'string') { html += it; continue; }
      if (open) html += '</section>';
      n++; open = true;
      const kind = ({ 'why-do-we-need-this': 'why', 'edge-cases-and-gotchas': 'edge', 'recap': 'recap', 'check-yourself': 'check' })[it.id] || 'main';
      html += `<section class="sec sec-${kind}" id="${it.id}"><h2><span class="sec-num">${n}</span>${inline(it.text)}</h2>`;
      sections.push({ id: it.id, title: it.text });
    }
    if (open) html += '</section>';
    return { html, toc: ctx.toc, sections };
  }

  root.MD = { render, inline, slugify };
  if (typeof module !== 'undefined') module.exports = root.MD;
})(typeof window !== 'undefined' ? window : globalThis);
