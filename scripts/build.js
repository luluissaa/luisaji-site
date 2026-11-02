#!/usr/bin/env node
// scripts/build.js
//
// Reads /data/*.json + /templates/*.html and writes a static site into
// /dist — one real HTML file per published entry, an index page per
// section (grouped under headings, see scripts/taxonomy.js), the homepage,
// the CV page, and redirect stubs for addresses from the old site structure.
// Entries marked `"published": false` are skipped entirely, so a draft can
// sit in the repo without going live.
//
// Run `npm run validate` first — this script assumes the data already
// passed that check and does not re-validate shapes itself.

const fs = require('fs');
const path = require('path');
const { marked } = require('marked');
const { LABELS, CATEGORY_GROUPS, CV_HEADINGS, anchor } = require('./taxonomy');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const TEMPLATES = path.join(ROOT, 'templates');
const OUT = path.join(ROOT, 'dist');

// Path prefix for hosting under a subdirectory, e.g. BASE_PATH=/luisaji-site
// for the GitHub Pages preview at luluissaa.github.io/luisaji-site/. Leave
// unset when the site is served from a domain root (luisaji.com).
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');

function readJSON(name) {
  return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8'));
}

function readTemplate(name) {
  return fs.readFileSync(path.join(TEMPLATES, name), 'utf8');
}

// Minimal {{TOKEN}} substitution — intentionally not a templating engine.
function fill(template, values) {
  return template.replace(/{{\s*(\w+)\s*}}/g, (_, key) => (key in values && values[key] != null ? values[key] : ''));
}

// Root-relative URLs come from templates, data/*.json and markdown bodies
// alike, so prefix them once here on the finished HTML rather than at each
// source. Protocol-relative ("//host") URLs are left alone.
function withBasePath(html) {
  if (!BASE_PATH) return html;
  return html.replace(/\b(href|src)="\/(?!\/)/g, `$1="${BASE_PATH}/`);
}

const written = new Set(); // every root-relative path in dist/, so redirects can check their targets

function writeFile(relPath, content) {
  content = withBasePath(content);
  const full = path.join(OUT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  written.add(`/${relPath}`);
  console.log('  wrote', relPath);
}

function copyStatic() {
  // Wipe dist/ first so a build never leaves behind a stale page from an
  // entry that's since been unpublished or renamed. Some restricted
  // environments (e.g. a sandboxed file bridge) refuse to delete files
  // that already exist there even with `force: true` — rather than crash
  // the whole build over that, warn and fall back to overwriting in place.
  // Every real target (CI, a normal terminal) has full permission here and
  // gets the clean wipe as before.
  try {
    fs.rmSync(OUT, { recursive: true, force: true });
  } catch (err) {
    console.warn(
      `  ! couldn't fully clear ${path.relative(ROOT, OUT)} (${err.code || err.message}) — ` +
        `continuing without wiping it first. A stale page from a since-unpublished entry ` +
        `may linger; safe to ignore unless that matters right now.`
    );
  }
  fs.mkdirSync(OUT, { recursive: true });
  ['css', 'assets'].forEach((dir) => {
    const src = path.join(ROOT, dir);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(OUT, dir), { recursive: true, force: true });
  });
  ['.nojekyll', 'CNAME'].forEach((file) => {
    const src = path.join(ROOT, file);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(OUT, file));
  });
}

// --- Small text helpers -----------------------------------------------------

const escAttr = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Markdown -> one plain-text line for <meta name="description">.
function plainText(md, max = 160) {
  const text = marked
    .parseInline(String(md || ''))
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return text.slice(0, text.lastIndexOf(' ', max - 1)) + '…';
}

const firstParagraph = (md) => String(md || '').trim().split(/\n\s*\n/)[0];

// "2024 research & creation; exhibitions 2024–2025" -> [2024, 2024, 2025]
const years = (s) => (String(s || '').match(/\d{4}/g) || []).map(Number);
const firstYear = (s) => years(s)[0] || 0;
const lastYear = (s) => years(s).slice(-1)[0] || 0;

// Newest first by the first year in `dates`; Array#sort is stable, so ties
// keep their data-file order.
const newestFirst = (items) => [...items].sort((a, b) => firstYear(b.entry.dates) - firstYear(a.entry.dates));

// --- Load data ---------------------------------------------------------------

const site = readJSON('site.json');
const cv = readJSON('cv.json');

