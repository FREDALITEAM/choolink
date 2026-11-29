export type SeoFaq = { question: string; answer: string };
export type SeoLanding = {
  path: string;
  title: string;
  description: string;
  h1: string;
  intro: string[];
  faq: SeoFaq[];
  query: string;
  related: { href: string; label: string }[];
};

const links = {
  order: { href: "/order-food-online", label: "Order food online" },
  delivery: { href: "/food-delivery", label: "Food delivery" },
  pickup: { href: "/pickup", label: "Order for pickup" },
  pay: { href: "/pay-for-me", label: "Pay for Me" },
  community: { href: "/ask-the-community", label: "Ask the community" },
  near: { href: "/food-near-me", label: "Find food near you" },
  cheap: { href: "/cheap-food", label: "Affordable meals" },
  open: { href: "/food-open-now", label: "Food open now" },
  sell: { href: "/sell-on-choolink", label: "Sell on ChooLink" },
};

export const LANDINGS: Record<string, SeoLanding> = {
  "order-food-online": {
    path: "/order-food-online",
    title: "Order Food Online in Ghana",
    description: "Browse Ghanaian meals from local kitchens and choose pickup, delivery, or who pays.",
    h1: "Order food online in Ghana with ChooLink",
    query: "limit=12&sort=popular",
    intro: [
      "When you order food online, you want more than a page full of pictures. You need to know which kitchen made a meal, where it is, what it costs, and whether you can collect it or have it delivered. ChooLink brings local Ghanaian vendors and their menus together, so you can browse actual meals before choosing how to order. Listings and prices come from participating stores; availability can change as a kitchen gets busy or closes for the day.",
      "Start with a dish you already know, or explore categories and vendors to find something different. Meal pages show the current price and the vendor behind it. A storefront gives you the menu, location, opening state, pickup details, and delivery options when the vendor offers them. Check those details before you place an order, especially if you are travelling or ordering close to closing time. The food app is designed to help you compare useful details rather than guess.",
      "Pay for your own order at checkout, choose Pay for Me when you want to share a payment link with someone who may treat you, or browse community requests and contribute to a meal when you want to help another person. These are separate choices: a shared link does not guarantee someone will pay, and a community contribution depends on people choosing to participate. ChooLink does not promise free food. It helps customers and vendors coordinate an order with a clear way to pay.",
      "After choosing a meal, select pickup or delivery if that option is available for the store and your location. Pickup lets you collect from the vendor; delivery depends on the vendor’s service area and current settings. Review the total, order details, and instructions before paying. If you are new to online food ordering in Ghana, browse the live meals below, then follow the vendor page for location and open status. You can also explore nearby food, affordable options, or stores accepting orders now.",
    ],
    faq: [
      { question: "How do I buy food online on ChooLink?", answer: "Choose a live meal, review its vendor and price, select an available pickup or delivery option, and complete payment or share a Pay for Me link." },
      { question: "Can I order without paying myself?", answer: "Pay for Me lets you share a payment link with another person. They choose whether to pay; the link does not guarantee payment." },
    ],
    related: [links.near, links.delivery, links.pickup, links.cheap, links.pay],
  },
  "food-delivery": {
    path: "/food-delivery",
    title: "Food Delivery in Ghana",
    description: "Find local kitchens offering delivery, check service details, and order meals in Ghana.",
    h1: "Find food delivery near you in Ghana",
    query: "limit=12&delivery=true",
    intro: [
      "Looking for food delivery near me starts with a practical question: does a vendor deliver to my neighbourhood today? ChooLink helps you discover meals from local kitchens and review the vendor’s location, menu, and current ordering state. Delivery is offered only where a store has enabled it and serves the relevant area. Check the storefront and the delivery options at checkout before relying on an estimated journey or arrival time.",
      "Browse the live meals below, then open a vendor storefront to see its menu and service information. A vendor may be open for orders but still have a limited delivery zone, or may pause new orders during a rush. The availability shown can change, so confirm the current state when you are ready. If delivery is not offered for your address, consider choosing pickup instead and follow any collection instructions from the kitchen.",
      "ChooLink includes Ghanaian food from local vendors, including familiar dishes and different everyday options. Compare menu details and prices rather than assuming every store sells the same portions or ingredients. Accra and Kumasi have distinct neighbourhoods and delivery coverage; the location pages help you explore stores listed in towns and areas, while each vendor page remains the source for that kitchen’s actual service information.",
      "Once you find a meal, you can pay for your own order, send a Pay for Me link to someone who might cover it, or use the community feature to contribute to another person’s request. Payment choices do not change the vendor’s delivery area or guarantee delivery. Verify the order summary, address, and delivery fee before confirming. For a meal you want to collect yourself, see the pickup guide; to find options listed as open now, browse the current availability page.",
    ],
    faq: [
      { question: "Can ChooLink deliver food to me?", answer: "Delivery depends on the vendor and its configured service area. Check the vendor’s storefront and the options shown at checkout for your address." },
      { question: "Is food delivery available in Accra and Kumasi?", answer: "Participating vendors may serve areas in Accra, Kumasi, and other listed places. Coverage varies by store, so confirm the specific location on its page." },
    ],
    related: [links.near, links.order, links.pickup, links.open],
  },
  pickup: {
    path: "/pickup",
    title: "Order Food for Pickup in Ghana",
    description: "Order ahead from a local kitchen and collect your meal when it is ready.",
    h1: "Order food and pick it up when it suits you",
    query: "limit=12&pickup=true",
    intro: [
      "Pickup is a useful option when you are already nearby, prefer to collect food yourself, or want to plan a meal around your route. ChooLink lets you browse participating kitchens, check their menus, and place an order for collection when the vendor offers pickup. It is not a promise that an order will be ready instantly: vendors need time to prepare meals, and their opening state can change as orders come in.",
      "Before placing an order, open the storefront to see where the vendor is and whether it is currently accepting orders. Read pickup instructions carefully, including any landmark or collection guidance, and check the preparation estimate shown for the store. If a location is unfamiliar, use the vendor’s address information to plan your journey. The details provided by the kitchen are more reliable than assuming every chop bar or home cook has the same collection process.",
      "Ordering ahead can make collection more predictable, but it does not skip the vendor’s preparation time or queue automatically. Follow the order status and any instructions displayed in the app, and collect from the stated location. You can filter for pickup-capable meals below, compare current prices, and check which categories are available. If pickup is not convenient for your situation, some vendors also offer delivery to selected areas.",
      "You can pay for your order yourself at checkout, share a Pay for Me link with a friend or family member who may pay, or contribute to a public community request. These are payment options, not discounts or guarantees of sponsorship. Review the final amount and the vendor’s collection details before confirming. When you need food delivered instead, see the delivery page; when price matters most, browse meals listed by current price.",
    ],
    faq: [
      { question: "Can I order ahead and collect food?", answer: "Yes, when the vendor enables pickup. Place the order, follow its status, and use the vendor’s pickup instructions to collect it." },
      { question: "Does pickup mean I can skip the queue?", answer: "Ordering ahead helps the kitchen receive your order, but preparation time and collection instructions still apply." },
    ],
    related: [links.order, links.delivery, links.near, links.cheap],
  },
  "pay-for-me": {
    path: "/pay-for-me",
    title: "Pay for Me: Share a Meal Payment Link",
    description: "Choose a meal and share a Pay for Me link with someone who may pay for your order.",
    h1: "Let someone pay for your meal with Pay for Me",
    query: "limit=12&sort=popular",
    intro: [
      "Pay for Me is a way to ask a person you know to pay for a chosen meal. Browse ChooLink’s live menus, select an order, and use the Pay for Me option to create a shareable payment link. Send it to a friend, family member, or another person who may want to treat you. The recipient can review the payment request and decide whether to pay. Sharing a link is an invitation, not a promise that the meal will be covered.",
      "A clear request is easier for another person to understand. Choose a meal and vendor that fit your plan, check the price and order details, and share the link through a channel you trust. Tell the recipient what the link is for and when you hope to order. If the recipient pays, the order can proceed according to the vendor’s availability. If they do not pay, you may need to choose another payment method or leave the request unpaid.",
      "Pay for Me is different from asking the whole community. A link is shared privately with the person you choose, while community requests are visible to potential contributors who can decide whether to chip in. Neither feature is a food-assistance guarantee. ChooLink connects people around a specific order and shows the payment status; it cannot make another person pay or guarantee that a vendor will remain open.",
      "The menu includes local Ghanaian vendors and meals with prices shown before you place the order. The storefront helps you check the vendor’s location, pickup or delivery availability, and ordering state. If you are paying for a friend, use their shared payment link and review the details before paying. If you want to contribute to a request instead, visit the community page; if you are choosing for yourself, browse nearby food and current meal listings.",
    ],
    faq: [
      { question: "Can someone buy food for me through ChooLink?", answer: "You can share a Pay for Me link for an order. The recipient chooses whether to pay; payment is not guaranteed." },
      { question: "Can I send food to a friend?", answer: "You can share an order’s payment link with your friend. Confirm the meal and vendor details together before ordering." },
    ],
    related: [links.order, links.community, links.near, links.cheap],
  },
  "ask-the-community": {
    path: "/ask-the-community",
    title: "Ask the Community to Chip In for a Meal",
    description: "Learn how ChooLink community meal requests and voluntary contributions work.",
    h1: "Ask the community for help with a meal",
    query: "limit=12&sort=popular",
    intro: [
      "ChooLink’s community feature gives people a way to post a meal request and gives others the option to contribute toward it. If you want to ask for help with a meal, choose from participating vendors and review the available order details before submitting a request. People who see it can decide whether they want to chip in. A request may receive some contributions, all of its needed amount, or none; help is voluntary and cannot be promised.",
      "A useful request is straightforward and respectful. Explain what you need without sharing information that should remain private, and choose a meal that is listed with a clear price. Keep in mind that requests may be visible to others, so do not include sensitive account details, personal identification, or a home address in public text. ChooLink’s community rules and moderation controls apply; a request can be reviewed if it is reported or does not meet the rules.",
      "Contributing is also a choice. Browse open requests, check the information shown, and decide whether and how much you want to contribute. A contribution goes toward the specific request and does not create an obligation to continue supporting someone. Community contributions are different from Pay for Me: Pay for Me shares an order link with a person you choose, while a community request invites voluntary help from the wider ChooLink community.",
      "The community feature is not an emergency service, a cash grant, or a guarantee of free food. It connects a requested meal with people willing to pay toward it, through the order and payment flow. If a request is funded, the vendor still needs to accept and prepare the order according to its current availability. Browse live meal listings before making a request, and use the help and support channels for account or payment problems.",
    ],
    faq: [
      { question: "Will the community definitely pay for my meal?", answer: "No. Contributions are voluntary, and a request may not receive enough support. ChooLink does not promise free food." },
      { question: "How is this different from Pay for Me?", answer: "Pay for Me sends a link to a person you choose. A community request can be seen by people who may voluntarily contribute." },
    ],
    related: [links.pay, links.order, links.near],
  },
  "food-near-me": {
    path: "/food-near-me",
    title: "Find Food Near You in Ghana",
    description: "Explore towns and areas with live ChooLink vendors and meals.",
    h1: "Find food near you",
    query: "limit=12",
    intro: [
      "Searching for food near me is most useful when you can check real nearby places rather than see a generic list. ChooLink’s location pages are based on participating vendors and live meals in the marketplace. Browse the towns and areas below, then open a place page to see the vendors and dishes listed there. The list depends on what local kitchens are currently selling through ChooLink and may change as vendors update their menus or availability.",
      "A place name is a starting point, not a guarantee that every store delivers to your exact address. Vendor locations and delivery areas differ. Open a storefront to check its address, service options, and ordering state before making a decision. If the store offers pickup, you can plan to collect the meal; if it offers delivery, check whether your location is within the service area at checkout.",
      "You can also use your device’s location permission in the marketplace filters if you choose to share it. Location access is optional and should only be enabled when you are comfortable with the browser permission. Without it, browse by town and area using the place links below. The same pages help when you are looking for restaurants near me, chop bars near me, a particular dish, or a kitchen that is open now.",
      "Once you find a meal, decide how to pay: complete checkout yourself, share a Pay for Me link with someone who may pay, or consider contributing to an open community request. These options do not guarantee a payment or delivery. Use the vendor page to confirm current prices, menu, and location, then check the final order details. If you are still deciding, compare affordable meals or browse the full set of food categories.",
    ],
    faq: [
      { question: "How does ChooLink find food near me?", answer: "You can browse place pages based on vendor locations, or optionally use your device location in the marketplace filters." },
      { question: "Will every nearby vendor deliver?", answer: "No. Delivery depends on each vendor’s service area. Check the specific storefront and checkout options." },
    ],
    related: [links.open, links.delivery, links.pickup, links.cheap],
  },
  "cheap-food": {
    path: "/cheap-food",
    title: "Affordable Meals in Ghana",
    description: "Compare current meal prices from live ChooLink vendors, sorted from lower prices.",
    h1: "Find affordable food by real menu prices",
    query: "limit=12&sort=price_asc",
    intro: [
      "When looking for cheap food, a useful comparison starts with real prices, not a claim that a meal is always the cheapest. This page lists current meals from ChooLink vendors in ascending price order. Prices are displayed in Ghana cedis and come from the live menu data. A vendor may update a price, sell out of an item, or stop accepting orders, so confirm the meal page and checkout summary before paying.",
      "Think about what is included when comparing meals. Portions, ingredients, available extras, and preparation can differ between kitchens, even when dishes have similar names. Open a meal to review its description and vendor. If you have a particular budget, browse the listed prices and check the final total, including any delivery charge or extras you select. Pickup may be available from some stores if you want to collect your meal yourself.",
      "Students and people near campuses may find it useful to compare real kitchens in their own area, but availability depends on current ChooLink listings. Do not assume a vendor serves Legon, KNUST, UCC, or another campus unless the location and service details support it. Use the place pages to browse actual listed towns and neighbourhoods, then check the individual store for pickup or delivery coverage.",
      "Payment choices remain separate from menu prices. Pay for your own meal, send a Pay for Me link to someone who may treat you, or consider a voluntary contribution to a community request. None of these means a meal is automatically discounted or free. The cheapest listing may not fit your location or schedule, so compare price, vendor location, open status, and how you want to receive the food before ordering.",
    ],
    faq: [
      { question: "Are the affordable meals sorted by price?", answer: "Yes. This page requests meals sorted by ascending current price, and each card shows the listed price in GH₵." },
      { question: "Can I find food under GH₵50?", answer: "Prices change and depend on live listings. Check the displayed current prices and confirm the final total before ordering." },
    ],
    related: [links.near, links.order, links.pickup, links.delivery],
  },
  "food-open-now": {
    path: "/food-open-now",
    title: "Food Open Now in Ghana",
    description: "Browse meals from ChooLink vendors currently accepting orders.",
    h1: "Find food open now",
    query: "limit=12&availableOnly=true",
    intro: [
      "If you are hungry now, the important detail is whether a vendor can accept an order at this moment. This page asks ChooLink for meals listed as currently available. A store’s state can change quickly because of its opening hours, a manual pause, or a busy kitchen. Treat the live state as a helpful snapshot and check the vendor storefront again before you complete an order.",
      "Availability is not the same as a guaranteed delivery time. A vendor may be accepting orders while meals still need to be prepared, and delivery may only cover selected neighbourhoods. Open the vendor’s page to review the menu, location, opening information, and service options. If you can collect the meal, pickup may be a useful alternative. If you are ordering late, confirm that the listing remains open at checkout.",
      "The current selection can include local Ghanaian food and other meals from participating kitchens. Browse the meal cards for prices and vendor names, then follow the storefront link to get more context. You can also look at place pages to find food in a particular town or area. When a result is no longer available, return to the listing or search for another vendor rather than assuming the earlier status still applies.",
      "ChooLink supports several payment paths: pay for your own order, share a Pay for Me request with someone who may pay, or voluntarily contribute to a community meal request. Those options do not guarantee that another person will pay. Confirm the order details, location, total, and current status before proceeding. For a broader search, browse all food online or use the filters to narrow meals by town, pickup, delivery, and price.",
    ],
    faq: [
      { question: "Are these stores guaranteed to stay open?", answer: "No. Availability can change as vendors update their status or close. Confirm the current state on the vendor page before ordering." },
      { question: "Does open now mean delivery is available?", answer: "Not necessarily. Delivery is store- and location-dependent; review the vendor’s service options at checkout." },
    ],
    related: [links.near, links.delivery, links.pickup, links.order],
  },
  about: {
    path: "/about",
    title: "About ChooLink",
    description: "What ChooLink is and how the Ghana food marketplace connects customers and local kitchens.",
    h1: "ChooLink connects people with local food in Ghana",
    query: "limit=12",
    intro: [
      "ChooLink, sometimes written as Choo Link, is a food marketplace for discovering meals from participating local vendors in Ghana. People can browse menus and prices, find a vendor by its listed location, and choose among the ways a store serves customers. The marketplace is built around the idea that ordering a meal should make the kitchen, the food, and the practical details easier to understand before you decide.",
      "Customers can place an order for themselves and choose pickup or delivery when the vendor offers it. Pay for Me lets an order creator share a payment link with someone who may choose to pay. The community feature lets people make a meal request and gives others a chance to contribute voluntarily. ChooLink does not promise free food or guaranteed assistance; every payment choice depends on the people involved and the current order details.",
      "Local food vendors use ChooLink to publish a storefront, share menu items, and receive orders when they are eligible and accepting them. Each vendor manages its own menu and service details. Customers should check a storefront for the current location, opening state, pickup or delivery options, and relevant instructions. A marketplace listing is a discovery tool; the vendor page and checkout provide the details needed for a specific order.",
      "The ChooLink app is designed for customers as well as kitchens that want to sell food online. Browse available meals and places, learn how ordering works, or read about selling on ChooLink. We aim to present current listings and clear payment choices without inventing ratings or guarantees. If you have questions about a particular meal, use the vendor’s information shown on its storefront before placing your order.",
    ],
    faq: [
      { question: "What is ChooLink?", answer: "ChooLink is a Ghana food marketplace where customers discover meals from local vendors and choose how to order and pay." },
      { question: "Does ChooLink provide free food?", answer: "No. Pay for Me and community contributions are optional ways other people may choose to pay toward an order." },
    ],
    related: [links.order, links.sell, links.pay, links.community, links.near],
  },
  "sell-on-choolink": {
    path: "/sell-on-choolink",
    title: "Sell Food Online in Ghana with ChooLink",
    description: "Learn how chop bars, restaurants, and home cooks can apply to sell through ChooLink.",
    h1: "Sell food online in Ghana with ChooLink",
    query: "limit=12",
    intro: [
      "ChooLink helps participating kitchens present their food to customers browsing online. If you run a chop bar, restaurant, small food business, or home kitchen, you can apply to create a vendor storefront. An application includes business and owner details, service choices, and payout setup. ChooLink reviews applications before a store can sell. Approval and the ability to accept orders depend on the application and the payout account becoming active.",
      "A useful storefront makes it easier for customers to understand what you cook and how to order. Vendors can build a menu with meal descriptions, prices, and images, then provide location and opening information. Pickup and delivery can be configured according to the services the kitchen actually offers. Keep menu details, prices, and hours accurate, and update availability when the kitchen needs to pause new orders so customers are not relying on stale information.",
      "Selling online does not remove the work of preparing orders, managing service areas, or responding to customers. Vendors remain responsible for their menu and fulfilment, and ChooLink provides the ordering and payment flow. Review the vendor refund policy and platform rules as part of applying. The owner should use accurate information, protect account access, and follow the steps shown in the seller application before submitting it for review.",
      "If you are ready to explore, begin the seller application and read the requirements before you start. You can save progress in the application and return later using the same browser. Once your store is active, add menu items and images, set hours, and configure pickup or delivery where available. To see the customer experience, browse current meals and vendor storefronts on ChooLink before deciding whether the platform fits your kitchen.",
    ],
    faq: [
      { question: "Can a home cook sell food on ChooLink?", answer: "Home kitchens can apply. Each application is reviewed, and eligibility and payout setup must be completed before selling." },
      { question: "How do I start selling food online?", answer: "Read the requirements and begin the seller application. Provide accurate business, owner, service, and payout details for review." },
    ],
    related: [links.order, links.near, links.cheap],
  },
};
