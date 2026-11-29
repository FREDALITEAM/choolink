import { Suspense } from "react";
import { VerifyForm } from "@/features/auth/VerifyForm";
import { CenteredShell } from "@/components/shared/CenteredShell";
import Loading from "../loading";

export const metadata = { title: "Confirm your phone" };

export default function Page() {
  return (
    <CenteredShell>
      <Suspense fallback={<Loading />}>
        <VerifyForm />
      </Suspense>
    </CenteredShell>
  );
}
