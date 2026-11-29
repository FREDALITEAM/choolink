// mirrors ConfigController.get() in config.controller.ts (GET /config)
export type ConfigDto = {
  appName: string;
  currency: { code: string; symbol: string; minorUnit: string };
  timezone: string;
  regions: string[];
  payments: { available: boolean; provider: string };
  push: { publicKey: string | null; canDeliver: boolean };
  /** The `public: true` platform settings, keyed by setting name (see platform-setting.service.ts). */
  settings: Record<string, unknown>;
};

// mirrors NotificationService.unreadCount() in notification.service.ts
export type UnreadCountDto = { unread: number };

// mirrors the AuthService.register() result in auth.service.ts (masked phone plus the code timing)
export type CodeSentDto = {
  phone: string;
  codeExpiresInSeconds: number;
  resendAfterSeconds: number;
};
