# South Korea Mosques Dataset (for ManOrg / HayPay Map)

Collected and verified on **2026-12-18** for integration into ManOrg's HayPay map (`apps/client-web/public/mosques.json`).

## Summary Statistics

- **Total locations:** **217** (194 mosques/Islamic centers, 23 prayer rooms/namozxona)
- **Verified coordinates:** **217 / 217** (reverse-geocoded & verified against Kakao Local REST API)
- **With phone numbers:** 79
- **With verified official donation bank accounts:** **5** (plus 1 additional official account for Islamic Education & Cultural Center of Korea / Incheon Yeonsu Masjid Project attached to Seoul Central Mosque complex)

### Source Breakdown
- **Muslim Vegukin (`@muslim_vegukin_bot`):** 205 locations (65 cross-matched & enriched with Kakao Local, 140 Muslim Vegukin only; 1 exact duplicate removed)
- **Kakao Local API (new additions not in Muslim Vegukin):** 12 locations (including Daegu Buk-gu Islamic Mosque, Jeju Islamic Center, Seogwipo Pyoseon Mosque, Gimhae Uzbek Center, Bucheon Islamic Masjid, Paju Gwangtan Mosque, etc.; 2 duplicate buildings removed)

## Regional Breakdown

| Province / Metropolitan City | Count |
| --- | ---: |
| Gyeonggi-do | 62 |
| Gyeongsangnam-do | 28 |
| Gyeongsangbuk-do | 21 |
| Incheon | 14 |
| Chungcheongnam-do | 13 |
| Daegu | 10 |
| Gwangju | 10 |
| Busan | 9 |
| Jeonbuk-do | 9 |
| Seoul | 9 |
| Chungcheongbuk-do | 8 |
| Gangwon-do | 8 |
| Daejeon | 5 |
| Ulsan | 5 |
| Jeju-do | 4 |
| Sejong | 2 |

## Verified Official Donation Bank Accounts

Only officially published bank accounts from verified public sources (official mosque websites, official KMF YouTube/Instagram, or official Muslim Vegukin listing) are included. Unverified personal accounts were strictly excluded.

| Mosque | Bank | Account Number | Account Holder | Source |
| --- | --- | --- | --- | --- |
| Busan Al-Fatah Mosque (한국이슬람교 부산성원) | 부산은행 (BNK Busan Bank) | `112-01-0048-20-7` | (재)한국이슬람교 | https://www.instagram.com/masjid_busan/p/DU2fTcyD9m3/ |
| Fatima Masjid | KB국민은행 (KB Kookmin Bank) | `026401-04-251283` | (재)한국이슬람교 | https://vegukin-api.duckdns.org/api/place/880 |
| Jeju Central Masjid (제주중앙마스지드) | 농협은행 (NH NongHyup Bank) | `317-0031-1483-91` | 제주중앙마스지드 | https://jejucentralmasjid.kr/donate |
| Masjid Al-Falah Seoul (알팔라이슬람사원) | 우리은행 (Woori Bank) | `1005-104-852855` | WONCARE | https://www.instagram.com/p/DV213H0EyQo/ |
| Seoul Central Mosque (서울중앙성원) | IBK기업은행 (Industrial Bank of Korea (IBK)) | `056-076679-01-025` | (재)한국이슬람교 | https://www.youtube.com/watch?v=ZYnB9FIU5v8 |

> **Additional official account (Seoul Central Mosque complex / Incheon Yeonsu Masjid & Madrasa Project):**
> NH NongHyup Bank (`농협은행`) `301-0104-3009-91` — Holder: `(사)한국이슬람교육문화원` (Islamic Education and Cultural Center of Korea, SWIFT: `NACFKRSE`), Source: `https://www.islamkorea.co.kr/support/`

## Files in This Folder

1. **`mosques-dataset.json`** — Full rich dataset with all metadata, Korean road & jibun addresses, English region/district, verified coordinates, contact links, notes, verified donation bank accounts, and multi-language disclaimers (`en`, `ko`, `uz`, `ru`).
2. **`mosques-haypay.json`** — Drop-in ready for `apps/client-web/public/mosques.json` matching `HalalPlaces` / `HalalPlace` in `apps/client-web/src/lib/halal-places.ts`.
3. **`README.md`** — This handoff guide.

## Notes for Claude Code (ManOrg Integration)

- `apps/client-web/src/lib/halal-places.ts` already defines `loadMosques()` reading `public/mosques.json` with `{ source, updated, places: HalalPlace[] }`.
- `mosques-haypay.json` is immediately compatible with the existing `HalalPlace` interface (`id`, `kind: "mosque"`, `name`, `lat`, `lng`, `address`, `phone`, `about`, `naver`, `kakao`, `instagram`, `telegram`).
- **Recommended schema extension in `halal-places.ts` and `place-card.tsx`:**
  - Add optional `website?: string` and `donationBankAccount?: { bankName: string; bankNameKo: string; accountNumber: string; accountHolder: string; accountHolderEn: string; swiftCode?: string; sourceUrl: string }` to `HalalPlace`.
  - Add optional `bankDonationDisclaimer?: Record<'en' | 'ko' | 'uz' | 'ru', string>` to `HalalPlaces`.
  - Whenever `place.donationBankAccount` is rendered in `PlaceCard`, **always display the localized `bankDonationDisclaimer`** right below the bank account block along with a clickable link to `sourceUrl` so users can verify directly with the mosque before transferring.
