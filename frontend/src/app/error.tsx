"use client";

import { AreaError } from "@/components/shared/AreaStates";
import { CenteredShell } from "@/components/shared/CenteredShell";

export default function Error(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <CenteredShell>
      <AreaError {...props} />
    </CenteredShell>
  );
}