const SECTIONS = [
  { key: 'programs', file: 'programs.json', dir: 'programs', label: 'Programs' },
  { key: 'projects', file: 'projects.json', dir: 'projects', label: 'Artistic Projects & Cultural Production' },
  { key: 'texts', file: 'texts.json', dir: 'texts', label: 'Texts & Thinking' },
];

const shell = readTemplate('page.html');
const entryTemplate = readTemplate('entry.html');
const indexTemplate = readTemplate('index.html');

const sections = SECTIONS.map((s) => {
  const all = readJSON(s.file);
  return { ...s, all, entries: all.filter((e) => e.published), indexUrl: `/${s.dir}/index.html` };
});
const section = Object.fromEntries(sections.map((s) => [s.key, s]));

// Every entry across all three files, draft or live — slugs are unique
// site-wide (validate.js checks), so relatedSlugs, tags and the CV can point
// into any section. Only `published` entries have a page to link to.
const allIndex = new Map(); // slug -> { entry, section, url, published }
sections.forEach((s) => {
  s.all.forEach((entry) => {
    allIndex.set(entry.slug, { entry, section: s, url: `/${s.dir}/${entry.slug}.html`, published: !!entry.published });
  });
});

// Title (or `text`) linked to the entry page when it's published, plain text
// when it isn't. An unknown slug prints as-is, a visible sign it's stale.
function entryRef(slug, text) {
  const found = allIndex.get(slug);
  if (!found) return text || slug;
  const label = text || found.entry.title;
  return found.published ? `<a href="${found.url}">${label}</a>` : label;
}

// --- Page shell ------------------------------------------------------------

function renderShell(title, description, bodyHtml, current) {
  return fill(shell, {
    TITLE: escAttr(title),
    DESCRIPTION: escAttr(plainText(description)),
    NAV: site.nav
      .map((n) => {
        const state = current === n.href ? ' aria-current="page"' : '';
        return `<a href="${n.href}" title="${escAttr(n.description)}"${state}><span class="nav-label">${n.label}</span><span class="nav-desc">${n.description}</span></a>`;
      })
      .join('\n      '),
    FOOTER_SOCIAL: site.social.map((s) => `<a href="${s.href}">${s.label}</a>`).join(' · '),
    BODY: bodyHtml,
  });
}

// --- Chips -------------------------------------------------------------------

const labelChip = (label) => `<a class="chip" href="${section.programs.indexUrl}#${anchor(label)}">${label}</a>`;
const categoryChip = (c) =>
  `<a class="chip" href="${section.projects.indexUrl}#${anchor(c.subcategory)}">${c.group} · ${c.subcategory}</a>`;

// --- Entry pages -------------------------------------------------------------

// The labelled facts shown under the title of a program or project.
function facts(entry) {
  const rows = [
    ['Dates', entry.dates],
    ['Role', (entry.role || []).join(', ')],
    ['Clients and partners', entry.clients_and_partners],
    ['Venue', entry.venue],
    ['Type', entry.type],
    ['Collaborators', (entry.collaborators || []).join(', ')],
    ['Credits', entry.credits],
    ['Status', entry.status],
  ].filter(([, v]) => v);
  if (!rows.length) return '';
  return `    <dl class="facts">\n${rows.map(([k, v]) => `      <div><dt>${k}</dt><dd>${v}</dd></div>`).join('\n')}\n    </dl>`;
}

// Cultural Technologies Lab's `embed` is a raw LUMA iframe. Rather than load
// the third-party calendar with every page view, render a (hidden) button
// that assets/js/site.js reveals and swaps for a full-width iframe on click;
// with JavaScript off, the <noscript> link opens the same calendar instead.
function lazyEmbed(entry) {
  const html = entry.embed.trim();
  const src = (html.match(/\bsrc="([^"]+)"/) || [])[1];
  if (!/^<iframe\b/i.test(html) || !src) return `<div class="embed">${html}</div>`;
  return `<div class="embed embed-lazy" data-embed-src="${escAttr(src)}" data-embed-title="${escAttr(`${entry.title} events`)}">
  <button type="button" class="embed-load" hidden>Show events</button>
  <noscript><p><a href="${src}">View events on Luma</a></p></noscript>
</div>`;
}

