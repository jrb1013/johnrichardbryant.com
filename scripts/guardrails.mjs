// Scans content/ and dist/ for guardrail patterns. Prints only "match in file:line" and never the
// matched text or the secret terms. Exits non-zero on any match.
import { readFile, readdir, access } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const TEXT = /\.(yaml|yml|html|css|js|json|txt|xml|md|njk)$/i;

const lines = async (p) => (await readFile(p, 'utf8').catch(() => '')).split('\n');
const patterns = (await lines(`${ROOT}guardrails/patterns.txt`))
  .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => new RegExp(l, 'i'));

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const secret = [
  ...(process.env.GUARDRAIL_TERMS || '').split('\n'),
  ...(await lines(`${ROOT}guardrails/local-terms.txt`)),
].map((t) => t.trim()).filter(Boolean).map((t) => new RegExp(esc(t), 'i'));
const all = [...patterns, ...secret];

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (TEXT.test(e.name)) yield p;
  }
}

let hits = 0;
for (const base of ['content', 'templates', 'dist']) {
  for await (const file of walk(`${ROOT}${base}`)) {
    (await lines(file)).forEach((line, i) => {
      if (all.some((re) => re.test(line))) { hits++; console.error(`guardrail match in ${file.replace(ROOT, '')}:${i + 1}`); }
    });
  }
}
if (hits) { console.error(`${hits} guardrail match(es). Fix the content and re-run.`); process.exit(1); }
console.log('guardrails: no matches');
