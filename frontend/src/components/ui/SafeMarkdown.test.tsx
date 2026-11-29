import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SafeMarkdown } from "./SafeMarkdown";

describe("SafeMarkdown", () => {
  it("renders Markdown formatting without interpreting raw HTML or unsafe links", () => {
    const markup = renderToStaticMarkup(
      <SafeMarkdown source={'**Important**\n\n<img src=x onerror="alert(1)"> [bad](javascript:alert(1))'} />,
    );
    expect(markup).toContain("<strong>Important</strong>");
    expect(markup).toContain("&lt;img");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain('href="javascript:');
  });
});
