import { describe, expect, it } from "vitest";
import { formatGhs, ghsToPesewas, toMoneyString } from "./money";

describe("formatGhs", () => {
  it("formats GHS strings with the cedi sign", () => {
    expect(formatGhs("45.00")).toBe("GH₵45.00");
    expect(formatGhs("0.5")).toBe("GH₵0.50");
    expect(formatGhs("45")).toBe("GH₵45.00");
  });

  it("groups thousands without floating point", () => {
    expect(formatGhs("1250.00")).toBe("GH₵1,250.00");
    expect(formatGhs("1234567.89")).toBe("GH₵1,234,567.89");
    expect(formatGhs("999999999999.99")).toBe("GH₵999,999,999,999.99");
  });

  it("handles zero, leading zeros and negatives", () => {
    expect(formatGhs("0.00")).toBe("GH₵0.00");
    expect(formatGhs("007.10")).toBe("GH₵7.10");
    expect(formatGhs("-12.50")).toBe("-GH₵12.50");
    expect(formatGhs("-0.00")).toBe("GH₵0.00");
  });

  it("shows a dash for anything that is not an amount", () => {
    expect(formatGhs(null)).toBe("—");
    expect(formatGhs(undefined)).toBe("—");
    expect(formatGhs("")).toBe("—");
    expect(formatGhs("12.345")).toBe("—");
    expect(formatGhs("abc")).toBe("—");
  });
});

describe("toMoneyString", () => {
  it("normalises to two decimals", () => {
    expect(toMoneyString("45")).toBe("45.00");
    expect(toMoneyString("45.5")).toBe("45.50");
    expect(toMoneyString(" 45.50 ")).toBe("45.50");
  });

  it("rejects what the API would reject", () => {
    expect(toMoneyString("45.555")).toBeNull();
    expect(toMoneyString("GH₵45")).toBeNull();
    expect(toMoneyString("")).toBeNull();
  });
});

describe("ghsToPesewas", () => {
  it("converts exactly", () => {
    expect(ghsToPesewas("0.10")).toBe(10);
    expect(ghsToPesewas("19.99")).toBe(1999);
    expect(ghsToPesewas("45")).toBe(4500);
    expect(ghsToPesewas("-1.5")).toBe(-150);
    expect(ghsToPesewas("x")).toBeNull();
  });
});

import { addGhs, mulGhs, pesewasToGhs } from "./money";

describe("pesewas helpers", () => {
  it("adds and multiplies without floating point", () => {
    expect(addGhs("0.10", "0.20")).toBe("0.30");
    expect(addGhs("45.00", "15.00", "3.00")).toBe("63.00");
    expect(mulGhs("19.99", 3)).toBe("59.97");
    expect(pesewasToGhs(5)).toBe("0.05");
  });
});
