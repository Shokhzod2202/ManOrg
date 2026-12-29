# A Manual supplier's items show a price per piece and per box, and can be ordered by either (owner, 2026-12-29)

**Decision.** Issue 163. An item sold by the box shows two prices on the Order page: per box and per
piece. The piece price can be saved on the item; when it is not, it is the box price divided by the
pieces in the box. In the item's form, "Sold by" has Box, Piece, and Box or piece. An item sold as
Box or piece has a switch on its Order card and in Scan's Order sheet. Switching keeps the same
goods: 2 boxes of 12 become 24 pieces, and 13 pieces become 2 boxes.
An order line is boxes or pieces and keeps that unit's price, so totals, the invoice, the order link,
receiving and the stock cost use the right one. An item is on an order once. When Scan adds pieces to
boxes already waiting, or the other way round, the line becomes pieces.
The existing price and unit mean what they did, and items already saved are sold as before. When a
line changes between boxes and pieces, the price the supplier had answered for it is dropped, because
it was for the other unit.

**Why.** The owner: "The price per item is not shown for each product. I wanted it to be shown price
per product and price per box. If both by pc or by bx is possible, do so."

**Where.** `custom_supplier_items.piece_price`, `also_by_piece`, `custom-item-units.ts`,
`custom-suppliers.service.ts`, `custom-supplier-orders.service.ts`, `order-drafts.schemas.ts`,
`product-offers.service.ts`, `lib/own-items.ts`, `product-card.tsx`, `scan-order.tsx`,
`suppliers/own/[id]/`.
