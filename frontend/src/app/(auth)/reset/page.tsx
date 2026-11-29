import { Suspense } from "react";
import { ResetForm } from "@/features/auth/ResetForm";
import { CenteredShell } from "@/components/shared/CenteredShell";
import Loading from "../loading";

export const metadata = { title: "Choose a new password" };

export default function Page() {
  return (
    <CenteredShell>
      <Suspense fallback={<Loading />}>
        <ResetForm />
      </Suspense>
    </CenteredShell>
  );
}
