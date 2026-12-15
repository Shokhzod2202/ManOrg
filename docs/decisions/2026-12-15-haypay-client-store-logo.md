# The store logo in the client bar (owner, 2026-12-15)

**Decision.** Inside a store (Scan, the store’s page, its chat, the basket and a receipt) the top bar’s circle is that store’s `logoUrl`, the signed address the API already returns. A root-relative logo gets the client base path; an absolute one is used as it is. When the store has no logo, the circle is the HayPay mark. Home, the stores list and the other tabs show the HayPay lockup. The store name wraps onto two lines and is not cut off.

**Why.** The bar was showing the wide lockup inside a store, and long names such as SHOHONA HALAL MART ended in an ellipsis.

**Where.** `apps/client-web` `AppBar`, `src/lib/base.ts` (`logoSrc`) and `src/lib/tabs.ts`.
