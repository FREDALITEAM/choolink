import type { ReactNode } from "react";
import { CustomerShell } from "@/components/customer/CustomerShell";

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
    </CustomerShell>
  );
}
