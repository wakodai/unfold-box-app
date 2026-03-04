# Repository Guidelines

**日本語で応答してください。**

## Project Structure & Module Organization
This is a Next.js (App Router) TypeScript project.
- `app/`: route entrypoints and global UI (`layout.tsx`, `page.tsx`, `globals.css`).
- `components/`: reusable React components (for example, `BoxScene.tsx` for 3D rendering).
- `public/`: static assets (SVGs, icons).
- Root config: `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`.

Use the `@/*` import alias from `tsconfig.json` (example: `@/components/BoxScene`).

## Build, Test, and Development Commands
Install dependencies:
```bash
npm install
```
Key commands:
- `npm run dev`: start local development server at `http://localhost:3000`.
- `npm run build`: create production build.
- `npm run start`: run the production server from the build output.
- `npm run lint`: run ESLint (Next.js core-web-vitals + TypeScript rules).

## Coding Style & Naming Conventions
- Language: TypeScript + React function components.
- Indentation: 2 spaces; keep semicolons and double quotes consistent with existing files.
- Components/types: `PascalCase` (`BoxScene`, `BoxDimensions`).
- Variables/functions: `camelCase` (`targetProgress`, `handleSliderChange`).
- Constants: `UPPER_SNAKE_CASE` (`MIN_SIZE`, `FACE_COLORS`).
- Keep domain logic close to components; extract reusable logic when duplicated.

Run `npm run lint` before opening a PR.

## Testing Guidelines
There is currently no test runner configured (`package.json` has no `test` script).
Until tests are added:
- Validate changes via `npm run lint`, `npm run build`, and manual checks in `npm run dev`.
- If adding tests, colocate as `*.test.ts`/`*.test.tsx` and add a `npm test` script in `package.json`.

## Commit & Pull Request Guidelines
Git history is not established yet (`main` currently has no commits), so use this convention going forward:
- Commit format: imperative, concise subject (recommended Conventional Commits, e.g. `feat: add unfold progress slider`).
- PRs should include: purpose, key changes, manual verification steps, and screenshots/GIFs for UI updates.
- Link related issues when applicable and keep PR scope focused.

## Security & Configuration Tips
- Do not commit secrets; use environment variables for runtime configuration.
- Treat `node_modules/` and `.next/` as generated artifacts.
