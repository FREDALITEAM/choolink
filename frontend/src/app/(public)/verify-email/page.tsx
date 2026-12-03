import { Suspense } from "react";
import { Cloche } from "@/components/ui/Cloche";
import { VerifyEmailView } from "@/features/auth/VerifyEmailView";

export const metadata = { title: "Confirm your e-mail", robots: { index: false, follow: false } };

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<Cloche label="Confirming your e-mail…" size="lg" className="my-12" />}>
      <VerifyEmailView />
    </Suspense>
  );
}
