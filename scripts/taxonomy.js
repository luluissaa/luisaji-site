// scripts/taxonomy.js
//
// The fixed headings the index pages are built from, shared by validate.js
// (which rejects anything not listed here) and build.js (which renders the
// headings in this order). Adding a label or subcategory means adding it
// here first; the catalogue is where entries get assigned to them.

const LABELS = ['Program', 'Creative Strategy'];

const CATEGORY_GROUPS = [
  { group: 'Artistic Projects', subcategories: ['Sound', 'Installation and speculative fiction'] },
  { group: 'Cultural Production', subcategories: ['Festivals and formats', 'Exhibitions', 'Participatory programs'] },
];

// CV headings in page order: the Canada Council sample CV, with two of its
// headings merged into "Selected Public Presentations…" and "Arts and
// cultural work experience" renamed "Work Experience". `projects: true`
// means cv.projects items whose entry carries this `cv_heading` are listed.
const CV_HEADINGS = [
  { heading: 'Summary', sources: ['bio'] },
  { heading: 'Arts and cultural training and learning', sources: ['education'] },
  { heading: 'Selected Public Presentations of Artistic and Cultural Work', sources: ['presentations'], projects: true },
  { heading: 'Work Experience', sources: ['roles', 'experience'], projects: true },
  { heading: 'Teaching and mentorships', sources: ['teaching'], projects: true },
  { heading: 'Volunteer experience', sources: ['volunteer'] },
  { heading: 'Residencies', sources: ['residencies'] },
  { heading: 'Artist talks, presentations and articles', sources: ['speaking', 'publications'], projects: true },
  { heading: 'Awards and community recognition', sources: ['recognition'] },
  { heading: 'Assessment and adjudication', sources: ['adjudication'] },
  { heading: 'Media coverage', sources: ['media'] },
  { heading: 'Memberships and affiliations', sources: ['memberships'] },
];

// Heading text -> URL fragment, e.g. "Creative Strategy" -> "creative-strategy".
const anchor = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

module.exports = { LABELS, CATEGORY_GROUPS, CV_HEADINGS, anchor };
