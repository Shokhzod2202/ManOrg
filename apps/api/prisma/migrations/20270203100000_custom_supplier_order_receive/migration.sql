-- Decided 2026-12-13 (owner): a store takes an order from its own supplier into stock when the
-- goods arrive, with cost when priced. Purely additive: two new nullable columns and a CHECK.

ALTER TABLE "custom_supplier_orders" ADD COLUMN "received_at" TIMESTAMPTZ(3);

ALTER TABLE "custom_supplier_order_lines" ADD COLUMN "received_pieces" INTEGER;

ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_received_pieces_check" CHECK ("received_pieces" IS NULL OR "received_pieces" >= 0);
