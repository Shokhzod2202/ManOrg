/**
 * Decided 2026-12-10 (owner): ready prompts for the person's own AI assistant, one per screen
 * where an assistant can do the long part of the job. Each names only tools the HAYDAR connector
 * really has, with their real inputs, and says what to hand back when the assistant is not
 * connected. Written in English; the card adds "Answer me in <language>".
 */

/** Products → Upload pictures. Checked against the upload: JPEG/PNG/WebP up to 5 MB each. */
export const PICTURES_PROMPT = `Attached is a supplier product-catalog PDF. Make one product picture per product for my store app.

1. Take each product photo out of the PDF and match it to its product code by its position on the page (the code printed under or next to the photo). If a product has no product code, use its barcode instead.
2. Skip decoration graphics: "SALE" stamps, "FROZEN PRODUCT" badges, logos and other icons that are not product photos.
3. Remove any transparency and put the product on a pure white background (#FFFFFF). Do not crop off, stretch or redraw any part of the product.
4. Make each picture square, 800 × 800 px, with the product centred and its longer side filling about 88% of the picture (about 704 px), with white margins around it.
5. Save each picture as JPEG, quality 90, under 5 MB. Name it with the product code only, e.g. 10011.jpg; use the barcode only when the product has no code, e.g. 8801234567890.jpg. No spaces, words or extra numbers in the name.
6. Check every product code in the PDF: each product has exactly one picture, no picture is used for two products, and no code is guessed or made up. List the products you could not find a photo for.
7. Make one contact sheet image showing every picture with its file name under it, so I can check them at a glance.
8. Put all pictures in one ZIP file, at the top level (no folders), and give it to me. I upload the ZIP in Products → Upload pictures, which matches each file to its product by the name.

If you are connected to HAYDAR, first call list_products to get my product codes and barcodes and use them to check every file name. The connector cannot upload pictures, so always hand me the ZIP.`;

/** Products → new products from a supplier's price list. */
export const PRODUCTS_PROMPT = `Attached is a supplier's price list or catalog (PDF, photo or spreadsheet). Add its products to my store's product list in HAYDAR.

1. Call whoami, then list_products, so you know what I already have. Never add a product twice: a product counts as the same when its product code or one of its barcodes matches.
2. For each new product call create_product with: name (as printed, in the original language), product_code (the supplier's code, if printed), barcodes (only real 8 to 14 digit barcodes from the list), price (my selling price in won, whole number, only if the list gives one), pack_quantity and pack_unit (g, kg, pc, L or mL, e.g. 500 and g for "500g"), and expiry_date (YYYY-MM-DD) only if the list prints one.
3. When the list shows a sale or discount price, call set_product_sale for that product with sale_price (won, below the regular price) and until (the last sale day, YYYY-MM-DD) if the list gives one. Tools refuse fields they do not have; never report a change a tool refused.
4. Do not guess prices or barcodes. Leave a field out when the list does not show it.
5. Add at most 50 products, then show me what you added and what you skipped (with the reason) before going on.

If you are not connected to HAYDAR, give me a table with the columns name, product code, barcode, price, sale price, sale until, expiry date, pack quantity, pack unit instead.`;

/** Reports → bring POS sales in. */
export const SALES_PROMPT = `Attached is a sales export from my POS (back office). Record these sales in HAYDAR on the days and hours they really happened.

1. Call whoami, then check_pos_sales with the items (barcode, code or name, as the export has them) and the days. It tells you which product each item is and what is in already. List the items it cannot match and leave them out; never guess. Leave today out until it is over.
2. Call record_stock_out with kind "sale" and, for each line: the product (barcode, product_code or product_id), quantity in items, and unit_price as charged in won.
3. Give sold_at for when the sale happened: "YYYY-MM-DD HH:MM" in Seoul time when the export has the hour, or just YYYY-MM-DD for a daily total.
4. Give one import_key per day of sales, e.g. "pos-2026-12-01". Sending the same key again does nothing, so a repeat never counts sales twice. For a day that is partly in, record only the products it does not have yet, with "pos-2026-12-01-N" where N is its parts + 1. Send at most 250 lines per call.
5. When done, tell me the totals per day you recorded, so I can compare them with the POS.

If sales went in on the wrong day before, find them with list_sale_entries and move them with move_sales_to_date (with a reason). Never record the same day twice under different keys.`;

