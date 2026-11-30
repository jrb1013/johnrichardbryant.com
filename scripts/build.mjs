// Renders content/*.yaml + templates/*.njk into dist/.
// Fails on {{TODO placeholders and missing badge images. Warns on certifications <= 90 days from expiry.
import { readFile, writeFile, mkdir, rm, cp, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { load as yamlLoad } from 'js-yaml';
import nunjucks from 'nunjucks';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = `${ROOT}dist`;
const errors = [];
const warnings = [];

const load = async (name) => yamlLoad(await readFile(`${ROOT}content/${name}.yaml`, 'utf8'));
const exists = (p) => access(p).then(() => true, () => false);
const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);

const content = {
  profile: await load('profile'),
  experience: await load('experience'),
  skills: await load('skills'),
  projects: await load('projects'),
  certifications: await load('certifications'),
  security: await load('security'),
  architecture: await load('architecture'),
};

// Requirement 2.4 / 3.7: no placeholders may ship.
(function scan(node, path) {
  if (typeof node === 'string') {
    if (node.includes('{{TODO')) errors.push(`Placeholder found at ${path}`);
  } else if (Array.isArray(node)) node.forEach((v, i) => scan(v, `${path}[${i}]`));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) scan(v, `${path}.${k}`);
})(content, 'content');

// Every skill must be a plain string (an unquoted "a: b" in YAML becomes an object).
for (const [cat, items] of Object.entries(content.skills)) {
  items.forEach((s, i) => { if (typeof s !== 'string') errors.push(`skills.${cat}[${i}] is not a string (quote it if it contains a colon)`); });
}

// Requirement 7: every evidence path must exist in the repository.
for (const row of content.security.rows) {
  if (!(await exists(`${ROOT}${row.evidence_path}`))) errors.push(`security evidence_path not found: ${row.evidence_path}`);
}
for (const proj of content.projects) {
  if (proj.diagram && !(await exists(`${ROOT}assets/img/${proj.diagram.file}`))) errors.push(`Missing diagram image: ${proj.diagram.file}`);
  if (proj.arch_link && !content.architecture.diagrams.some((g) => g.id === proj.arch_link)) errors.push(`Project ${proj.slug} links to unknown diagram ${proj.arch_link}`);
}
for (const g of content.architecture.diagrams) {
  if (!(await exists(`${ROOT}assets/img/${g.file}`))) errors.push(`Missing architecture diagram: ${g.file}`);
}

// Requirement 5: badge images must exist; expiry warnings.
const today = new Date();
for (const c of [...content.certifications.certifications, ...content.certifications.accreditations]) {
  if (!(await exists(`${ROOT}assets/img/badges/${c.badge_image}`))) errors.push(`Missing badge image for ${c.id}: ${c.badge_image}`);
  if (c.recertified_by || !c.expires) continue;
  const days = Math.floor((new Date(c.expires) - today) / 86400000);
  if (days <= 90) warnings.push(`${c.name} expires in ${days} day(s) (${c.expires})`);
}
if (!(await exists(`${ROOT}assets/img/${content.profile.headshot.file}`))) errors.push('Missing headshot image');

if (errors.length) {
  console.error('Build failed:\n - ' + errors.join('\n - '));
  process.exit(1);
}
warnings.forEach((w) => console.warn(`warning: ${w}`));

await rm(DIST, { recursive: true, force: true });
await mkdir(`${DIST}/assets/css`, { recursive: true });
await mkdir(`${DIST}/assets/js`, { recursive: true });
await cp(`${ROOT}assets/img`, `${DIST}/assets/img`, { recursive: true });

// Content-hashed CSS and JS (long-lived caching).
async function hashed(srcRel, dir, ext) {
  const buf = await readFile(`${ROOT}${srcRel}`);
  const name = srcRel.split('/').pop().replace(`.${ext}`, '');
  const file = `${name}.${hash(buf)}.${ext}`;
  await writeFile(`${DIST}/assets/${dir}/${file}`, buf);
  return `/assets/${dir}/${file}`;
}
const assets = {
  css: await hashed('src/css/site.css', 'css', 'css'),
  views_js: await hashed('src/js/views.js', 'js', 'js'),
};

const p = content.profile;
const jsonld = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: p.name,
  url: p.site_url,
  image: `${p.site_url}/assets/img/${p.headshot.file}`,
  jobTitle: 'Technical Delivery Manager',
  worksFor: { '@type': 'Organization', name: 'Amazon Web Services' },
  alumniOf: { '@type': 'CollegeOrUniversity', name: 'United States Naval Academy' },
  sameAs: [p.links.linkedin, p.links.github],
}).replace(/</g, '\\u003c');

const env = nunjucks.configure(`${ROOT}templates`, { autoescape: true, noCache: true });
const render = (tpl, extra) => env.render(tpl, { ...content, assets, year: today.getFullYear(), ...extra });

await writeFile(`${DIST}/index.html`, render('index.njk', {
  page_title: `${p.name} | ${p.headline}`, path: '/', jsonld, show_views: true,
}));
await writeFile(`${DIST}/404.html`, render('404.njk', {
  page_title: `Page not found | ${p.name}`, path: '/404.html', show_views: false,
}));
await writeFile(`${DIST}/robots.txt`, `User-agent: *\nAllow: /\nSitemap: ${p.site_url}/sitemap.xml\n`);
await writeFile(`${DIST}/sitemap.xml`,
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${p.site_url}/</loc></url>\n</urlset>\n`);

console.log(`Built dist/ (${assets.css}, ${assets.views_js})`);
