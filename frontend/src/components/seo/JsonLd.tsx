import type { ReactNode } from "react";

export function JsonLd({ value }: { value: unknown }) {
  const json = JSON.stringify(value).replace(/</g, "\\u003c");
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}

export function JsonLdGroup({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