/** Stock → first count and what to order. */
export const STOCK_PROMPT = `Help me with my store's stock in HAYDAR.

A. Starting stock (attached: my shelf count as a list, spreadsheet or photos)
1. Call whoami and list_products. Match each counted item by barcode, then product code, then exact name; list the ones you cannot match.
2. Call stock_levels to see what HAYDAR has now.
3. For each counted amount ("we have N", or a number on the shelf count), call count_stock with that quantity. It sets the stock to exactly that number. Leave expires_on out when the number is the whole amount on hand at the location, every batch together: a lower count is taken from the soonest expiry first (undated stock last) and no batch goes below 0; a higher count adds the extra to the batch with no expiry date. Pass expires_on as YYYY-MM-DD only to set that one batch and leave the others. Pass expires_on null only to set the batch that has no expiry date and leave the dated batches. Call receive_stock only when goods arrived (a delivery coming in), never for a count.
4. Show me the list of changes before you make them, and wait for my OK.

B. What to order
1. Call stock_status with only "to_order" (cover 14 days unless I say otherwise).
2. Call suggested_orders with the same cover. It gives the orders by supplier, less what is already coming, and the items no supplier sells. Show each line with how many are left and the suggested quantity, in boxes when it is sold by the box.
3. After my OK, put them on my truck: call truck_orders first, then save_truck_order once per supplier with the lines already there plus the new ones. I check and place them in the app.

C. Near expiry
1. Call expiring_stock. Leave days out to use this store's window (default 7). It lists lots inside that window and lots already expired, soonest first, with daysLeft (negative when expired).
2. To write one lot off, call record_stock_out with kind waste, a reason, and that line's lot_id and quantity. Leaving lot_id out takes the soonest expiry first and lots with no expiry date last.
3. Some lots carry a suggested price cut (markdown: leftOver, percent, salePrice, until). Show each with today's price beside it, and say when belowCost is true. A sale covers every batch of that product, not only this one. Only after my OK, call set_product_sale with product_id, sale_price and until.
4. Show me the list, the write-offs and the price cuts, and wait for my OK.

D. How the stock changes
1. Call stock_history with days 30 (or the days I name) for the whole store, and with product_id for one product. It gives the units in stock at the end of each day, and what was stocked in, sold and otherwise changed.
2. Together with stock_status, tell me what will run out first, what stands still, and what is worth the most.`;

/** Shelves → from a list or photos of the shelves (decided 2026-12-30). */
export const SHELVES_PROMPT = `Attached is what stands on my store's shelves: a list, or one photo per shelf. Record it in HAYDAR.

1. Call whoami, then shelves. If "on" is false, tell me to turn on shelf locations (More, Shelves) and stop.
2. Shelf names are one or two letters and a number, like A1 or B12. Ask me for the name of any shelf I did not name.
3. Match each product by barcode, then product code, then name. List the ones you cannot match or cannot read; never guess.
4. Show me each shelf with its products, and which ones move from another shelf, and wait for my OK.
5. Then call put_on_shelf once per shelf with shelf and product_ids (at most 200 per call).

If you are not connected to HAYDAR, give me the list as a table (shelf, product, barcode) instead.`;

