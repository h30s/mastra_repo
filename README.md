# Minimal repro: parallel multi-suspend (default vs evented engine)

This reproduces the **shared workflow test** scenario `resumeParallelMulti` (see `workflows/_test-utils/src/domains/suspend-resume.ts`): a `.parallel()` block where **both** branches call `suspend()` on the first execution.

## Expected behavior

1. After **start**: run status is **`suspended`** (both branches waiting).
2. After **first** `resume()` (one step): status is still **`suspended`** (the other parallel branch not yet resumed).
3. After **second** `resume()`: status is **`success`** with  
   `multi-resume-step-1.result === 15` and `multi-resume-step-2.result === 30` (input `value: 10`, `+5` increment, `×3` multiplier).

If step 2 diverges (e.g. workflow completes too early or wrong status), that indicates an engine parity issue.

## Run locally (from Mastra monorepo)

This package uses `workspace:*` for `@mastra/core` (see root `pnpm-workspace.yaml`).

```bash
# From repository root
pnpm install
pnpm build:core
pnpm --filter mastra-repro-evented-parallel-multi-suspend repro:evented
pnpm --filter mastra-repro-evented-parallel-multi-suspend repro:default
```

Compare console output: **`repro:default`** vs **`repro:evented`**.

You may see `Error closing stream: ... Controller is already closed` on the **first** `resume()` (both engines in this scenario). The script still completes with `[OK]` if final numbers match; that log is separate stream-lifecycle noise, not a failed assertion.

### What “good” looks like

- After step 1: `"status": "suspended"` and only one branch left under `suspended`.
- After step 2: `"status": "success"` and `result` with `15` and `30`.

## Publish as a standalone GitHub repo

1. Copy this folder to a new repository (or subtree push only `repro/evented-parallel-multi-suspend`).
2. In `package.json`, replace `"@mastra/core": "workspace:*"` with a published version, for example:

   ```json
   "@mastra/core": "^1.26.0"
   ```

3. Remove the `catalog:` entries for `zod`, `tsx`, and `typescript` and pin versions, e.g.:

   ```json
   "dependencies": {
     "@mastra/core": "^1.26.0",
     "zod": "^3.24.0"
   },
   "devDependencies": {
     "tsx": "^4.19.0",
     "typescript": "^5.9.0"
   }
   ```

4. `npm install` or `pnpm install`, then `npx tsx src/repro.ts --engine=evented` (and `--engine=default`).

5. Put the **public repo URL** in the GitHub issue field **Link to Minimal Reproducible Example**, e.g.  
   `https://github.com/<your-username>/mastra-repro-evented-parallel-multi-suspend`

## Environment

- Node.js 22+ (see Mastra [DEVELOPMENT.md](https://github.com/mastra-ai/mastra/blob/main/DEVELOPMENT.md))
- No API keys (workflow steps are pure suspend/resume logic)
