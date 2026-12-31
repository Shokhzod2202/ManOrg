# Connect ChatGPT or Claude to HAYDAR

Give your AI assistant access to your business (products, stock, orders, deliveries, suppliers and reports) by pasting one URL. You choose what it may do, it can never delete anything, and you can remove it at any time.

**Connector URL:** `https://haydar.store/mcp`

> Only the business's **owner** can connect an AI app. Menu names in ChatGPT and Claude change from time to time; if a step looks different, look for "Connectors" or "Custom connector" in Settings.

## Claude (claude.ai or the Claude app)

1. Open **Settings → Connectors** and choose **Add custom connector**.
   `[Screenshot: Claude Settings → Connectors → Add custom connector]`
2. Name it `HAYDAR` and paste `https://haydar.store/mcp` as the URL. Leave the advanced OAuth fields empty. Click **Add**.
   `[Screenshot: the Add custom connector form with the URL filled in]`
3. Click **Connect**. A HAYDAR page opens: sign in, then pick the business, **Read** or **Read and write**, and the areas. Click **Allow**.
   `[Screenshot: the HAYDAR consent screen]`
4. In a chat, turn on the HAYDAR connector from the tools menu, then ask, for example, "What stock expires this week?".
   `[Screenshot: a Claude chat using the HAYDAR tools]`

## ChatGPT

1. Open **Settings → Apps & Connectors**. Under **Advanced settings**, turn on **Developer mode** (needed for custom connectors on most plans).
   `[Screenshot: ChatGPT Settings → Apps & Connectors → Advanced settings]`
2. Choose **Create**. Name it `HAYDAR`, paste `https://haydar.store/mcp` as the MCP server URL, and choose **OAuth** for authentication. Confirm that you trust the app, then **Create**.
   `[Screenshot: the New connector form with the URL filled in]`
3. A HAYDAR page opens: sign in, then pick the business, **Read** or **Read and write**, and the areas. Click **Allow**.
   `[Screenshot: the HAYDAR consent screen]`
4. In a new chat, add HAYDAR from the **+** menu (Developer mode), then ask your question.
   `[Screenshot: a ChatGPT chat using the HAYDAR tools]`

## What the levels mean

| Level              | It can                                                                                                                                                                                                                                         | It cannot             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| **Read**           | See and search products (by name or barcode), stock and expiry, orders, deliveries, suppliers, money summary and expenses                                                                                                                      | Change anything       |
| **Read and write** | All of Read, plus create and edit products, receive stock and record sales or write-offs (also past days), move sales to their real date, correct stock, place orders and ask for order changes, confirm orders or deliveries, record expenses | Delete anything, ever |

**Areas** narrow it further: for example only _Stock_, or only _Products, prices and suppliers_. The usual permission rules of your business still apply on top.

## Bringing sales in from a POS or back office

There is no link to the POS yet. An owner can bring in the POS's sales file at **More → Sales reports → Bring in a sales file**, or an assistant can copy sales across, including old days. A connection with **Read and write** (and an owner or admin behind it) can:

- **check_pos_sales** says which product each item in the export is, and which days are in already. It changes nothing.
- **record_stock_out** with `sold_at` (`2026-12-01`, or `2026-12-01 14:30` in the store's time) so each sale counts on the day and hour it happened. Give each line a `product_id`, `barcode` or `product_code`. A day with no time counts on that day but not in the by-hour report.
- Send an `import_key` per batch, e.g. `pos-2026-12-01`. Sending the same batch twice records it once.
- **list_sale_entries** shows what was recorded on a day, one entry per stock-out or import.
- **move_sales_to_date** moves entries (or single movements) recorded on the wrong day to the day they happened. Stock does not change, nothing is deleted, and each move is in the audit log with its reason.
- **sales_report** answers by hour, day, month or product, for any dates; the store app shows the same under **More → Sales reports**.

Example: "These 10 days of sales all show on today. Move each day's entries to its real date." The assistant lists today's entries, matches each to its day and moves it.

## Asking how the stock stands

**stock_status** answers "what is my stock worth?", "what is running out?" and "what should I order?": the worth at cost and at shelf price (owners and admins), items out, running out or not selling, and an order list for 1 to 90 days (`only: to_order` lists just that). Example: "What should I order for the next two weeks?"

## Watching and removing a connection

- **HAYDAR → AI assistant keys → Connected apps** lists each connection with its level, areas and when it was last used. **Revoke** stops it at once; the app has to connect again.
- Every action the AI takes is written to the audit log under the connection's name, on your behalf.
- Each connection is limited to a number of requests a minute, so a runaway assistant cannot flood your business.

## Bakeries

A bakery connects the same way. In the Bakery app, open **Organization management → Connect ChatGPT or Claude** (owners only) for the URL. On the sign-in page, tick the bakery. Its assistant gets the seller tools: orders, deliveries, products, promotions, finance and the catalog link. Connected apps are listed under **API keys for bots**, with Revoke.

## Using an API key instead

Assistants that cannot sign in can use an API key: on **AI assistant keys**, create a key (Read, or Read and write), and give the assistant the URL `https://haydar.store/mcp` with the header `Authorization: Bearer <your key>`. The same rules apply.

## For administrators

- `/mcp` (Streamable HTTP, JSON answers, no sessions) and `/.well-known/oauth-*` on haydar.store are forwarded by the store app's server (`apps/market-web/next.config.ts`) to the API at `/api/v1/mcp` and `/api/v1/.well-known/*`. If a web server such as nginx sits in front, it needs no change as long as it forwards everything to the store app; to skip the store app, send `location = /mcp` to `http://api:3001/api/v1/mcp` and `location /.well-known/` to `http://api:3001/api/v1/.well-known/`.
- Set `MCP_PUBLIC_URL=https://haydar.store` on the API so the sign-in metadata never depends on forwarded headers.
- The database change is additive (`20261224100000_mcp_connections`); deploy with `prisma migrate deploy`.
