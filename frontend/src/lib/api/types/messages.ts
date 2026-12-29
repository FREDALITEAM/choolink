export type AdminMessageKind = "SERVICE" | "PROMOTIONAL";
export type AdminMessageChannel = "EMAIL" | "SMS" | "PUSH";
export type AdminMessageStatus = "SENDING" | "COMPLETED" | "CANCELLED";
export type AdminMessageGroup = "ADMIN" | "VENDOR" | "CUSTOMER";

export type AdminMessageProgress = {
  total: number;
  pending: number;
  sending: number;
  sent: number;
  failed: number;
  skipped: number;
  cancelled: number;
};

export type AdminMessageDto = {
  id: string;
  headline: string;
  kind: AdminMessageKind;
  channels: AdminMessageChannel[];
  recipientCount: number;
  createdBy: { name: string };
  createdAt: string;
  status: AdminMessageStatus;
  progress: Partial<Record<AdminMessageChannel, AdminMessageProgress>>;
};

export type AdminMessagePerson = {
  id: string;
  name: string;
  detail: string | null;
  email: string | null;
  phone: string | null;
  reach: { email: boolean; sms: boolean };
  status?: string;
  isTest?: boolean;
  members?: number;
};

export type AdminMessageAudienceEntry = {
  type: AdminMessageGroup;
  mode: "ALL" | "SELECTED";
  ids?: string[];
  includeStaff?: boolean;
  statuses?: string[];
};

export type AdminMessageChannelContent = {
  subject?: string;
  body?: string;
  actionLabel?: string;
  actionUrl?: string;
  text?: string;
  title?: string;
  url?: string;
};

export type AdminMessageContent = Partial<
  Record<Lowercase<AdminMessageChannel>, AdminMessageChannelContent>
>;

export type AdminMessagePreviewDto = {
  people: number;
  byGroup: Record<AdminMessageGroup, number>;
  pushDevices: number;
  channels: Partial<
    Record<
      AdminMessageChannel,
      {
        people: number;
        skipped: { reason: string; label: string; count: number }[];
        available: boolean;
      }
    >
  >;
  problems: { name: string; reason: string; type?: AdminMessageGroup }[];
  warnings: { code?: string; message: string }[];
  blockers: { code: string; message: string }[];
  canSend: boolean;
  limits: Record<string, number | boolean | string | null>;
};

export type AdminMessageDetailDto = AdminMessageDto & {
  content: AdminMessageContent;
  audience: AdminMessageAudienceEntry[];
  pickedNames: Partial<Record<AdminMessageGroup, string[]>>;
  cancelReason: string | null;
  cancelledBy: { name: string } | null;
  skipped: Partial<Record<AdminMessageChannel, { reason: string; label: string; count: number }[]>>;
  waiting: { reason: string; count: number }[];
  failures: {
    channel: AdminMessageChannel;
    kind: "PERMANENT" | "TRANSIENT" | "UNKNOWN";
    reason: string;
    count: number;
  }[];
  devices?: { queued: number; sent: number; failed: number; skipped: number };
  canCancel: boolean;
  canRetry: boolean;
  retry?: { transient: number; unknown: number };
  replay?: boolean;
};

export type AdminMessageTestResult = Partial<
  Record<AdminMessageChannel, { ok: boolean; to?: string; error?: string; devices?: number }>
>;
