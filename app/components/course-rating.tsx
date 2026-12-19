"use client";

import { useEffect, useRef, useState } from "react";
import { Star } from "lucide-react";
import { useFetcher, useRevalidator } from "react-router";
import { toast } from "sonner";

// ─── Presentational star ───

export function RatingStar({ filled }: { filled: boolean }) {
  return (
    <Star
      className={`size-5 shrink-0 ${filled ? "text-yellow-400" : "text-muted-foreground"}`}
    />
  );
}

// ─── Read-only rating badge (course list & course page header) ───

export function CourseRatingBadge({
  average,
  count,
  className,
}: {
  average: number | null;
  count: number;
  className?: string;
}) {
  if (!count) return null;
  return (
    <span className={`flex items-center gap-1 text-xs ${className ?? ""}`}>
      <RatingStar filled />
      {average == null ? "--" : average.toFixed(1)}
      <span className="text-muted-foreground">
        {` (${count} review${count > 1 ? "s" : ""})`}
      </span>
    </span>
  );
}

// ─── Interactive rating form (enrolled students only) ───

export function CourseRatingInput({
  currentRating,
  average,
  count,
}: {
  currentRating: number | null;
  average: number | null;
  count: number;
}) {
  const fetcher = useFetcher();
  const revalidator = useRevalidator();
  const prevState = useRef(fetcher.state);
  const [selected, setSelected] = useState<number | null>(currentRating);

  // Handle the outcome of the rating submission exactly once, when the fetcher
  // transitions from submitting back to idle. Revalidate the route so the new
  // average and the user's saved rating are reflected on the page.
  useEffect(() => {
    const justFinished =
      prevState.current === "submitting" && fetcher.state === "idle";
    prevState.current = fetcher.state;
    if (!justFinished) return;

    if (typeof fetcher.data === "string") {
      toast.error(fetcher.data);
    } else if (fetcher.data?.ok) {
      revalidator.revalidate();
    }
  }, [fetcher.state, revalidator, toast]);

  // Keep the optimistic local selection in sync with the server value after a
  // submission revalidates the route loader.
  useEffect(() => {
    setSelected(currentRating ?? null);
  }, [currentRating]);

  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="submit-rating" />
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Your rating:</span>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="submit"
            name="rating"
            value={String(star)}
            onClick={() => setSelected(star)}
            aria-label={`${star} star${star > 1 ? "s" : ""}`}
            className={`shrink-0 ${
              selected === star ? "text-yellow-400" : "text-muted-foreground"
            } hover:text-yellow-400 transition-colors`}
          >
            <RatingStar filled={selected != null && selected >= star} />
          </button>
        ))}
      </div>
      {selected != null && (
        <p className="mt-1 text-xs text-muted-foreground">
          You rated this course {selected} star{selected > 1 ? "s" : ""}.
        </p>
      )}
      {average != null && count > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          Course average: {average.toFixed(1)} ({count} review
          {count > 1 ? "s" : ""})
        </p>
      )}
    </fetcher.Form>
  );
}
