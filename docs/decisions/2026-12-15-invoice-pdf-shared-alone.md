# A shared invoice PDF is the file alone (owner, 2026-12-15)

**Decision.** On a phone, Download invoice and the order's Invoice and Pick list PDFs open the share
sheet with only the PDF: no title or text beside it.

**Why.** On iPhone, "Copy" in the share sheet copied the title (the file name) instead of the PDF;
with the file alone it copies the PDF, and Save to Files, Telegram and Mail still get the same file.

**Where.** `apps/market-web/src/components/invoices.tsx` (`saveFile`), `save-file.test.ts`
