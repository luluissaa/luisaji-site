#!/usr/bin/env node
// scripts/validate.js
//
// Checks every file in /data against a minimal required-fields shape before
// build.js runs. The point: a single typo (missing comma, unescaped quote,
// a dropped field) should fail here with a specific, readable message —
// "texts.json: entry 'feral-inquiries' is missing required field 'date'"
// — instead of crashing deep inside the build or, worse, silently shipping
// a broken page. Run this in CI before every build (see .github/workflows/build.yml)
// and locally before every commit (`npm run validate`).
//
// Unknown keys are allowed: the catalogue may add fields before the site
// uses them.

const fs = require('fs');
const path = require('path');
const { LABELS, CATEGORY_GROUPS, CV_HEADINGS } = require('./taxonomy');

const DATA_DIR = path.join(__dirname, '..', 'data');

// Section files: top-level array of entries, each needing these fields.
const LIST_SCHEMAS = {
  'programs.json': ['slug', 'title', 'labels', 'dates', 'description', 'published'],
  'projects.json': ['slug', 'title', 'categories', 'dates', 'venue', 'type', 'description', 'published'],
  'texts.json': ['slug', 'title', 'date', 'tags', 'excerpt', 'body', 'published'],
};

// Global files: a single top-level object needing these keys.
const OBJECT_SCHEMAS = {
  'site.json': ['nav', 'social', 'home'],
  'cv.json': ['bio', 'education', 'roles', 'experience', 'residencies', 'recognition', 'speaking', 'publications'],
};

const CV_LISTS = ['education', 'roles', 'experience', 'residencies', 'recognition', 'speaking', 'publications',
  'projects', 'teaching', 'volunteer', 'adjudication', 'media', 'memberships', 'presentations'];

let errors = 0;

function fail(file, message) {
  console.error(`✗ ${file}: ${message}`);
  errors++;
}