/** Expenses → from receipts. */
export const EXPENSES_PROMPT = `Attached are photos of receipts and bills. Record each one as an expense in HAYDAR.

1. Call whoami first, then expenses_report for this month so you do not record a receipt twice.
2. For each receipt call record_expense with: spent_on (the date on the receipt, YYYY-MM-DD), amount (the total paid in won, whole number), category (one short word such as Rent, Utilities, Supplies, Repairs, Transport, Food), paid_to (the shop or company name) and description (what was bought, short).
3. Do not guess an amount or date you cannot read; list those receipts for me instead.
4. When done, show me a table of what you recorded with the total.

If you are not connected to HAYDAR, give me that table (date, category, amount, paid to, description) instead.`;

/** New order → from a written list. */
export const ORDER_PROMPT = `Attached is my order list (a note, a photo or a message). Place it as an order in HAYDAR.

1. Call whoami, then list_suppliers to find the supplier I name (ask me if I did not name one).
2. Call supplier_catalog with that supplier_id and match each line by product code, barcode or name. Ask me about any line you cannot match or that matches more than one product.
3. Quantities are in items (not boxes) unless the list says boxes; then multiply by the box size shown in the catalog.
4. Show me the order (product, quantity, price) and the delivery date, and wait for my OK.
5. Then call place_order with supplier_id, delivery_date (YYYY-MM-DD) and the lines (product_id and quantity).`;

/** Decided 2027-01-01 (owner): Suppliers → Compare prices. */
export const COMPARE_PRICES_PROMPT = `Compare my suppliers' prices in HAYDAR and tell me where to buy.

1. Call whoami, then compare_supplier_prices with limit 200. It lists products that two or more of my suppliers sell, at my own prices. Compare pricePerPiece, not unitPrice: a box holds many pieces.
2. Show me a table, the largest payMore first: product, where I ordered it last and that price, the cheapest supplier and its price, and the difference per piece. Leave out products where payMore is 0. If total is larger than the number you got, say so.
3. Then suggest which supplier to buy each product from. Do not suggest splitting an order over many suppliers for a few won: say when the saving is too small to be worth it.
4. Do not order anything unless I ask. Then use list_suppliers, supplier_catalog and place_order, show me the order first and wait for my OK. A Manual supplier's order is placed in the app: tell me what to pick there.
5. If you are not connected to HAYDAR, tell me so and ask me for the suppliers' price lists instead. Do not guess a price.

Answer in my language.`;

/** Decided 2026-12-29 (issue 166): a Manual supplier's page → Categories. */
export const manualSupplierCategoriesPrompt = (
  supplier: string,
) => `Sort the items of my Manual supplier "${supplier}" into that supplier's own categories in HAYDAR. If I attach the supplier's catalog, or give you its website, use the categories it has there.

1. Call whoami, then list_manual_suppliers to find the supplier's id, then manual_supplier_items with it. You get its categories and every item with its id, name, barcode and category.
2. Suggest short category names (at most 60 letters each, such as Drinks or Grocery) and put each item in one of them by its name or barcode. Leave an item out when you are not sure; it stays under Other. Never guess.
3. Show me the categories with how many items each gets, and the items you left out, and wait for my OK.
4. For each category that is not there yet call add_manual_supplier_category with supplier_id and name; the answer has its id. Then call sort_manual_supplier_items once per category with supplier_id, category_id and item_ids (at most 1000 ids per call).
5. Call manual_supplier_items again and tell me how many items are in each category and in Other.

These categories are only for this supplier. Do not change my store's own product categories.

If you are not connected to HAYDAR, give me a table with the columns category and item name instead.`;

