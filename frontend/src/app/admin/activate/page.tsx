import { Suspense } from "react";
import { CenteredShell } from "@/components/shared/CenteredShell";
import { ActivateForm } from "@/features/auth/ActivateForm";
import Loading from "../../(auth)/loading";

export const metadata = { title: "Activate your account" };

export default function ActivatePage() {
  return (
    <CenteredShell>
      <Suspense fallback={<Loading />}>
        <ActivateForm />
      </Suspense>
    </CenteredShell>
  );
}
