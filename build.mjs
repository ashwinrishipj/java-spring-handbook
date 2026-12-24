#!/usr/bin/env node
// Bundles content/**/*.md into assets/content.js so the site works from file:// with no server.
//   node build.mjs            -> validate + write assets/content.js
//   node build.mjs --check    -> validate only (prints problems per file)
//   node build.mjs --check java/07-strings   -> validate only the named topic(s)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const CONTENT = path.join(ROOT, 'content');
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const only = args.filter(a => !a.startsWith('--'));

const REQUIRED = [
  'Why do we need this?',
  'The idea in plain words',
  'How it works',
  'Edge cases & gotchas',
  'Recap',
  'Check yourself',
];
const LEVELS = ['beginner', 'intermediate', 'advanced'];
const LANGS = new Set(['java', 'xml', 'yaml', 'yml', 'properties', 'sql', 'json', 'bash', 'sh', 'shell', 'dockerfile',
  'http', 'text', 'output', 'kotlin', 'groovy', 'gradle', 'html', 'css', 'js', 'javascript', 'diff', 'toml', 'plaintext', 'console', '']);
const CALLOUTS = new Set(['why', 'tip', 'note', 'warn', 'edge', 'interview', 'qa']);

function parseFrontMatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: null, body: src };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const mm = line.match(/^([A-Za-z_]+)\s*:\s*(.*?)\s*(?:#.*)?$/);
    if (mm) meta[mm[1]] = mm[2].replace(/^["']|["']$/g, '');
  }
  return { meta, body: src.slice(m[0].length) };
}

function validate(file, src) {
  const problems = [];
  const warn = [];
  const { meta, body } = parseFrontMatter(src);
  if (!meta) problems.push('missing front-matter (--- block) at top of file');
  else {
    if (!meta.title) problems.push('front-matter: missing title');
    if (!meta.summary) problems.push('front-matter: missing summary');
    else if (meta.summary.length > 170) warn.push(`summary is long (${meta.summary.length} chars)`);
    if (!LEVELS.includes(meta.level)) problems.push(`front-matter: level must be one of ${LEVELS.join('|')}`);
  }
  const lines = body.split(/\r?\n/);
  let inFence = false, fenceLine = 0, openCallout = null;
  const h2 = [];
  let codeBlocks = 0;
  lines.forEach((line, i) => {
    const n = i + 1;
    const f = line.match(/^\s*```(.*)$/);
    if (f) {
      if (!inFence) {
        inFence = true; fenceLine = n; codeBlocks++;
        const lang = (f[1].trim().split(/\s+/)[0] || '').toLowerCase();
        if (!LANGS.has(lang)) warn.push(`line ${n}: unknown code language "${lang}"`);
      } else if (f[1].trim() === '') inFence = false;
      else problems.push(`line ${n}: code fence closing line must be bare \`\`\``);
      return;
    }
    if (inFence) { if (/\t/.test(line)) warn.push(`line ${n}: tab inside code (use spaces)`); return; }
    const c = line.match(/^:::\s*([a-z]*)\s*(.*)$/);
    if (c) {
      if (c[1] === '') {
        if (!openCallout) problems.push(`line ${n}: ":::" closes nothing`);
        openCallout = null;
      } else {
        if (openCallout) problems.push(`line ${n}: callout opened before previous one (line ${openCallout.line}) was closed`);
        if (!CALLOUTS.has(c[1])) problems.push(`line ${n}: unknown callout type "${c[1]}"`);
        if (c[1] === 'qa' && !c[2]) problems.push(`line ${n}: :::qa needs a question on the same line`);
        openCallout = { type: c[1], line: n };
      }
      return;
    }
    if (/^# /.test(line)) problems.push(`line ${n}: top-level "# " heading not allowed (title comes from front-matter)`);
    if (/^---+\s*$/.test(line)) warn.push(`line ${n}: horizontal rule in body`);
    const h = line.match(/^##\s+(.*?)\s*$/);
    if (h && !/^###/.test(line)) h2.push(h[1]);
  });
  if (inFence) problems.push(`code fence opened at line ${fenceLine} is never closed`);
  if (openCallout) problems.push(`callout "${openCallout.type}" opened at line ${openCallout.line} is never closed`);
  // required sections, exact titles, exact order
  const missing = REQUIRED.filter(r => !h2.includes(r));
  if (missing.length) problems.push(`missing required section(s): ${missing.map(m => '"## ' + m + '"').join(', ')}`);
  else {
    const order = h2.filter(h => REQUIRED.includes(h));
    if (order.join('|') !== REQUIRED.join('|')) problems.push(`required sections out of order: found ${order.join(' > ')}`);
    if (h2[0] !== REQUIRED[0]) problems.push('first "##" section must be "Why do we need this?"');
  }
  const words = body.replace(/```[\s\S]*?```/g, ' ').split(/\s+/).filter(Boolean).length;
  const edge = body.split(/^## Edge cases & gotchas\s*$/m)[1]?.split(/^## /m)[0] || '';
  const edgeCount = (edge.match(/^### /gm) || []).length;
  if (words < 900) warn.push(`only ~${words} words of prose (target 1,400+)`);
  if (edgeCount < 5) warn.push(`only ${edgeCount} edge cases (###) in "Edge cases & gotchas" (target 5+)`);
  if (codeBlocks < 4) warn.push(`only ${codeBlocks} code blocks`);
  if (!/:::why/.test(body)) warn.push('no :::why callout');
  const qa = (body.match(/^:::qa\b/gm) || []).length;
  if (qa < 3) warn.push(`only ${qa} :::qa questions (target 3-5)`);
  return { problems, warn, meta, body, words, edgeCount };
}

const manifest = JSON.parse(fs.readFileSync(path.join(CONTENT, 'manifest.json'), 'utf8'));
let errors = 0, warnings = 0, found = 0, missingCount = 0, totalWords = 0;
const out = { title: manifest.title, built: new Date().toISOString(), sections: [] };

for (const sec of manifest.sections) {
  const osec = { id: sec.id, title: sec.title, tagline: sec.tagline, groups: [] };
  for (const g of sec.groups) {
    const og = { title: g.title, topics: [] };
    for (const slug of g.topics) {
      const key = `${sec.id}/${slug}`;
      if (only.length && !only.some(o => key.includes(o))) {
        // still bundle it silently if it exists
      }
      const file = path.join(CONTENT, sec.id, slug + '.md');
      if (!fs.existsSync(file)) { missingCount++; if (!checkOnly || only.some(o => key.includes(o))) console.log(`MISSING  ${key}`); continue; }
      found++;
      const src = fs.readFileSync(file, 'utf8');
      const r = validate(file, src);
      const report = !only.length || only.some(o => key.includes(o));
      if (report && (r.problems.length || r.warn.length)) {
        console.log(`\n${key}  (${r.words} words, ${r.edgeCount} edge cases)`);
        r.problems.forEach(p => console.log('  ERROR  ' + p));
        r.warn.forEach(p => console.log('  warn   ' + p));
      } else if (report && only.length) console.log(`OK       ${key}  (${r.words} words, ${r.edgeCount} edge cases)`);
      if (report) { errors += r.problems.length; warnings += r.warn.length; }
      totalWords += r.words;
      og.topics.push({
        id: slug, num: slug.split('-')[0], title: r.meta?.title || slug, summary: r.meta?.summary || '',
        level: r.meta?.level || 'beginner', words: r.words, md: r.body.trim(),
      });
    }
    osec.groups.push(og);
  }
  out.sections.push(osec);
}

console.log(`\n${found} topics found, ${missingCount} not written yet, ${errors} errors, ${warnings} warnings, ~${totalWords.toLocaleString()} words`);
if (!checkOnly) {
  const target = path.join(ROOT, 'assets', 'content.js');
  fs.writeFileSync(target, 'window.HANDBOOK = ' + JSON.stringify(out) + ';\n');
  console.log(`wrote ${path.relative(ROOT, target)} (${(fs.statSync(target).size / 1024).toFixed(0)} KB)`);
}
process.exit(errors ? 1 : 0);
