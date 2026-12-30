# A stock change sent twice is counted once (owner, 2026-12-29)

**Decision.** Stock in, Sold, Write off and Log Count take an optional `Idempotency-Key`. The same key
from the same person in the same organization is done once; the second time gets the first answer. The
key is saved in the change's own transaction, so a change that failed can be tried again with it. A
key used for a different change is refused (409). Without a key everything works as before, so the
website is not changed.

**Why.** The approved plan for the native apps has these four sent later, once each, when a phone has
no signal in the shop. A phone cannot know whether a try that broke off arrived, so it sends again.

**Where.** `src/common/once.ts`, `inventory.controller.ts`, `inventory.service.ts`, table
`request_keys` (new; a person's app may add rows and write their answer, never change or delete them).
