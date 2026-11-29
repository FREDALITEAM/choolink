# ChooLink SEO keyword map

Each primary phrase has one target page. Supporting Ghanaian dish names may also appear on category and category × town pages where live listings exist.

| Intent / phrase | Target page |
|---|---|
| choolink, choo link, choolink app, choolink food, choolink ghana | `/about` and `/` for brand discovery |
| order food online, buy food online, get food online, food app Ghana, food online Ghana | `/order-food-online` |
| food delivery app Ghana, food delivery near me, deliver food to me, online food ordering | `/food-delivery` |
| restaurants near me, chop bar near me, where to buy food, food near me, find food | `/food-near-me` |
| I want food, I'm hungry | `/ask-the-community` |
| food open now, late night food | `/food-open-now` |
| buy food for me, pay for my food, someone to buy me food, buy food for me Ghana | `/pay-for-me` |
| send food to a friend, gift a meal | `/pay-for-me` |
| I need food, food assistance, help me with food | `/ask-the-community` |
| chip in for a meal, community meal | `/ask-the-community` |
| serve yourself, pick up food, takeaway near me, order ahead and collect | `/pickup` |
| cheap food, affordable food, food under GH₵50, student food | `/cheap-food` |
| campus food, Legon food, KNUST food, UCC food | `/food-near-me` and matching place pages only |
| jollof, waakye, banku and tilapia, fufu and light soup, kenkey, red red, kelewele, fried rice, omo tuo, tuo zaafi, hausa koko, koko and koose, gari and beans | `/food/{categorySlug}`; “... in {town}” uses `/food/{categorySlug}/in/{town}` |
| food in {area}, food in {town} | `/food-in/{town}/{area}` or `/food-in/{town}` |
| food delivery in {town} | Town place page and `/food-delivery` |
| sell food online Ghana, chop bar online, home cook sell food | `/sell-on-choolink` |

Private and transactional routes (`/account/*`, `/vendor/*`, `/admin/*`, `/checkout`, `/cart`, `/orders/*`, `/pay/*`, `/payments/*`, `/delivery/*`, community request detail pages, and auth pages) are excluded from keyword targeting and the sitemap.
