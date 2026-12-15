# HayPay marks

The client app (`apps/client-web`, served at haydar.store/client) is **HayPay** (하이페이).
These files live in `apps/client-web/public/`. Store, market and bakery branding is unchanged.

## Colours

Sampled from the reference lockup:

| Role  | Hex       | Used for                                                                                            |
| ----- | --------- | --------------------------------------------------------------------------------------------------- |
| Green | `#006347` | Rounded square, “Hay”, 하이페이, manifest and theme-color                                           |
| Gold  | `#E89923` | Lion, crown, the line through the H, “Pay”                                                          |
| Shade | `#006045` | Darker green in the reference. The drawn mark is a flat `#006347` so a small icon stays one colour. |

## App icons

The home-screen, PWA and favicon files are the green rounded-square mark only: H with an arrow, gold line, lion with a crown, corner brackets. They contain no “HayPay” and no Korean.

| File                    | Size      | Use                                                        |
| ----------------------- | --------- | ---------------------------------------------------------- |
| `haypay-icon.svg`       | vector    | Welcome mark, source of the rasters                        |
| `icon-192.png`          | 192       | PWA icon, install bar                                      |
| `icon-512.png`          | 512       | PWA icon                                                   |
| `icon-maskable-512.png` | 512       | Maskable icon: full-bleed green, mark inside the safe zone |
| `apple-touch-icon.png`  | 180       | Apple touch icon                                           |
| `favicon.svg`           | vector    | Browser tab                                                |
| `favicon-32.png`        | 32        | Browser tab                                                |
| `favicon-16.png`        | 16        | Browser tab                                                |
| `favicon.ico`           | 16 and 32 | Browser tab                                                |

## Wordmark

The full logo (mark, “HayPay”, 하이페이) is for the sign-in screen, the header, and link-preview cards.

| File                        | Use                                                       |
| --------------------------- | --------------------------------------------------------- |
| `haypay-lockup.svg`         | Horizontal lockup on sign-in and in the header            |
| `haypay-lockup-stacked.svg` | Stacked lockup (icon above the wordmark)                  |
| `og.svg`, `og.png`          | Open Graph card, 1200×630, read by Telegram link previews |

`public/logo.png` stays. End-to-end tests upload it as a sample product picture.

## Screenshots

Taken at 390×844. The client app has one look, the Modern tokens in `globals.css`. Classic, Warm and Night are the store and bakery themes and are unchanged.

| File                      | What it shows                                                     |
| ------------------------- | ----------------------------------------------------------------- |
| `signin.png`              | Sign-in, horizontal lockup                                        |
| `home.png`                | Home with no store yet: header lockup, icon mark, tab bar         |
| `home-screen.png`         | iOS and Android tiles at real size. The name sits under the tile. |
| `lockup-vs-reference.png` | Drawn lockup beside the reference, same height                    |
