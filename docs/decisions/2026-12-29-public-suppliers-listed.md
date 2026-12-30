# Every public supplier shows without searching (owner, 2026-12-29)

**Decision.** Find suppliers lists every public supplier at once under Find a distributor: distributors that chose to be listed, and Manual suppliers other stores share, in one list. Most products come first, then the most stores. Search only narrows the list. Each card shows its number of products and stores. For a shared Manual supplier, stores are the one that shares it and every store that added it, counted once each. The migration only adds the count, starting at 0. Copies made earlier are counted by `pnpm --filter @manorg/api supplier-stores:backfill` (`-- --dry-run` to look first), which the owner approves on its own; it only raises that number.

**Why.** Owner: "show every public distributor without searching public suppliers. Search is to find necessary one faster. But every public supplier should be visible as it is in that page as a list. Sort them by their product numbers and their connection (how many stores are subscribed)."

**Supersedes.** Part of 2026-12-22 (public Manual suppliers): they were found only by typing two letters or more, at most 20.

**Where.** `apps/market-web/src/components/public-suppliers.tsx`, `apps/api/src/market/public-suppliers.service.ts` (`byReach`), `catalog.service.ts` (`directory`), `custom_suppliers.added_count`.
