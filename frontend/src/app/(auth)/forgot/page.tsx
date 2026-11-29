import { Suspense } from "react";
import { ForgotForm } from "@/features/auth/ForgotForm";
import { CenteredShell } from "@/components/shared/CenteredShell";
import Loading from "../loading";

export const metadata = { title: "Reset your password" };

export default function Page() {
  return (
    <CenteredShell>
      <Suspense fallback={<Loading />}>
        <ForgotForm />
      </Suspense>
    </CenteredShell>
  );
}