// Optional fields shown after the body: editions, links, embed, related
// entries, images.
function extraMeta(entry) {
  const parts = [];

  if (entry.editions && entry.editions.length) {
    parts.push(`<div class="editions"><strong>Editions</strong><ul>${entry.editions.map((e) => `<li>${e}</li>`).join('')}</ul></div>`);
  }

  if (entry.links && entry.links.length) {
    parts.push(
      `<div class="links"><strong>Links</strong><ul>${entry.links
        .map((l) => `<li><a href="${l.href}">${l.label}</a></li>`)
        .join('')}</ul></div>`
    );
  }

  if (entry.embed) parts.push(lazyEmbed(entry));

  // `relatedSlugs` plus section-prefixed tags ("programs:intelligent-terrain")
  // both point at other entries; list each published one once.
  const related = [
    ...(entry.relatedSlugs || []),
    ...(entry.tags || []).filter((t) => t.includes(':')).map((t) => t.split(':')[1]),
  ].filter((slug, i, list) => slug !== entry.slug && list.indexOf(slug) === i && allIndex.get(slug) && allIndex.get(slug).published);
  if (related.length) {
    parts.push(`<p class="meta"><strong>Related:</strong> ${related.map((slug) => entryRef(slug)).join(', ')}</p>`);
  }

  if (entry.images && entry.images.length) {
    parts.push(`<div class="images">${entry.images.map((src) => `<img src="${src}" alt="" loading="lazy">`).join('')}</div>`);
  }

  return parts.join('\n');
}

function renderEntry(entry, s) {
  let intro;
  if (s.key === 'texts') {
    intro = `    <p class="meta">${[entry.subtitle, entry.date].filter(Boolean).join(' · ')}</p>`;
    const tags = (entry.tags || []).filter((t) => !t.includes(':'));
    if (tags.length) intro += `\n    <p class="tags">${tags.join(', ')}</p>`;
  } else {
    intro = facts(entry);
  }
  const chips = [...(entry.labels || []).map(labelChip), ...(entry.categories || []).map(categoryChip)];
  const html = fill(entryTemplate, {
    TITLE: entry.title,
    SUBTITLE: intro,
    CHIPS: chips.length ? `    <p class="chips">${chips.join(' ')}</p>` : '',
    BODY: marked.parse(entry.body || entry.description || ''),
    META_EXTRA: extraMeta(entry),
  });
  return renderShell(entry.title, entry.excerpt || entry.description || entry.body, html, s.indexUrl);
}

// --- Index pages -------------------------------------------------------------

function card({ entry, section: s }, level) {
  const summary = entry.excerpt || firstParagraph(entry.description || entry.body);
  return `      <article class="card">
        <h${level}><a href="/${s.dir}/${entry.slug}.html">${entry.title}</a></h${level}>
        <p class="meta">${entry.dates || entry.date || ''}</p>
        <p>${marked.parseInline(summary)}</p>
      </article>`;
}

const cards = (items, level) => `    <div class="cards">\n${items.map((i) => card(i, level)).join('\n')}\n    </div>`;

// Filter chips are plain links to the headings below, so with JavaScript off
// they jump to that heading and every entry stays on the page. site.js turns
// them into show/hide toggles over elements whose `data-filter` lists the id.
function filterNav(rows) {
  const chip = (id, label) => `<a class="chip" href="#${id}" data-filter-chip="${id}">${label}</a>`;
  return `  <nav class="filters" aria-label="Filter by heading">
${rows.map((row, i) => `    <p>${i === 0 ? '<a class="chip" href="#" data-filter-chip="">All</a> ' : ''}${row.map((o) => chip(o.id, o.label)).join(' ')}</p>`).join('\n')}
  </nav>`;
}

function programsIndex() {
  const s = section.programs;
  const groups = LABELS.map((label) => ({
    label,
    id: anchor(label),
    items: newestFirst(s.entries.filter((e) => e.labels.includes(label)).map((entry) => ({ entry, section: s }))),
  })).filter((g) => g.items.length);

  const body = groups
    .map((g) => `  <section class="group" id="${g.id}" data-filter="${g.id}">\n    <h2>${g.label}</h2>\n${cards(g.items, 3)}\n  </section>`)
    .join('\n');
  return { filters: filterNav([groups]), body };
}

