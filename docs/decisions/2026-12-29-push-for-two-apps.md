# Phone messages for two apps (owner, 2026-12-29)

**Decision.** A phone's push token belongs to one app, HayPay or Haydar Systems. HayPay gets only what a client hears about their own shopping: transfer, coupon, refund, points and chat messages. Haydar Systems gets everything else, as the phone app did before. A push carries ids so the app opens the right screen; amounts and names are only in the text.

**Why.** The native apps plan the owner approved: "Haydar Systems is for the people who run bakeries, stores and distributors. HayPay is for the clients who shop there." One person can have both.

**Where.** `device_tokens.app`, `apps/api/src/devices/`, `POST /me/devices`.
