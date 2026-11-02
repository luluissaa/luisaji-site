# luisaji-site

Static site for luisaji.com: `data/*.json` + `templates/` → `scripts/build.js` → `dist/`. Plain HTML/CSS/JS, no frameworks; `marked` is the only dependency.

## Content comes from the catalogue

All content lives in `../../personal website catalogue` (its README explains it). `data/*.json` is generated from it and is never edited by hand: the next sync would overwrite the edit.

- **Sync:** `npm run sync` (catalogue → `data/`, then validate + build, then a summary of what changed in `data/`). It stops if the catalogue has uncommitted changes: commit those in the catalogue first (one line: entry + what changed), then run it again.
- **Small fixes** the user asks for while reviewing the site (remove a line, fix a typo, date or spelling, reorder, flip `published`, change a label, category or `cv_heading`): make them in the catalogue with `_tools/entry.py` (`show` to read; `set`, `setyaml`, `cvadd`, `cvlink` to write), run `entry.py check <file>`, commit in the catalogue, then `npm run sync`. Run it with the same Python `npm run sync` uses (`.venv/bin/python` if the system `python3` lacks PyYAML).
- **Never** edit the catalogue's `.md` files directly, never write new content there (new works, page text, essays, missing facts), and never run `entry.py seed`. When a fix needs new content, add a line to the catalogue's `_tools/requests.md` under "Open" (`- [ ] YYYY-MM-DD <entry file>: <what's needed>`), commit it there, and tell the user. Cowork picks it up next session.

## Publishing

`npm run sync`, start the preview (`npx --yes serve dist`), let the user check it, and commit + push to `main` only when they say so. CI (`.github/workflows/build.yml`) validates, builds with `BASE_PATH=/luisaji-site` and deploys to GitHub Pages.

- Keep `BASE_PATH` working: root-relative `href`/`src` get the prefix in `withBasePath()`; anything else (e.g. the redirect stubs' meta refresh) adds it explicitly.
- Don't touch `CNAME`, DNS or the Pages custom-domain settings; the user handles the domain.
- Fixed headings (Programs labels, Projects groups/subcategories, CV heading order) live in `scripts/taxonomy.js`; the catalogue's lists must match it.
