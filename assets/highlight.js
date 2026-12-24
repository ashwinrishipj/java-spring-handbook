/* Tiny, dependency-free syntax highlighter. Exposes HL.highlight(code, lang) -> HTML string. */
(function (root) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const JAVA_KW = ('abstract assert boolean break byte case catch char class const continue default do double else enum extends final ' +
    'finally float for goto if implements import instanceof int interface long native new package private protected public return short ' +
    'static strictfp super switch synchronized this throw throws transient try void volatile while var record sealed permits yield when').split(' ');
  const SQL_KW = ('select from where and or not in is null like ilike between join left right inner outer full cross on group by order having limit offset ' +
    'insert into values update set delete create table alter add drop column index unique primary key foreign references constraint default ' +
    'check as distinct union all case when then else end exists asc desc begin commit rollback transaction for with returning cascade ' +
    'serial bigserial varchar text integer int bigint boolean timestamp timestamptz date numeric decimal uuid jsonb if view sequence ' +
    'concurrently using lock nowait skip locked true false over partition filter recursive lateral conflict do nothing intersect except ' +
    'explain analyze savepoint release isolation level committed repeatable serializable truncate rename schema generated always identity ' +
    'smallint real interval nulls grant revoke materialized coalesce').split(' ');
  const DOCKER_KW = 'FROM RUN CMD LABEL EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL AS';

  // each language: { flags, rules: [[class, regexSource], ...] }  — regex sources must not contain capture groups.
  const LANGS = {
    java: { flags: 'gm', rules: [
      ['c', '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'],
      ['s', '"""[\\s\\S]*?"""|"(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)+\''],
      ['a', '@[A-Za-z_]\\w*(?:\\.\\w+)*'],
      ['n', '\\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d+)?)[LlFfDd]?\\b'],
      ['k', '\\b(?:' + JAVA_KW.join('|') + ')\\b'],
      ['l', '\\b(?:true|false|null)\\b'],
      ['t', '\\b[A-Z][A-Za-z0-9_]*\\b'],
      ['f', '\\b[a-z_]\\w*(?=\\s*\\()'],
    ] },
    xml: { flags: 'g', rules: [
      ['c', '<!--[\\s\\S]*?-->'],
      ['t', '<\\?[\\s\\S]*?\\?>|<\\/?[A-Za-z_][\\w:.-]*|\\/?>'],
      ['a', '[\\w:.-]+(?=\\s*=)'],
      ['s', '"[^"]*"|\'[^\']*\''],
    ] },
    yaml: { flags: 'gm', rules: [
      ['c', '#[^\\n]*'],
      ['s', '"(?:[^"\\\\\\n]|\\\\.)*"|\'[^\'\\n]*\''],
      ['p', '\\$\\{[^}\\n]*\\}'],
      ['t', '^---|^\\.\\.\\.'],
      ['k', '^[ \\t]*(?:-[ \\t]+)*[\\w.\\-\\/]+(?=[ \\t]*:(?:[ \\t]|$))'],
      ['l', '\\b(?:true|false|null|yes|no|on|off)\\b'],
      ['n', '\\b\\d+(?:\\.\\d+)?\\b'],
    ] },
    properties: { flags: 'gm', rules: [
      ['c', '^[ \\t]*[#!][^\\n]*'],
      ['k', '^[ \\t]*[\\w.\\-\\[\\]]+(?=[ \\t]*[=:])'],
      ['p', '\\$\\{[^}\\n]*\\}'],
      ['l', '\\b(?:true|false)\\b'],
      ['n', '\\b\\d+(?:\\.\\d+)?\\b'],
    ] },
    sql: { flags: 'gim', rules: [
      ['c', '--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'],
      ['s', '\'(?:[^\']|\'\')*\''],
      ['n', '\\b\\d+(?:\\.\\d+)?\\b'],
      ['k', '\\b(?:' + SQL_KW.join('|') + ')\\b'],
      ['f', '\\b\\w+(?=\\()'],
    ] },
    json: { flags: 'g', rules: [
      ['k', '"(?:[^"\\\\\\n]|\\\\.)*"(?=\\s*:)'],
      ['s', '"(?:[^"\\\\\\n]|\\\\.)*"'],
      ['l', '\\b(?:true|false|null)\\b'],
      ['n', '-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b'],
    ] },
    bash: { flags: 'gm', rules: [
      ['c', '(?:^|(?<=\\s))#[^\\n]*'],
      ['s', '"(?:[^"\\\\]|\\\\.)*"|\'[^\']*\''],
      ['p', '\\$\\{[^}\\n]*\\}|\\$[A-Za-z_]\\w*|\\$\\('],
      ['a', '(?<=\\s)--?[A-Za-z][\\w-]*'],
      ['f', '^[ \\t]*(?:\\$ )?[A-Za-z_.\\/][\\w.\\/-]*'],
    ] },
    dockerfile: { flags: 'gim', rules: [
      ['c', '^[ \\t]*#[^\\n]*'],
      ['k', '^[ \\t]*(?:' + DOCKER_KW.split(' ').join('|') + ')\\b'],
      ['s', '"(?:[^"\\\\\\n]|\\\\.)*"'],
      ['p', '\\$\\{?\\w+\\}?'],
      ['a', '(?<=\\s)--[A-Za-z][\\w-]*'],
    ] },
    http: { flags: 'gm', rules: [
      ['k', '^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\\b'],
      ['t', 'HTTP\\/\\d(?:\\.\\d)?'],
      ['a', '^[A-Za-z][\\w-]*(?=:)'],
      ['s', '"(?:[^"\\\\\\n]|\\\\.)*"'],
      ['n', '\\b\\d+\\b'],
    ] },
  };
  LANGS.yml = LANGS.yaml; LANGS.sh = LANGS.bash; LANGS.shell = LANGS.bash; LANGS.console = LANGS.bash;
  LANGS.html = LANGS.xml; LANGS.gradle = LANGS.java; LANGS.groovy = LANGS.java; LANGS.kotlin = LANGS.java;
  LANGS.js = LANGS.javascript = { flags: 'gm', rules: [
    ['c', '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'],
    ['s', '`(?:[^`\\\\]|\\\\.)*`|"(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)*\''],
    ['n', '\\b\\d+(?:\\.\\d+)?\\b'],
    ['k', '\\b(?:const|let|var|function|return|if|else|for|while|new|class|extends|import|from|export|default|async|await|try|catch|throw|this|typeof)\\b'],
    ['l', '\\b(?:true|false|null|undefined)\\b'],
    ['f', '\\b[a-zA-Z_]\\w*(?=\\s*\\()'],
  ] };

  const compiled = new Map();
  function compile(def) {
    if (!compiled.has(def)) compiled.set(def, new RegExp(def.rules.map(r => '(' + r[1] + ')').join('|'), def.flags));
    return compiled.get(def);
  }

  function wrapComment(text) {
    let cls = 'tk-c';
    if (text.includes('❌')) cls += ' tk-bad';
    else if (text.includes('✅')) cls += ' tk-good';
    return `<span class="${cls}">${esc(text)}</span>`;
  }

  function highlight(code, lang) {
    lang = (lang || '').toLowerCase();
    if (lang === 'diff') {
      return code.split('\n').map(l => {
        const c = l.startsWith('+') ? 'tk-good' : l.startsWith('-') ? 'tk-bad' : l.startsWith('@@') ? 'tk-t' : '';
        return c ? `<span class="${c}">${esc(l)}</span>` : esc(l);
      }).join('\n');
    }
    const def = LANGS[lang];
    if (!def) return esc(code);
    const re = compile(def);
    re.lastIndex = 0;
    let out = '', last = 0, m;
    while ((m = re.exec(code))) {
      if (m[0] === '') { re.lastIndex++; continue; }
      out += esc(code.slice(last, m.index));
      let idx = 1;
      while (idx < m.length && m[idx] === undefined) idx++;
      const cls = def.rules[idx - 1][0];
      out += cls === 'c' ? wrapComment(m[0]) : `<span class="tk-${cls}">${esc(m[0])}</span>`;
      last = m.index + m[0].length;
    }
    return out + esc(code.slice(last));
  }

  root.HL = { highlight, esc };
  if (typeof module !== 'undefined') module.exports = root.HL;
})(typeof window !== 'undefined' ? window : globalThis);
