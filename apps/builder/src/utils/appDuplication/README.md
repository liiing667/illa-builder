# App duplication as one trackable instantiation

Duplicating an app used to call the server-side `/apps/:id/duplication`
endpoint, which shared team-level resources between the source app and the
copy. Renaming or deleting a resource on either side therefore broke the
other side, and the success response could not tell whether every page,
action and resource had actually been created.

The modules in this folder replace that flow with an explicit, observable
instantiation pipeline.

## Pipeline

1. **Plan** (`planInstantiation.ts`, pure / side-effect free)
   - Enumerates every action of the source app.
   - Groups actions by the team resource / AI agent they reference.
   - Marks virtual actions (`globalData`, `transformer`, `illadrive`) as
     passthrough because they are app-owned or built-in.
   - Produces deterministic, collision-free names for copied resources.
2. **Instantiate** (`instantiateApp.ts`)
   - Creates the new app identity with the full page/DSL tree first.
   - Creates one independent copy of every referenced resource and AI
     agent, building a `sourceID -> newID` identity mapping.
   - Rewrites every action's `resourceID` to the copied identity and
     creates the actions inside the new app.
   - Emits an `AppInstantiationStep` for every operation through
     `onStepChange`, so callers can render progress and persist the
     receipt.
3. **Rollback**
   - Any failure throws an `AppInstantiationError` carrying the full
     `AppInstantiationReport`.
   - Compensating deletes remove already-created actions, resources/agents
     and finally the half-built app, so a partially copied app is never
     observable.

## Guarantees

- The new app identity owns every page, action and resource it references.
- The source app is never mutated, so its existing share links
  (`/:teamIdentifier/deploy/app/:appId/...`) keep resolving.
- The returned report distinguishes app/resource/agent/action steps and
  records rollback outcomes instead of returning a bare success boolean.

## Tests

The `__tests__` folder contains dependency-free Node tests for the pure
planner and for the orchestrator (using injected gateway fakes):

```bash
node --experimental-strip-types \
  --loader ./__tests__/tsResolver.mjs \
  __tests__/planInstantiation.test.ts
node --experimental-strip-types \
  --loader ./__tests__/tsResolver.mjs \
  __tests__/instantiateApp.test.ts
```

The Playwright suite `apps/playwright/tests/appDuplication.test.ts`
exercises the end-to-end contract against a running environment: duplicate
from the editor, open the copy, run one of its actions, verify from the
resource dependencies that references point at distinct resources, and
confirm the source app/share link still resolves after deleting the source
resource.
