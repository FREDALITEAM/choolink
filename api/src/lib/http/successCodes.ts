export const SuccessCodes = {
  RECORD_FETCHED: { code: "CHL_S2000", message: "Operation done successfully" },
  RECORD_CREATED: { code: "CHL_S2001", message: "Operation done successfully" },
  RECORD_UPDATED: { code: "CHL_S2002", message: "Operation done successfully" },
  RECORD_DELETED: { code: "CHL_S2003", message: "Operation done successfully" },
  ACTION_ACCEPTED: { code: "CHL_S2004", message: "Request accepted" },
} as const;

export type SuccessCode = (typeof SuccessCodes)[keyof typeof SuccessCodes];