function projectsIndex() {
  // Projects, plus any published program that also sits in a category
  // (Goblin Market) — its card links to its /programs/ page.
  const candidates = [
    ...section.projects.entries.map((entry) => ({ entry, section: section.projects })),
    ...section.programs.entries.filter((e) => e.categories && e.categories.length).map((entry) => ({ entry, section: section.programs })),
  ];
  const inCategory = (item, group, sub) => item.entry.categories.some((c) => c.group === group && c.subcategory === sub);

  const groups = CATEGORY_GROUPS.map(({ group, subcategories }) => {
    const subs = subcategories
      .map((sub) => ({ label: sub, id: anchor(sub), items: newestFirst(candidates.filter((i) => inCategory(i, group, sub))) }))
      .filter((sub) => sub.items.length);
    return { label: group, id: anchor(group), subs };
  }).filter((g) => g.subs.length);

  const body = groups
    .map((g) => {
      const subsHtml = g.subs
        .map(
          (sub) =>
            `    <section class="subgroup" id="${sub.id}" data-filter="${g.id} ${sub.id}">\n      <h3>${sub.label}</h3>\n${cards(sub.items, 4)}\n    </section>`
        )
        .join('\n');
      const keys = [g.id, ...g.subs.map((sub) => sub.id)].join(' ');
      return `  <section class="group" id="${g.id}" data-filter="${keys}">\n    <h2>${g.label}</h2>\n${subsHtml}\n  </section>`;
    })
    .join('\n');
  return { filters: filterNav([groups, groups.flatMap((g) => g.subs)]), body };
}

function textsIndex() {
  const s = section.texts;
  // `date` is "2025-03", "2026-07-10" or a range like "2021–2023"; a range
  // sorts by its last year. Same year: the more specific date string wins.
  const items = [...s.entries]
    .sort((a, b) => lastYear(b.date) - lastYear(a.date) || String(b.date).localeCompare(String(a.date)))
    .map((entry) => ({ entry, section: s }));
  return { filters: '', body: cards(items, 2) };
}

// --- CV ------------------------------------------------------------------------

// Every CV line reads "YEAR | Title — detail". cv.json items are written
// with the year wherever it fell in the sentence ("Nomadic Labs — Co-founder
// (2017–2021)", "Seed Grant 2024"), so each one is split into { year, html }
// and the year moved to the front. Nothing is added or dropped: a line with
// no year at all prints without one.

// Pulls the first year/range out of a string. A parenthetical that holds
// more than the year keeps the rest: "(forthcoming 2027, Editors: X)" ->
// year "2027 (forthcoming)", text "… (Editors: X)"; "(July 10–11, 2026)" ->
// year "2026", text "… (July 10–11)".
function splitYear(text) {
  const yearToken = /(forthcoming\s+)?(\d{4}(?:\s*–\s*(?:\d{4}|present))?)/;
  const paren = String(text).match(/\s*\(([^()]*\d{4}[^()]*)\)/);
  if (paren) {
    const m = paren[1].match(yearToken);
    const rest = paren[1].replace(m[0], '').replace(/^[\s,;]+|[\s,;]+$/g, '');
    return {
      year: m[1] ? `${m[2]} (forthcoming)` : m[2],
      text: text.replace(paren[0], rest ? ` (${rest})` : ''),
    };
  }
  const trailing = String(text).match(/\s+(\d{4})$/);
  if (trailing) return { year: trailing[1], text: text.slice(0, trailing.index) };
  return { year: '', text };
}

// "Canada Council for the Arts - Seed Grant" -> "… — Seed Grant", so every
// line uses the same title/detail separator.
const dashes = (s) => s.replace(/ - /g, ' — ');

// cv.projects items are {year, slug}: the title (and role) come from the
// entry itself, so they always match the entry page. Unpublished entries,
// including the cv_only ones, show as plain text. An ongoing entry
// ("2022–present" in its own dates) shows that range rather than just the
// start year.
function cvProject(p) {
  const found = allIndex.get(p.slug);
  if (!found) return { year: p.year, html: `${p.slug} (unresolved slug)` };
  const ongoing = String(found.entry.dates || '').match(/^(\d{4})–present$/);
  const year = ongoing && ongoing[1] === String(p.year) ? found.entry.dates : p.year;
  const role = (found.entry.role || []).join(', ');
  return { year, html: entryRef(p.slug, role ? `${found.entry.title} — ${role}` : found.entry.title) };
}

