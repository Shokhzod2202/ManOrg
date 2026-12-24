# Manual supplier orders posted to a Telegram group (owner, 2026-12-22)

**Decision.** A store connects a Telegram group, or one topic of a group, that it shares with one of
its Manual suppliers. The store bot (@Haydar_store_bot) then posts the store's orders for that
supplier there: a new order, a changed order and a cancelled one. Each post lists the items and
quantities, the pickup day and the note, and has an "Open the order" button. The button opens the
order link, where the supplier marks what is missing and their prices. Connecting uses a one-time
code (one hour, only its hash is stored), as for distributors' groups. The supplier, or the store,
adds the store bot to the group and sends the code there. A supplier can have more than one
connected chat. Disconnecting stops posting at once and keeps the row. Store admins only
(`market.customSuppliers.manage`); every code, connect and disconnect is audited.

**Why.** The owner asked: "I as a store connect a group chat with our supplier to automate the
ordering. It should send the order list there." Many small suppliers take orders only in Telegram.
Posts are queued in `telegram_chat_posts` inside the order's own transaction and sent by the
existing telegram-send job. A failing Telegram never blocks placing an order. A removed bot or a
group that became a supergroup is handled as for other group posts.

**Where.** Migration `20270222110000_manual_supplier_telegram` (adds `custom_supplier_id` to
`telegram_chat_links` and `telegram_chat_codes`). `apps/api/src/telegram/supplier-order-posts.ts`,
`supplier-chats.controller.ts`, `telegram-groups.service.ts` (`supplierChats`,
`createSupplierCode`, `disconnectSupplierChat`, `connect`).
`apps/api/src/market/custom-supplier-orders.service.ts` (`place`, `update`).
`apps/market-web/src/components/supplier-telegram.tsx` on the Manual supplier page. Tests:
`apps/api/test/api/market/supplier-telegram.test.ts`, `apps/market-web/e2e/supplier-telegram.pw.ts`.
