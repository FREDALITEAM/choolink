export type RatingSummaryDto = {
  average: number;
  count: number;
};

export type ReviewReplyDto = {
  text: string;
  repliedAt: string | null;
};

export type ReviewDto = {
  id: string;
  rating: number;
  comment: string | null;
  reviewerName: string;
  createdAt: string;
  edited: boolean;
  reply: ReviewReplyDto | null;
};

export type ReviewDistributionDto = Record<"1" | "2" | "3" | "4" | "5", number>;

export type PublicReviewSummaryDto = {
  enabled: boolean;
  rating: RatingSummaryDto | null;
  count: number;
  distribution: ReviewDistributionDto | null;
};

export type OrderReviewDto = {
  enabled: boolean;
  canReview: boolean;
  canEdit: boolean;
  review: (ReviewDto & { hidden: boolean }) | null;
};

export type VendorReviewDto = ReviewDto & {
  orderCode: string;
  canReply: boolean;
};

export type VendorReviewSummaryDto = {
  enabled: boolean;
  repliesEnabled: boolean;
  count: number;
  average: number | null;
  distribution: ReviewDistributionDto;
};

export type AdminReviewDto = ReviewDto & {
  status: "VISIBLE" | "HIDDEN";
  orderCode: string;
  orderId: string;
  vendor: { id: string; name: string; slug: string };
  hiddenReason: string | null;
  hiddenAt: string | null;
};

export type ReliabilityDto = {
  periodDays: number;
  paidOrders: number;
  completed: number;
  accepted: number;
  failures: number;
  timedOut: number;
  rejected: number;
  cancelledByVendor: number;
  reliabilityPercent: number | null;
  enoughOrders: boolean;
  belowLevel: boolean;
  levelPercent: number;
  minOrders: number;
  avgAcceptMinutes: number | null;
  avgPrepMinutes: number | null;
};

export type AdminVendorReliabilityDto = ReliabilityDto & {
  vendor: { id: string; name: string; slug: string; isTestVendor: boolean };
};

export type AdminVendorReliabilityDetailDto = ReliabilityDto & {
  vendor: { id: string; name: string };
};