// Speaking and teaching items: {venue, title, detail?, href?, text?, slug?}
// -> "YEAR | Title — Venue (date), detail". The title links to the entry
// named by `text` (a Texts & Thinking entry) or `slug` (any section),
// otherwise to `href`; with both, the venue carries the `href` link.
function cvTalk(s) {
  if (typeof s === 'string') {
    const { year, text } = splitYear(dashes(s));
    return { year, html: text };
  }
  const { year, text: venue } = splitYear(s.venue || '');
  const ref = s.text || s.slug;
  const title = s.title || (ref && allIndex.get(ref) ? allIndex.get(ref).entry.title : '');
  let titleHtml = title;
  let venueHtml = venue;
  if (ref) {
    titleHtml = entryRef(ref, title);
    if (s.href) venueHtml = `<a href="${s.href}">${venue}</a>`;
  } else if (s.href) {
    titleHtml = `<a href="${s.href}">${title}</a>`;
  }
  const detail = [venueHtml, s.detail].filter(Boolean).join(', ');
  return { year, html: [titleHtml, detail].filter(Boolean).join(' — ') };
}

// Residencies: {date, entry, location, slug?} — `slug` links the entry it
// belongs to, same published/unpublished rule as cvProject.
function cvResidency(r) {
  if (typeof r === 'string') {
    const { year, text } = splitYear(dashes(r));
    return { year, html: text };
  }
  return { year: r.date, html: `${r.slug ? entryRef(r.slug, r.entry) : r.entry}, ${r.location}` };
}

// Experience: a plain line, or {entry, projects?, details?} — the entry line
// with a nested list of its projects ("Title — clients_and_partners", the
// title linked when published) and then its details lines.
function cvExperience(x) {
  const { year, text } = splitYear(dashes(x.entry));
  const nested = [
    ...(x.projects || []).map((slug) => {
      const found = allIndex.get(slug);
      const partners = found && found.entry.clients_and_partners;
      return `${entryRef(slug)}${partners ? ` — ${partners}` : ''}`;
    }),
    ...(x.details || []).map((d) => {
      const { year: y, text: t } = splitYear(dashes(d));
      return y ? `${y} | ${t}` : t;
    }),
  ];
  const list = nested.length ? `<ul>${nested.map((n) => `<li>${n}</li>`).join('')}</ul>` : '';
  return { year, html: text + list };
}

function cvItem(source, item) {
  if (source === 'residencies') return cvResidency(item);
  if (source === 'experience' && item && typeof item === 'object') return cvExperience(item);
  if (item && typeof item === 'object') return cvTalk(item);
  const { year, text } = splitYear(dashes(String(item)));
  return { year, html: text };
}

// Ongoing ("–present") first, then most recent end year, then most recent
// start year; a line with no year at all goes first, since it can't be
// placed in time. Equal keys keep their cv.json order.
function cvRank(year) {
  const y = years(year);
  if (!y.length) return [99999, 99999];
  const end = /present/.test(year) ? 9999 : y[y.length - 1];
  return [end, y[0]];
}
const byRecency = (a, b) => {
  const [ea, sa] = cvRank(a.year);
  const [eb, sb] = cvRank(b.year);
  return eb - ea || sb - sa;
};

// Entries the CV already lists somewhere else, so cv.projects doesn't list
// them again under their cv_heading: projects nested under an experience
// entry, entries a speaking/teaching line links by `slug`, and entries a
// residency line links by `slug` (Poetics of Synthetic Language).
const listedElsewhere = new Set([
  ...(cv.experience || []).flatMap((x) => (x && typeof x === 'object' && x.projects) || []),
  ...[...(cv.speaking || []), ...(cv.teaching || [])].map((s) => s && s.slug).filter(Boolean),
  ...(cv.residencies || [])
    .map((r) => r && r.slug)
    .filter((slug) => slug && allIndex.get(slug) && allIndex.get(slug).entry.cv_heading === 'Residencies'),
]);

