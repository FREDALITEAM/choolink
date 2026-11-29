import type { ReactNode } from "react";
import { CenteredShell } from "@/components/shared/CenteredShell";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <CenteredShell trustLine>{children}</CenteredShell>;
}