function loadJSON(file) {
  const full = path.join(DATA_DIR, file);
  if (!fs.existsSync(full)) {
    fail(file, 'file not found');
    return null;
  }
  const raw = fs.readFileSync(full, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (e) {
    // This is the failure mode this script exists to catch: a malformed
    // JSON file. Without validate.js, this same error surfaces deep inside
    // build.js with a much less useful stack trace.
    fail(file, `invalid JSON — ${e.message}`);
    return null;
  }
}

const isStringList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const quote = (list) => list.map((x) => `"${x}"`).join(', ');

// Field-level checks that apply in any section file where the field appears.
function checkFields(file, label, entry) {
  if ('published' in entry && typeof entry.published !== 'boolean') {
    fail(file, `"${label}": "published" must be true or false, not ${JSON.stringify(entry.published)}`);
  }
  if ('cv_only' in entry && typeof entry.cv_only !== 'boolean') {
    fail(file, `"${label}": "cv_only" must be true or false, not ${JSON.stringify(entry.cv_only)}`);
  }
  if ('role' in entry && !isStringList(entry.role)) {
    fail(file, `"${label}": "role" must be a list of strings`);
  }
  if ('labels' in entry) {
    if (!isStringList(entry.labels) || entry.labels.length === 0) {
      fail(file, `"${label}": "labels" must be a non-empty list, e.g. ["Program"]`);
    } else {
      entry.labels
        .filter((l) => !LABELS.includes(l))
        .forEach((l) => fail(file, `"${label}": unknown label "${l}" (expected one of ${quote(LABELS)})`));
    }
  }
  if ('categories' in entry) {
    if (!Array.isArray(entry.categories)) {
      fail(file, `"${label}": "categories" must be a list of {group, subcategory}`);
    } else {
      entry.categories.forEach((c, i) => {
        const g = CATEGORY_GROUPS.find((x) => c && x.group === c.group);
        if (!c || typeof c !== 'object') {
          fail(file, `"${label}": categories[${i}] must be {group, subcategory}`);
        } else if (!g) {
          fail(file, `"${label}": unknown category group "${c.group}" (expected one of ${quote(CATEGORY_GROUPS.map((x) => x.group))})`);
        } else if (!g.subcategories.includes(c.subcategory)) {
          fail(file, `"${label}": unknown subcategory "${c.subcategory}" for group "${c.group}" (expected one of ${quote(g.subcategories)})`);
        }
      });
    }
  }
  ['tags', 'relatedSlugs', 'collaborators', 'editions'].forEach((f) => {
    if (f in entry && !isStringList(entry[f])) fail(file, `"${label}": "${f}" must be a list of strings`);
  });
  if ('links' in entry && !(Array.isArray(entry.links) && entry.links.every((l) => l && l.label && l.href))) {
    fail(file, `"${label}": every item in "links" needs a "label" and an "href"`);
  }
  if ('cv_heading' in entry && !CV_HEADINGS.some((h) => h.heading === entry.cv_heading)) {
    fail(file, `"${label}": unknown cv_heading "${entry.cv_heading}"`);
  }
}

const allSlugs = new Map(); // slug -> file, across every section, to check cross-references

for (const [file, fields] of Object.entries(LIST_SCHEMAS)) {
  const data = loadJSON(file);
  if (data === null) continue;
  if (!Array.isArray(data)) {
    fail(file, 'expected a top-level array of entries');
    continue;
  }
  data.forEach((entry, i) => {
    const label = entry && entry.slug ? entry.slug : `entry #${i}`;
    if (!entry || typeof entry !== 'object') {
      fail(file, `${label} is not an object`);
      return;
    }
    fields.forEach((f) => {
      if (!(f in entry)) fail(file, `"${label}" is missing required field "${f}"`);
    });
    if (entry.slug) {
      // Entry pages for different sections live in different folders, but
      // relatedSlugs, tags and the CV look slugs up across all three files,
      // so a slug must be unique site-wide.
      if (allSlugs.has(entry.slug)) fail(file, `duplicate slug "${entry.slug}" (also in ${allSlugs.get(entry.slug)})`);
      allSlugs.set(entry.slug, file);
    }
    checkFields(file, label, entry);
  });
}

// Cross-references: every slug a page will try to link must exist somewhere.
for (const file of Object.keys(LIST_SCHEMAS)) {
  const data = loadJSON(file);
  if (!Array.isArray(data)) continue;
  data.forEach((entry) => {
    (entry.relatedSlugs || []).forEach((s) => {
      if (!allSlugs.has(s)) fail(file, `"${entry.slug}": relatedSlugs points to unknown slug "${s}"`);
    });
    (entry.tags || [])
      .filter((t) => /^(programs|projects|texts):/.test(t))
      .forEach((t) => {
        const [section, s] = t.split(':');
        if (allSlugs.get(s) !== `${section}.json`) fail(file, `"${entry.slug}": tag "${t}" doesn't match an entry in ${section}.json`);
      });
  });
}

for (const [file, keys] of Object.entries(OBJECT_SCHEMAS)) {
  const data = loadJSON(file);
  if (data === null) continue;
  if (Array.isArray(data) || typeof data !== 'object') {
    fail(file, 'expected a top-level object, not an array or primitive');
    continue;
  }
  keys.forEach((k) => {
    if (!(k in data)) fail(file, `missing top-level key "${k}"`);
  });

  if (file === 'site.json' && Array.isArray(data.nav)) {
    data.nav.forEach((n, i) => {
      ['label', 'href', 'description'].forEach((f) => {
        if (!n || !n[f]) fail(file, `nav[${i}] is missing "${f}"`);
      });
    });
  }

  if (file === 'cv.json') {
    CV_LISTS.forEach((k) => {
      if (k in data && !Array.isArray(data[k])) fail(file, `"${k}" must be a list`);
    });
    (data.projects || []).forEach((p, i) => {
      if (!p || !p.year || !p.slug) fail(file, `projects[${i}] needs "year" and "slug"`);
      else if (!allSlugs.has(p.slug)) fail(file, `projects[${i}] points to unknown slug "${p.slug}"`);
    });
    (data.presentations || []).forEach((p, i) => {
      if (typeof p !== 'string') fail(file, `presentations[${i}] must be a plain line of text`);
    });
    // `experience` items: a plain line, or {entry, projects?, details?} with
    // the projects (slugs) and details nested under that entry. A nested
    // project must not also be in `projects`, or it would show twice.
    const listedProjects = new Set((data.projects || []).map((p) => p && p.slug));
    (data.experience || []).forEach((x, i) => {
      if (typeof x === 'string') return;
      if (!x || typeof x !== 'object' || typeof x.entry !== 'string' || !x.entry) {
        fail(file, `experience[${i}] must be a line of text or {entry, projects?, details?} with "entry" text`);
        return;
      }
      if ('projects' in x && !isStringList(x.projects)) fail(file, `experience[${i}] ("${x.entry}"): "projects" must be a list of slugs`);
      if ('details' in x && !isStringList(x.details)) fail(file, `experience[${i}] ("${x.entry}"): "details" must be a list of lines`);
      (isStringList(x.projects) ? x.projects : []).forEach((s) => {
        if (!allSlugs.has(s)) fail(file, `experience[${i}] ("${x.entry}") nests unknown slug "${s}"`);
        if (listedProjects.has(s)) fail(file, `"${s}" is nested under experience[${i}] and also in "projects"; list it in one place only`);
      });
    });
    (data.residencies || []).forEach((r, i) => {
      if (r && r.slug && !allSlugs.has(r.slug)) fail(file, `residencies[${i}] points to unknown slug "${r.slug}"`);
    });
    ['speaking', 'teaching'].forEach((k) => {
      (data[k] || []).forEach((item, i) => {
        if (typeof item === 'string') return;
        if (!item || !item.venue) fail(file, `${k}[${i}] is missing "venue"`);
        if (item && item.text && allSlugs.get(item.text) !== 'texts.json') {
          fail(file, `${k}[${i}]: "text" points to "${item.text}", which isn't in texts.json`);
        }
        if (item && item.slug && !allSlugs.has(item.slug)) fail(file, `${k}[${i}]: "slug" points to unknown slug "${item.slug}"`);
      });
    });
  }
}

if (errors > 0) {
  console.error(`\n${errors} problem(s) found — fix these before building.`);
  process.exit(1);
} else {
  console.log('✓ all data files valid');
}
