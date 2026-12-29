const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXTENSION = "\f^{}\\[~]|€";

export function smsMeasure(value: string) {
  let gsmUnits = 0;
  let gsm = true;
  for (const character of value) {
    if (GSM_BASIC.includes(character)) gsmUnits += 1;
    else if (GSM_EXTENSION.includes(character)) gsmUnits += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (gsm) {
    return {
      count: Array.from(value).length,
      parts: gsmUnits <= 160 ? (gsmUnits === 0 ? 0 : 1) : Math.ceil(gsmUnits / 153),
      encoding: "GSM-7" as const,
    };
  }
  const count = Array.from(value).length;
  const encodedUnits = value.length;
  return {
    count,
    parts: encodedUnits <= 70 ? (encodedUnits === 0 ? 0 : 1) : Math.ceil(encodedUnits / 67),
    encoding: "Unicode" as const,
  };
}

export function hasExternalSmsLink(value: string) {
  const links =
    value.match(
      /(?:https?:\/\/|www\.)[^\s]+|(?:^|\s)[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?/gi,
    ) ?? [];
  return links.some((link) => {
    const host = link
      .trim()
      .replace(/[.,!?;:)]+$/, "")
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split(/[/?#:]/)[0]
      .toLowerCase();
    return host !== "choolink.com" && !host.endsWith(".choolink.com");
  });
}
