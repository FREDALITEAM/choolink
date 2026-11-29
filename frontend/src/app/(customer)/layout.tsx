import type { ReactNode } from "react";
import { CustomerShell } from "@/components/customer/CustomerShell";
import { SeoFooter } from "@/components/seo/SeoFooter";

export default function CustomerLayout({
  children,
  modal,
}: {
  children: ReactNode;
  modal: ReactNode;
}) {
  return (
    <CustomerShell>
      {children}
      {modal}
      <SeoFooter />
    </CustomerShell>
  );
}
