// mirrors addressDto() in account/account.service.ts
export type AddressDto = {
  id: string;
  label: string;
  town: string | null;
  area: string;
  landmark: string | null;
  directions: string | null;
  mapUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  recipientPhone: string | null;
  isDefault: boolean;
  createdAt: string;
};

// mirrors AuthService.listSessions() in auth/auth.service.ts
export type DeviceSessionDto = {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  lastUsedAt: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
};
