# Bakery app: Connect ChatGPT or Claude (MCP connector) (owner, 2026-12-25)

**Decision.** The Bakery (Producer) app's Organization page now shows the owner a "Connect ChatGPT or Claude" card, as the store and distributor apps do. The card shows the MCP connector URL with Copy, the steps for Claude and ChatGPT, and a link to the step-by-step guide. Connected apps appear under "API keys for bots", marked "Connected app", with Revoke.

**Why.** The MCP server and "Sign in with HAYDAR" already served bakeries:

- the consent screen lists every business the person owns;
- a bakery gets the seller tools: orders, deliveries, products, promotions, finance and catalog link.

Only the Bakery app had no place to find the URL.

**Where.**

- **Screens:** `apps/web/src/components/settings-parts.tsx` (`ConnectAi`, plus connected apps in `AgentKeys`) and `apps/web/src/app/app/organization/page.tsx`.
- **Address:** the card shows `https://haydar.store/mcp`, the owner's choice. On 2026-12-25 it answered live: `/mcp` asks for sign-in, `/.well-known/oauth-protected-resource` and `/connect-ai` return 200. `store.haydar.store` returns 404 for all three.
- **Test:** `apps/api/test/api/mcp.test.ts`, "a bakery connects too".
