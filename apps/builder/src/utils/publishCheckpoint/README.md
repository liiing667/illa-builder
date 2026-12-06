# Application publish checkpoint and public cache invalidation

This module implements the framework-independent transaction boundary for the
“应用发布检查点与公开缓存失效” workflow.

## Invariants

1. A publish confirmation freezes the **last saved/synchronized application
   snapshot** as an immutable `PublishCheckpoint`.
2. Live editor changes supplied as `PendingEditorChange[]` are recorded as
   excluded audit data and never copied into the frozen snapshot or published
   action list.
3. The public version is `basePublicVersion + 1` and is committed only after
   the build receipt reports success.
4. A failed build records a failed attempt but does not advance
   `PublicVersionStore` and does not purge the public cache.
5. A successful commit purges the canonical public page key and the
   `app:<appId>` / `public-app:<appId>` cache tags before the publish result is
   returned. The next isolated browser read misses the stale cache and renders
   the committed version.

## Files

- `types.ts` — checkpoint, receipt, release, cache, and browser observation
  contracts.
- `index.ts` — fingerprinting, deep freezing, version ledger, cache gateway,
  isolated browser context, and `publishAppWithCheckpoint` orchestration.
- `publicCache.ts` — deterministic key/tag cache used by the local flow and as
  the contract for CDN/edge invalidation.
- `pageRenderer.ts` — dependency-free public HTML renderer and marker parser.
- `publishCheckpointClient.ts` — maps the Illa editor Redux action/component
  slices into a saved `AppCanvasSnapshot`.
- `__tests__/publishCheckpoint.test.mjs` — Node built-in test runner coverage.

## Verification commands

```bash
npm run test:publish-checkpoint
npm run flow:publish-checkpoint
```

The end-to-end flow writes its evidence under
`artifacts/app-publish-checkpoint-cache-invalidation/`.
