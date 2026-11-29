import { Suspense } from "react";
import { RegisterForm } from "@/features/auth/RegisterForm";
import Loading from "../loading";

export const metadata = { title: "Create account" };

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <RegisterForm />
    </Suspense>
  );
}
