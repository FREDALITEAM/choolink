// mirrors feedDto() in community/community.service.ts (GET /community, GET /community/{id})
export type CommunityRequestDto = {
  id: string;
  displayName: string | null;
  story: string | null;
  status: "OPEN" | "FUNDED" | "EXPIRED" | "CANCELLED" | "CLOSED";
  mealSummary: string;
  imageUrl: string | null;
  itemCount: number;
  vendor: { name: string; area: string; town: string };
  fulfilment: "PICKUP" | "DELIVERY";
  targetGhs: string;
  fundedGhs: string;
  remainingGhs: string;
  fundingModel: string;
  someoneIsPaying: boolean;
  expiresAt: string;
  fundedAt: string | null;
  createdAt: string;
};

export type ReportReason = "SPAM" | "FRAUD" | "OFFENSIVE" | "OTHER";

// mirrors CommunityService.report()
export type ReportResultDto = { reported: boolean; hidden: boolean };

// mirrors CommunityService.thankYousReceived()
export type ThankYouDto = {
  id: string;
  fromName: string;
  message: string;
  createdAt: string;
  orderCode: string;
  vendorName: string;
  meals: string | null;
};

// mirrors CommunityService.sendThankYou()
export type ThankYouResultDto = {
  id: string;
  deliveryChannel: "IN_APP" | "SMS" | "NONE";
  delivered: boolean;
};

// mirrors PayForMeService.publicView() in pay-for-me/payForMe.service.ts (GET /pay/{token})
export type PayLinkViewDto = {
  status: "OPEN" | "PAID" | "EXPIRED" | "CANCELLED";
  payable: boolean;
  notPayableReason: "ALREADY_PAID" | "CANCELLED" | "EXPIRED" | "VENDOR_UNAVAILABLE" | null;
  expiresAt: string;
  requester: { displayName: string; message: string | null };
  order: {
    code: string;
    fulfilment: "PICKUP" | "DELIVERY";
    deliveryArea: string | null;
    items: {
      mealName: string;
      imageUrl: string | null;
      unitPriceGhs: string;
      quantity: number;
      lineTotalGhs: string;
      extras: {
        name: string;
        quantity: number;
        unitPriceGhs: string;
        optionId: string;
        optionLabel: string | null;
        displayName: string;
      }[];
    }[];
    itemsSubtotalGhs: string;
    deliveryFeeGhs: string;
    totalGhs: string;
  };
  vendor: { name: string; logoUrl: string | null; area: string; town: string; isOpen: boolean };
  paidAt: string | null;
};
