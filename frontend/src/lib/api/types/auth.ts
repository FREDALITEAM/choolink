// mirrors VendorRole and VendorStatus in lib/auth/actor.ts
export type VendorRole = "OWNER" | "STAFF";
export type VendorStatus =
  "PENDING_REVIEW" | "CHANGES_REQUESTED" | "VERIFIED" | "REJECTED" | "SUSPENDED";

// mirrors the `vendors` entries built by buildProfile() in auth.service.ts
export type VendorMembershipDto = {
  id: string;
  name: string;
  slug: string;
  role: VendorRole;
  status: VendorStatus;
};

// mirrors buildProfile() in auth.service.ts (GET /auth/me and the `user` of every sign-in response)
export type MeDto = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  phoneVerified: boolean;
  email: string | null;
  /** False when there is no e-mail, or it has not been confirmed with the link yet (then it cannot be used to sign in). */
  emailVerified?: boolean;
  communityDisplayName: string | null;
  avatarUrl: string | null;
  avatarIsStoreLogo?: boolean;
  createdAt: string;
  isAdmin: boolean;
  roles: string[];
  permissions: string[];
  vendors: VendorMembershipDto[];
};

// mirrors issueTokens() in auth.service.ts. Server-only: the browser never receives it.
export type AuthTokensDto = {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  user: MeDto;
};

// mirrors the value returned by AuthService.refresh() in auth.service.ts. Server-only.
export type RefreshedTokensDto = Omit<AuthTokensDto, "user">;

// what /api/session/{login,verify,activate} return to the browser: the user and nothing else
export type SessionDto = { user: MeDto };

// mirrors AuthService.verifyEmail() (POST /auth/verify-email)
export type EmailVerifiedDto = { verified: true; email: string };

// mirrors AuthService.sendEmailVerification() (POST /auth/verify-email/resend)
export type EmailLinkSentDto = { sent: boolean; email: string | null };
