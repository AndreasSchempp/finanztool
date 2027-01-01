// Baut aus docs/ eine einzelne Vorschau-Datei. Sie zeigt nur die Demo und speichert nichts.
import { readFileSync as r, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const app = new URL('../docs/', import.meta.url), f = (p) => r(new URL(p, app), 'utf8');
const mod = (n) => { // Jedes Modul bekommt seinen eigenen Namensraum
  let s = f(`js/${n}.js`);
  const names = [...s.matchAll(/^export (?:async )?(?:const|let|function|class) (\w+)/gm)].map((m) => m[1]);
  s = s.replace(/^import \* as (\w+) from '\.\/(\w+)\.js';/gm, 'const $1 = m_$2;').replace(/^import (\{.*?\}) from '\.\/(\w+)\.js';/gm, 'const $1 = m_$2;').replace(/^export /gm, '');
  return `const m_${n} = (() => {\n${s}\nreturn { ${names.join(', ')} };\n})();\n`;
};
const js = '\n' + ['model', 'plan', 'crypto', 'store', 'bio', 'demo', 'chart', 'ui'].map(mod).join('') , css = '\n' + f('style.css');
const sha = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
let html = f('index.html')
  .replace('<html lang="de">', '<html lang="de" data-vorschau>')
  .replace(/content="default-src[^"]*"/, () => `content="default-src 'none'; script-src ${sha(js)}; style-src ${sha(css)}; connect-src 'none'; form-action 'none'; base-uri 'none'"`)
  .replace(/<link rel="(manifest|icon)".*\n/g, '')
  .replace(/<link rel="stylesheet".*>/, () => `<style>${css}</style>`)
  .replace(/<script type="module" src.*<\/script>/, () => `<script type="module">${js}</script>`);
writeFileSync(new URL('../vorschau.html', import.meta.url), html);
