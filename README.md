# Setamac

A minimal [Zetamac](https://arithmetic.zetamac.com)-style arithmetic speed drill with deterministic seeds so you can compete against friends on the exact same sequence of problems.

## Features

- Same operations, ranges, and defaults as `arithmetic.zetamac.com`:
  - **Addition:** `(2 to 100) + (2 to 100)`
  - **Subtraction:** Addition problems in reverse
  - **Multiplication:** `(2 to 12) × (2 to 100)`
  - **Division:** Multiplication problems in reverse
  - **Duration:** 30, 60, **120** (default), 300, or 600 seconds
- **Deterministic seeds:** Enter any seed string (or leave blank to auto-generate one) powered by `cyrb128` + `sfc32`.
- **Instant auto-advance:** Advances as soon as the exact answer is typed, using a drift-free `Date.now()` timer.
- **Shareable results & links:** End screen displays your final score, seed, settings summary, and quick buttons to copy the seed, challenge link (`?seed=...` plus any non-default config), or score summary.

## Local development

No build step or dependencies required. Serve the directory with any static server:

```bash
python3 -m http.server 8000
```

Run the engine tests (Node.js):

```bash
npm test
```

## Deploy to Vercel

1. Push this repository to GitHub (or run `npx vercel` directly from this folder).
2. Import the repository in Vercel with **Framework Preset: Other** (no build command needed; root directory contains `index.html`).
