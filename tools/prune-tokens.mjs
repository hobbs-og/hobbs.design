// Writes components/tokens.css: only the custom properties the new build's
// component CSS actually reads, plus whatever those resolve through.
// Everything else in the vendored token files stays out of the new build.
//
// Reads:  components/**/*.css (not tokens.css), vendor/software/components/switch.css and hyperlink.css
// From:   vendor/software-next/tokens.css, dist/tokens.components.css
//
// software-next is the shared tokens built from the hobbs-og/software sync
// that isn't released yet. The live pages stay on vendor/software until it is.
// Keeps every brand, theme and grid-mode block a needed property appears in,
// so the output follows the same cascade as the sources.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.css') && f !== 'tokens.css' ? [p] : [];
});

const usedFiles = [...walk(join(root, 'components')), join(root, 'vendor/software/components/switch.css'), join(root, 'vendor/software/components/hyperlink.css')];
const sources = ['vendor/software-next/tokens.css', 'dist/tokens.components.css'];

const parse = (css) => {
  const s = strip(css);
  let i = 0;
  const block = () => {
    const node = { prelude: '', decls: [], kids: [] };
    let buf = '';
    const add = () => {
      const at = buf.indexOf(':');
      if (at > 0 && buf.trim().startsWith('--')) node.decls.push([buf.slice(0, at).trim(), buf.slice(at + 1).trim()]);
      buf = '';
    };
    while (i < s.length) {
      const c = s[i++];
      if (c === '{') { const prelude = buf.trim(); buf = ''; const kid = block(); kid.prelude = prelude; node.kids.push(kid); }
      else if (c === '}') { add(); return node; }
      else if (c === ';') add();
      else buf += c;
    }
    add();
    return node;
  };
  return block();
};

const trees = sources.map((f) => parse(readFileSync(join(root, f), 'utf8')));

// One variable per type role, so a component writes `font: var(--meta-sm)`.
// Tracking and case can't go inside `font`, so they keep their own. A role
// only gets -case if some brand or mode changes its case; otherwise text is
// normal case without saying so.
const typeParts = new Set(trees.flatMap(function names(n) { return [...n.decls.map(([p]) => p), ...n.kids.flatMap(names)]; }));
const roles = [...typeParts].map((p) => p.match(/^--typography-(.+)-font-size$/)?.[1])
  .filter((r) => r && ['font-family', 'font-weight', 'line-height'].every((part) => typeParts.has(`--typography-${r}-${part}`)));
const values = new Map();
for (const [p, v] of trees.flatMap(function all(n) { return [...n.decls, ...n.kids.flatMap(all)]; })) values.set(p, [...(values.get(p) ?? []), v]);
const changesCase = (value) => {
  const ref = value.match(/^var\((--[\w-]+)\)$/)?.[1];
  return ref ? (values.get(ref) ?? []).some(changesCase) : value !== 'none';
};
const part = (role, name) => `var(--typography-${role}-${name})`;
const shorthands = roles.sort().map((r) => [
  `--${r}: ${part(r, 'font-weight')} ${part(r, 'font-size')} / ${part(r, 'line-height')} ${part(r, 'font-family')};`,
  typeParts.has(`--typography-${r}-letter-spacing`) && `--${r}-tracking: ${part(r, 'letter-spacing')};`,
  (values.get(`--typography-${r}-text-transform`) ?? []).some(changesCase) && `--${r}-case: ${part(r, 'text-transform')};`,
].filter(Boolean).join(' '));
// On [data-brand], where the parts themselves are declared.
trees.push(parse(`[data-brand] { ${shorthands.join(' ')} }`));
const everyDecl = (node) => [...node.decls, ...node.kids.flatMap(everyDecl)];
const decls = trees.flatMap(everyDecl);

const refs = (text) => [...text.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]);
const needed = new Set(usedFiles.flatMap((f) => refs(strip(readFileSync(f, 'utf8')))));
for (let grew = true; grew;) {
  grew = false;
  for (const [prop, value] of decls) {
    if (!needed.has(prop)) continue;
    for (const r of refs(value)) if (!needed.has(r)) { needed.add(r); grew = true; }
  }
}

// The portfolio's own tokens (the second source) win over software's: a property
// it declares, such as the grid, is dropped from the vendored file.
const portfolioOwns = new Set(everyDecl(trees[1]).map(([p]) => p));

const emit = (node, depth = 0, skip = new Set()) => {
  const pad = '  '.repeat(depth);
  const own = node.decls.filter(([p]) => needed.has(p) && !skip.has(p)).map(([p, v]) => `${pad}  ${p}: ${v};`);
  const kids = node.kids.map((k) => emit(k, depth + 1, skip)).filter(Boolean);
  if (!own.length && !kids.length) return '';
  const body = [...own, ...kids].join('\n');
  return node.prelude ? `${pad}${node.prelude} {\n${body}\n${pad}}` : body;
};

const out = trees.map((t, i) => t.kids.map((k) => emit(k, 0, i === 0 ? portfolioOwns : new Set())).filter(Boolean).join('\n\n')).join('\n\n');
writeFileSync(join(root, 'components/tokens.css'), `/* Generated by tools/prune-tokens.mjs. Do not edit.\n   Only the tokens the components in this folder read. */\n\n${out}\n`);

const defined = new Set(decls.map(([p]) => p));
const missing = [...needed].filter((p) => !defined.has(p));
console.log(`components/tokens.css: ${[...needed].filter((p) => defined.has(p)).length} tokens`);
if (missing.length) console.log(`No token defines: ${missing.join(', ')}`);
