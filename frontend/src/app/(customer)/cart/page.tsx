import { CartView } from "@/features/cart/CartView";

export const metadata = { title: "Your order" };

export default function CartPage() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        Your order
      </h1>
      <CartView />
    </div>
  );
}