function cvPage() {
  const routed = new Set(CV_HEADINGS.filter((h) => h.projects).map((h) => h.heading));
  (cv.projects || []).forEach((p) => {
    const found = allIndex.get(p.slug);
    const heading = found && found.entry.cv_heading;
    if (!routed.has(heading) && !listedElsewhere.has(p.slug)) {
      console.log(`  (cv: "${p.slug}" has cv_heading ${JSON.stringify(heading)}, which doesn't list projects — not shown from cv.projects)`);
    }
  });

  const parts = CV_HEADINGS.map(({ heading, sources, projects }) => {
    const id = anchor(heading);
    if (sources[0] === 'bio') {
      return cv.bio ? `  <section id="${id}">\n    <h2>${heading}</h2>\n    ${marked.parse(cv.bio)}  </section>` : '';
    }
    const items = sources.flatMap((source) => (cv[source] || []).map((item) => cvItem(source, item)));
    if (projects) {
      (cv.projects || [])
        .filter((p) => !listedElsewhere.has(p.slug))
        .filter((p) => allIndex.get(p.slug) && allIndex.get(p.slug).entry.cv_heading === heading)
        .forEach((p) => items.push(cvProject(p)));
    }
    if (!items.length) return '';
    const lines = items.sort(byRecency).map(({ year, html }) => `<li>${year ? `${year} | ` : ''}${html}</li>`);
    return `  <section id="${id}">\n    <h2>${heading}</h2>\n    <ul>${lines.join('')}</ul>\n  </section>`;
  }).filter(Boolean);

  return `  <h1>CV</h1>\n${parts.join('\n')}\n`;
}

// --- Redirects from the old site structure --------------------------------------

// These addresses were live before the move to Programs / Projects / Texts.
// Programs addresses didn't change. Each stub is a meta refresh plus a
// canonical link; the refresh URL isn't an href/src, so it gets BASE_PATH
// here rather than from withBasePath().
const REDIRECTS = [
  ['/strategy/index.html', '/programs/index.html'],
  ['/strategy/restructuring-futures.html', '/programs/restructuring-futures.html'],
  ['/cultural-production/index.html', '/projects/index.html'],
  ...['museum-of-quietness', 'one-day-they-will-return', 'wishing-well', 'sediments', 'when-spiders-spin-dusk', 'shipwreck', 'carnival-of-shipwreck'].map(
    (slug) => [`/cultural-production/${slug}.html`, `/projects/${slug}.html`]
  ),
  ['/writing/index.html', '/texts/index.html'],
  ...['cultural-fermentation', 'feral-inquiries', 'restructuring-futures-essay', 'when-spiders-spin-dusk-statement'].map((slug) => [
    `/writing/${slug}.html`,
    `/texts/${slug}.html`,
  ]),
];

function redirectStub(to) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Moved — Luisa Ji</title>
  <link rel="canonical" href="${to}">
  <meta name="robots" content="noindex">
  <meta http-equiv="refresh" content="0; url=${BASE_PATH}${to}">
</head>
<body>
  <p>This page has moved to <a href="${to}">${to}</a>.</p>
</body>
</html>
`;
}

// --- Write everything ------------------------------------------------------------

console.log('Building luisaji.com →', OUT);
copyStatic();

const INDEXES = { programs: programsIndex, projects: projectsIndex, texts: textsIndex };

sections.forEach((s) => {
  const skipped = s.all.length - s.entries.length;
  if (skipped > 0) console.log(`  (${s.file}: skipping ${skipped} unpublished entr${skipped === 1 ? 'y' : 'ies'})`);

  s.entries.forEach((entry) => writeFile(`${s.dir}/${entry.slug}.html`, renderEntry(entry, s)));

  const { filters, body } = INDEXES[s.key]();
  const indexHtml = fill(indexTemplate, { LABEL: s.label, FILTERS: filters, SECTIONS: body || '<p>Nothing published yet.</p>' });
  const navItem = site.nav.find((n) => n.href === s.indexUrl);
  writeFile(`${s.dir}/index.html`, renderShell(s.label, navItem ? navItem.description : s.label, indexHtml, s.indexUrl));
});

writeFile('cv.html', renderShell('CV', 'Luisa Ji — CV', cvPage(), '/cv.html'));

// Homepage
const homeHtml = `
  <h1>${site.home.headline}</h1>
  <div>${marked.parse(site.home.intro || '')}</div>
`;
writeFile('index.html', renderShell('Luisa Ji', site.home.intro, homeHtml, '/'));

const missing = REDIRECTS.filter(([, to]) => !written.has(to));
if (missing.length) {
  console.error(`\n✗ redirect target(s) not built: ${missing.map(([from, to]) => `${from} → ${to}`).join(', ')}`);
  process.exit(1);
}
REDIRECTS.forEach(([from, to]) => writeFile(from.slice(1), redirectStub(to)));

console.log('\nBuild complete →', OUT);
