import type { ReactNode } from "react";
import { SeoFooter } from "@/components/seo/SeoFooter";

export default function SeoLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <SeoFooter />
    </>
  );
}
