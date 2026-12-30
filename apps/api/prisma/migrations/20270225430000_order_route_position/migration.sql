-- Decided 2026-12-30: where the order comes in the day's delivery route, when a person put the
-- stops in their own order. Empty: the shortest order.
ALTER TABLE "orders" ADD COLUMN "route_position" INTEGER;
