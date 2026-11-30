import { Suspense } from "react";
import { RegisterForm } from "@/features/auth/RegisterForm";
import Loading from "../loading";

export const metadata = { title: "Join ChooLink" };

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <RegisterForm />
    </Suspense>
  );
}
