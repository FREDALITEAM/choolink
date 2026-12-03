import { FoodCard } from "@/components/shared/FoodCard";
import { HorizontalScroller } from "@/components/shared/HorizontalScroller";
import type { CardDto } from "@/lib/api/types/marketplace";
import { cn } from "@/lib/utils";

type GridProps = {
  meals: readonly CardDto[];
  className?: string;
  cardClassName?: string;
  priorityCount?: number;
};

/** A responsive grid of meal cards with quick add. Server-rendered; only the "+" buttons hydrate. */
export function MealGrid({ meals, className, cardClassName, priorityCount = 0 }: GridProps) {
  return (
    <ul className={cn("grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4", className)}>
      {meals.map((meal, index) => (
        <li key={meal.id}>
          <FoodCard
            meal={meal}
            quickAdd
            priority={index < priorityCount}
            className={cardClassName}
          />
        </li>
      ))}
    </ul>
  );
}

/** A horizontally scrolling row of meal cards. */
export function MealRow({
  meals,
  label,
  cardClassName,
}: {
  meals: readonly CardDto[];
  label: string;
  cardClassName?: string;
}) {
  return (
    <HorizontalScroller label={label}>
      {meals.map((meal) => (
        <FoodCard
          key={meal.id}
          meal={meal}
          quickAdd
          className={cn("w-44 shrink-0 sm:w-52 md:w-60", cardClassName)}
        />
      ))}
    </HorizontalScroller>
  );
}
