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

  it("preserves API wording for client errors, including known keys and codes", () => {
    const credentials = apiErrorFromBody(401, {
      code: "CHL_E0202",
      key: "invalid_credentials",
      message: "x",
    });
    expect(credentials.message).toBe("x");
    const closed = apiErrorFromBody(409, {
      code: "CHL_E0501",
      key: "store_closed",
      message: "Store is closed",
    });
    expect(closed.message).toBe("Store is closed");
    const storeLogo = apiErrorFromBody(409, {
      code: "CHL_E0406",
      key: "vendor_uses_logo",
      message: "x",
    });
    expect(storeLogo.message).toBe("x");
  });

  it("preserves the API message when editing a meal that is not already in the order", () => {
    const error = apiErrorFromBody(409, {
      code: "CHL_E0610",
      key: "order_edit_meal_not_in_order",
      message: "Only meals already in this order can be edited.",
    });
    expect(error.message).toBe("Only meals already in this order can be edited.");
  });

  it("keeps the server wording where it carries the detail", () => {
    const weak = apiErrorFromBody(400, {
      code: "CHL_E0207",
      key: "weak_password",
      message: "Password needs 8 or more characters",
    });
    expect(weak.message).toBe("Password needs 8 or more characters");
  });

  it("reads server errors[] entries as field details", () => {
    const error = apiErrorFromBody(409, {
      code: "CHL_E0712",
      key: "community_limit_reached",
      message: "You already have an open request.",
      errors: [{ field: "openRequest", message: "request-1:order-1" }],
    });
    expect(error.message).toBe("You already have an open request.");
    expect(error.details).toEqual([{ field: "openRequest", message: "request-1:order-1" }]);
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

  it("keeps the API's own words for specific 429s", () => {
    const error = apiErrorFromBody(429, {
      code: "CHL_E0209",
      key: "code_limit_reached",
      message: "Too many codes were sent to this number.",
    });
    expect(error.message).toBe("Too many codes were sent to this number.");
  });
});

describe("tooManyAttemptsMessage", () => {
  it("reads naturally", () => {
    expect(tooManyAttemptsMessage(1)).toBe("Too many attempts. Try again in 1 second.");
    expect(tooManyAttemptsMessage(300)).toBe("Too many attempts. Try again in 5 minutes.");
    expect(tooManyAttemptsMessage(undefined)).toBe("Too many attempts. Please wait a moment and try again.");
  });
});

describe("networkError", () => {
  it("never claims success and distinguishes offline", () => {
    expect(networkError(false).message).toMatch(/offline/i);
    expect(networkError(true).message).toMatch(/couldn't reach/i);
    expect(networkError(true).isNetwork).toBe(true);
  });
});
