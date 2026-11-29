import { describe, expect, it } from "vitest";
import { sanitiseMoneyText } from "./MoneyInput";

describe("sanitiseMoneyText", () => {
  it("keeps digits and one dot with at most two decimals", () => {
    expect(sanitiseMoneyText("45")).toBe("45");
    expect(sanitiseMoneyText("45.5")).toBe("45.5");
    expect(sanitiseMoneyText("45.567")).toBe("45.56");
    expect(sanitiseMoneyText("1.2.3")).toBe("1.23");
  });

  it("drops everything that is not part of an amount", () => {
    expect(sanitiseMoneyText("GH₵ 1,250.00")).toBe("1250.00");
    expect(sanitiseMoneyText("abc")).toBe("");
    expect(sanitiseMoneyText("-5")).toBe("5");
  });
});
