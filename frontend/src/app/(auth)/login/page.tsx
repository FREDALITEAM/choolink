import { Suspense } from "react";
import { LoginForm } from "@/features/auth/LoginForm";
import Loading from "../loading";

export const metadata = { title: "Sign in" };

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <LoginForm />
    </Suspense>
  );
}
