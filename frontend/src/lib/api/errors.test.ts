import { describe, expect, it } from "vitest";
import { ApiError, apiErrorFromBody, networkError, tooManyAttemptsMessage } from "./errors";

describe("apiErrorFromBody", () => {
  it("keeps the code, key, request id and field details", () => {
    const error = apiErrorFromBody(400, {
      success: false,
      code: "CHL_E0003",
      label: "VALIDATION_FAILED",
      key: "validation_failed",
      message: "Some fields are invalid",
      details: [{ field: "password", message: "password is required" }, { nonsense: true }],
      requestId: "req-1",
    });
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe("CHL_E0003");
    expect(error.key).toBe("validation_failed");
    expect(error.requestId).toBe("req-1");
    expect(error.details).toEqual([{ field: "password", message: "password is required" }]);
  });

  it("uses friendly wording for known keys and codes", () => {
    const credentials = apiErrorFromBody(401, {
      code: "CHL_E0202",
      key: "invalid_credentials",
      message: "x",
    });
    expect(credentials.message).toBe("Incorrect phone number, email or password.");
    const closed = apiErrorFromBody(409, {
      code: "CHL_E0501",
      key: "store_closed",
      message: "Store is closed",
    });
    expect(closed.message).toBe(
      "This vendor is closed right now, so the order can't be placed or paid. Try again when they open.",
    );
    const storeLogo = apiErrorFromBody(409, {
      code: "CHL_E0406",
      key: "vendor_uses_logo",
      message: "x",
    });
    expect(storeLogo.message).toBe(
      "Your store logo is your profile picture. Change it in your storefront settings.",
    );
  });

  it("keeps the server wording where it carries the detail", () => {
    const weak = apiErrorFromBody(400, {
      code: "CHL_E0207",
      key: "weak_password",
      message: "Password needs 8 or more characters",
    });
    expect(weak.message).toBe("Password needs 8 or more characters");
  });

  it("falls back to the server message, then a generic line", () => {
    const odd = apiErrorFromBody(409, { code: "CHL_E0999", key: "odd", message: "Odd thing" });
    expect(odd.message).toBe("Odd thing");
    expect(apiErrorFromBody(500, "<html>").message).toBe("Something went wrong. Please try again.");
  });

  it("turns a 429 into a retry message using Retry-After", () => {
    const error = apiErrorFromBody(
      429,
      { code: "CHL_E0019", key: "rate_limited", message: "x" },
      "42",
    );
    expect(error.retryAfterSeconds).toBe(42);
    expect(error.message).toBe("Too many attempts. Try again in 42 seconds.");
  });
});

describe("tooManyAttemptsMessage", () => {
  it("reads naturally", () => {
    expect(tooManyAttemptsMessage(1)).toBe("Too many attempts. Try again in 1 second.");
    expect(tooManyAttemptsMessage(300)).toBe("Too many attempts. Try again in 5 minutes.");
    expect(tooManyAttemptsMessage(undefined)).toBe("Too many attempts. Please try again shortly.");
  });
});

describe("networkError", () => {
  it("never claims success and distinguishes offline", () => {
    expect(networkError(false).message).toMatch(/offline/i);
    expect(networkError(true).message).toMatch(/couldn't reach/i);
    expect(networkError(true).isNetwork).toBe(true);
  });
});