/** Decided 2026-12-30 (owner, issue 209): a Manual supplier's page → Add an item. */
export const manualSupplierImportPrompt = (
  supplier: string,
) => `Attached is the price list or catalog of my Manual supplier "${supplier}" (a file, photos, or its website). Put it on that supplier's list in HAYDAR.

1. Call whoami, then list_manual_suppliers to find the supplier's id, then manual_supplier_items with it. You get what is on its list already.
2. Read every item from the price list: the name as the supplier writes it, the barcode, the supplier's own product code, the category, how many pieces are in a box, and the price in won for one box or one piece. Leave out what the list does not say. Never guess a barcode or a price.
3. Show me a table with name, barcode, product code, category, unit (box or piece), pieces in a box and price, and wait for my OK.
4. Call import_manual_supplier_items with supplier_id and items, at most 200 items per call: name, barcodes (a list), product_code, category, unit (box or piece), units_per_box, price (for one unit) and, when it is sold both ways, also_by_piece true and piece_price. An item that is there already, by barcode, product code or name, is updated, so sending the same list again is safe.
5. Tell me how many items were added, updated and unchanged, and which rows were refused and why.

This list is apart from what my store sells. Do not call create_product for these items: the ones I already sell are linked by their barcode by themselves.

If you are not connected to HAYDAR, give me the table of step 3 instead.`;

/**
 * Decided 2026-12-29 (owner, issue 167): Tax invoices. The owner logs every payment and files the
 * Hometax invoices at the end of the tax period; an assistant can do both from the exports.
 */
export const taxInvoicesPrompt = (
  from: string,
  to: string,
) => `Attached are my Hometax tax invoices (the purchase list as a spreadsheet, or the invoices as PDF or photos), my bank statement, or both. Bring them into HAYDAR for ${from} to ${to} and show me what is missing.

1. Call whoami, then tax_invoices with from ${from} and to ${to}. You get every supplier with its supplier_kind and supplier_id, what I paid it and the invoices filed already.
2. Tax invoices: match each one to a supplier by its business name. manual_supplier_details shows a Manual supplier's business number (사업자등록번호), which is the safest match. Never guess; list the ones you cannot match and leave them out.
3. Bank statement: these are payments to my Manual suppliers only (supplier_kind "manual"). Call manual_supplier_payments for the supplier and those days first, and leave out every payment that is there already. When it says startedOn is null, I have to set the starting balance on that supplier's Finance tab first; tell me and leave its payments out. Payments to connected suppliers (supplier_kind "connected") are not logged with these tools; list them for me.
4. Show me two tables, invoices to file (supplier, date, supply amount, VAT, approval number) and payments to log (supplier, date, amount, method), and wait for my OK.
5. Call add_tax_invoice once per invoice with supplier_kind, supplier_id, issued_on, supply_amount (공급가액), vat (세액, 0 for a VAT-free 계산서) and approval_number (승인번호, 24 letters and digits). One filed before is refused as ALREADY_FILED; that is fine, go on.
6. Call log_manual_supplier_payment once per payment with supplier_id, amount, paid_on, method (transfer, cash, card or other) and payment_key: your own key for that payment, such as bank-2026-12-03-458000-1. When you send a payment again, use the same key, so it is never logged twice.
7. Call tax_invoices again and tell me, per supplier, what I paid, what was invoiced and the difference, and whom to ask for an invoice.

The connector cannot upload files; I attach the PDFs in the app under Tax invoices. An invoice without an approval number I add in the app too.

If you are not connected to HAYDAR, give me the two tables of step 4 instead.`;

/** Decided 2026-12-29 (owner, issue 167): a Manual supplier's Documents tab. */
export const supplierDetailsPrompt = (
  supplier: string,
) => `Attached is the business registration (사업자등록증), a business card or an invoice of my Manual supplier "${supplier}". Fill in its business details in HAYDAR.

1. Call whoami, then list_manual_suppliers to find the supplier's id, then manual_supplier_details with it. You get what is saved now, and its version.
2. Read from the attachment: business number (사업자등록번호), representative (대표자), address, phone, and the email for tax invoices. Leave out what it does not show; never guess.
3. Show me the old and the new value of each, and wait for my OK.
4. Call set_manual_supplier_details with supplier_id, version and only the fields that change: business_number, representative, address, phone, invoice_email.
5. Tell me which documents are kept for this supplier and which end soon or are over (validUntil).

The connector cannot upload files; I add the document itself in the app under Documents.

If you are not connected to HAYDAR, give me the details as a list instead.`;
