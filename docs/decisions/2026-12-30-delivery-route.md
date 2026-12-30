# The day's deliveries in the order to drive (owner, 2026-12-30)

**Decision.** The base version of "Delivery route planning" on the roadmap.

- **Delivery route** shows one delivery day on a small map: the stops with their numbers and the list
  under it with the expected time, pieces and address. It is in the distributor's menu for admins and
  staff, and linked from Orders.
- It opens on the earliest day that still has something to deliver, so it does not change at midnight.
  Other days are one tap away.
- The order is the shortest round from the distributor's own address and back, in straight lines. A
  round can be driven both ways: the way that fits the expected times wins. Delivered stops keep their
  number, so nothing moves while the driver is on the way.
- **Open in KakaoMap** hands the remaining stops over for real roads and traffic. KakaoMap takes five
  places on the way in one link, so a longer route becomes several links.
- **Arrange the stops** saves a person's own order; Use the shortest order brings the guess back. An
  order that comes later waits at the end, marked. Admins arrange any stop, a driver only the orders
  they drive. It is audited.
- When orders have drivers, each driver's stops are apart, and a driver opens on their own.
- Stores that have not set their address are listed under Not on the map.
- No prices on this page. The owner's assistant has `delivery_route` and `arrange_delivery_route`.
- The Map tab stays as it is (2026-12-20).

**Why.** The roadmap: "drivers plan routes by memory". Straight lines need no paid road service.

**Where.** `apps/api/src/deliveries/route-plan.ts`, `delivery-route.service.ts`, `GET` and `PUT
/orders/route`, `orders.route_position`, `apps/market-web/src/components/delivery-route.tsx`,
screenshots in `docs/delivery-route/`.
