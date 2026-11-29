"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/Button";

/** "Try again" for a server-rendered page that could not load its data. */
export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      loading={pending}
      loadingLabel="Trying again…"
      onClick={() => start(() => router.refresh())}
    >
      Try again
    </Button>
  );
}
