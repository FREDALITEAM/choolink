import { Heart } from "lucide-react";
import { cn } from "@/lib/utils";

export function ThankYouCard({
  senderName,
  message,
  meals,
  vendorName,
  className,
}: {
  senderName: string;
  message: string;
  meals: string;
  vendorName: string;
  className?: string;
}) {
  return (
    <article
      className={cn(
        "thank-you-card relative overflow-hidden rounded-xl border border-gold/35 bg-[#FFF9E9] p-5 pl-6 shadow-sm md:p-6 md:pl-7",
        className,
      )}
    >
      <span className="absolute inset-y-0 left-0 w-1.5 bg-gold" aria-hidden />
      <Heart size={20} className="mb-3 text-gold" fill="currentColor" aria-hidden />
      <blockquote className="font-serif text-[20px] leading-7 text-navy italic md:text-[23px] md:leading-8">
        “{message}”
      </blockquote>
      <p className="mt-3 text-[15px] font-semibold text-navy">— {senderName}</p>
      <p className="mt-2 text-[13px] leading-[18px] text-ink-muted">
        for {meals || "a delicious meal"} from {vendorName}
      </p>
    </article>
  );
}
