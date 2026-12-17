# Getting Started

This guide covers local setup, development commands, and validation tasks for Gridelle.

## Requirements

- Node.js 20.19 or later
- npm

## Install Dependencies

```bash
vorbere run setup
```

The setup task runs `npm ci` and installs dependencies from the lockfile.

## Local Development

```bash
vorbere run dev
```

This starts the Vite development server on all interfaces so the app can be tested from other devices on the same network.

## Production Build and Preview

```bash
vorbere run build
vorbere run preview
```

For debug-friendly build output with source maps and no minification, run:

```bash
vorbere run build-dev
```

## Undo and Redo

Use **Undo** and **Redo** in the workbook header to revisit recent edits. Press
Ctrl+Z (Command+Z on macOS) to undo and Ctrl+Shift+Z or Ctrl+Y
(Command+Shift+Z on macOS) to redo. When editing text in a field, the usual
text-editing shortcuts still apply.

Gridelle keeps up to 30 workbook edits in memory. Loading or applying YAML
starts a new history.

## Unsaved Changes

Gridelle asks for confirmation when you try to reload or close the page, log
out, or load a different YAML file while you have unsaved changes. Export the
workbook as a YAML file or save it to GitHub to keep the current workbook. If
you edited the YAML draft, apply it to the workbook before exporting or saving.

## Quality Gates

Run the same checks enforced in CI before opening a pull request:

```bash
vorbere run check
vorbere run test
vorbere run build
```

`vorbere run check` runs TypeScript with `--noEmit` and ESLint with zero-warning tolerance.

GitHub Actions uses two separate workflows:

- `Static content CI` (`.github/workflows/static.yml`) runs checks, tests, and a build on pull requests targeting `main` or manual dispatch. It does not use Firebase secrets.
- `Deploy static content` (`.github/workflows/deploy.yml`) builds and deploys to GitHub Pages when manually dispatched from the Actions tab. The repository's Pages source must be set to GitHub Actions.

The deployment workflow runs three jobs in order: build, tag, and deploy. After a successful build, it creates a tag using the exact `package.json` version (for example, `0.11.3`) on the built commit. Only the tag job has repository write permission. Publication proceeds only after tagging succeeds. Redeploying the same tagged commit is allowed. If that version tag points to another commit, the workflow stops before deployment; update the package version first. If publication fails after tagging, the tag remains and the same commit can be retried.

## Available Tasks

| Command | Description |
| --- | --- |
| `vorbere run setup` | Install dependencies using the lockfile. |
| `vorbere run dev` | Start the Vite development server. |
| `vorbere run build` | Produce an optimized production build. |
| `vorbere run build-dev` | Build without minification for easier debugging. |
| `vorbere run preview` | Serve the production build locally. |
| `vorbere run check` | Run static analysis with TypeScript and ESLint. |
| `vorbere run test` | Execute the Vitest unit suite. |
| `vorbere run clean` | Remove the `dist/` directory. |
| `vorbere run check-deps` | Detect unused dependencies via `depcheck`. |
| `vorbere run generate-large-sample` | Produce a large sample YAML file under `docs/examples/`. |

Commands are defined in `package.json` and routed through `vorbere.yaml`; no global npm packages are required beyond the `vorbere` task runner.
