"use client";

import { AreaError } from "@/components/shared/AreaStates";

export default function Error(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <AreaError {...props} />;
}
