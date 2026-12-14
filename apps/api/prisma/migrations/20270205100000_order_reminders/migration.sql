-- Decided 2026-12-14 (owner): a distributor sets several order reminders, like calendar alerts,
-- each a number of days before the delivery day (or on the last day to order) and a time.
-- Purely additive: two new nullable JSONB columns. The old "time" column stays and keeps working;
-- an empty "reminders" means the one reminder on the last day to order at "time", as before.

ALTER TABLE "order_prompt_settings" ADD COLUMN "reminders" JSONB;
ALTER TABLE "order_prompt_settings" ADD CONSTRAINT "order_prompt_settings_reminders_check" CHECK ("reminders" IS NULL OR jsonb_typeof("reminders") = 'array');

-- Which reminders a store already got, by delivery day, so each is sent once.
ALTER TABLE "contractor_links" ADD COLUMN "order_reminders_sent" JSONB;
