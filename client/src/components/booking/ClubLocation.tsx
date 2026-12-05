import { useState } from "react";
import clsx from "clsx";
import { Check, Copy, MapPin, Navigation } from "lucide-react";
import { CLUB_ADDRESS_LINE, CLUB_LOCATION, CLUB_MAP_URL } from "@/utils/clubLocation";
import { haptic } from "@/utils/haptic";
import { openExternalLink } from "@/utils/telegramApp";
import { toast } from "@/stores/useToastStore";

/**
 * «Как добраться» (05.12.2026): фото здания, адрес, этаж и зал, кнопки «На карте» и «Скопировать адрес».
 * После записи и в раскрытой карточке активной записи.
 */
export function ClubLocation({ className }: { className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CLUB_ADDRESS_LINE);
      haptic.ok();
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.info(CLUB_ADDRESS_LINE);
    }
  };
  return (
    <section aria-label="Как добраться" className={clsx("overflow-hidden rounded-[18px] border border-white/10 bg-app-elevated text-left", className)}>
      <div className="relative aspect-[2/1] w-full overflow-hidden bg-app-subtle">
        <img src={CLUB_LOCATION.photo} alt={`Здание клуба: ${CLUB_LOCATION.building}`} loading="lazy" className="absolute inset-0 size-full object-cover" />
        <span className="absolute left-3 top-3 rounded-[8px] bg-accent px-2 py-1 text-[12px] font-bold uppercase tracking-[0.06em] text-accent-foreground">Как добраться</span>
      </div>
      <div className="px-4 pb-4 pt-3">
        <p className="flex items-start gap-2 text-[15px] font-bold leading-snug text-fg">
          <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
          <span>
            {CLUB_LOCATION.city}, {CLUB_LOCATION.street}
            <span className="block font-semibold text-accent">{CLUB_LOCATION.building}</span>
          </span>
        </p>
        <p className="mt-1.5 pl-6 text-[13px] text-fg-2">{CLUB_LOCATION.place} — поднимайтесь на самый верх</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => (haptic.tap(), openExternalLink(CLUB_MAP_URL))}
            className="ds-press flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-3 text-[13px] font-semibold text-fg"
          >
            <Navigation aria-hidden className="size-4 text-accent" />
            На карте
          </button>
          <button
            type="button"
            onClick={copy}
            className="ds-press flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-3 text-[13px] font-semibold text-fg"
          >
            {copied ? <Check aria-hidden className="ds-pop size-4 text-accent" /> : <Copy aria-hidden className="size-4 text-accent" />}
            {copied ? "Скопировано" : "Скопировать адрес"}
          </button>
        </div>
      </div>
    </section>
  );
}
