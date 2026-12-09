import { Plus } from "lucide-react";

export function ExtraTimePlus() {
  return <Plus aria-hidden="true" className="booking-extension-plus size-3.5 text-accent" />;
}

export function ExtraTimeNotice({ hours }: { hours: number }) {
  if (!hours) return null;
  return (
    <details className="mt-1 text-[12px] text-fg-2">
      <summary className="cursor-pointer text-accent">+{hours} ч · оплачивается отдельно</summary>
      <p className="mt-1">250 ₽ за каждый дополнительный час за стол.</p>
    </details>
  );
}
