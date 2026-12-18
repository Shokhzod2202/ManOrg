# South Korea mosques on the HayPay map (owner, 2026-12-18)

**Decision.** HayPay's Stores map and Near me → Mosques use the 217-place South Korea mosque list prepared by Grok Bot (branch `data/south-korea-mosques`; sources: Muslim Vegukin and Kakao Local). A mosque card shows name, address, phone, a website link when there is one, Instagram/Telegram, and directions. **No bank or donation details are shown for now**, and they are not shipped either: the public `mosques.json` keeps only the place fields, the bank account fields and the disclaimer were left out, and one mosque's note that held an account number was cut back to its prayer time. Kakao links were moved from `http://` to `https://`. A test fails if payment fields or account wording come back into the file.

**Why.** Account numbers that people send money to must be checked with each mosque first; two of the five in the dataset had weak sources. The owner will add them later after checking.

**Where.** `apps/client-web/public/mosques.json`, `apps/client-web/src/lib/halal-places.ts` (`website`), `apps/client-web/src/components/place-card.tsx` (Website link), `apps/client-web/src/lib/halal-places.test.ts`.
