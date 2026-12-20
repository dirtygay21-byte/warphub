import { experienceLabelOf, gameLabelOf, killTeamWithFaction, isPaintingDetails, isWhPlayerDetails, type ReservationDetails, gameHasPoints } from "@/apiUtils/booking";
import { useBookingOptions } from "@/hooks/useBookingOptions";
import { Brush, Gamepad2, HelpCircle, Medal, Palette, Shield, Swords } from "lucide-react";
import { DetailRow } from "./DetailRow";

/** Строки с армией/очками/опытом или данными покраски */
export function BookingDetailsRows({
  details,
}: {
  details: ReservationDetails | null | undefined;
}) {
  const options = useBookingOptions();

  if (isWhPlayerDetails(details)) {
    const game = details.game ?? "40k";
    return (
      <>
        <DetailRow
          icon={<Gamepad2 className="size-4" />}
          label="Игра"
          value={gameLabelOf(options, game)}
          isLoading={false}
        />
        {details.army ? (
          <DetailRow
            icon={<Shield className="size-4" />}
            label={game === "kt" ? "Команда" : game === "warcry" ? "Варбанда" : "Армия"}
            value={game === "kt" ? killTeamWithFaction(options, details.army) : details.army}
            isLoading={false}
          />
        ) : null}
        {details.comment ? <DetailRow icon={<HelpCircle className="size-4" />} label="Пожелание" value={details.comment} isLoading={false} /> : null}
        {details.points != null && gameHasPoints(game) && (
          <DetailRow
            icon={<Swords className="size-4" />}
            label={details.mode?"Лимит партии":"Очки"}
            value={String(details.points)}
            isLoading={false}
          />
        )}
        <DetailRow
          icon={<Medal className="size-4" />}
          label="Опыт"
          value={experienceLabelOf(options, details.experienceLevel)}
          isLoading={false}
        />
      </>
    );
  }

  if (isPaintingDetails(details)) {
    return (
      <>
        {details.faction && (
          <DetailRow
            icon={<Shield className="size-4" />}
            label="Фракция"
            value={details.faction}
            isLoading={false}
          />
        )}
        {details.model && (
          <DetailRow
            icon={<Brush className="size-4" />}
            label="Модель"
            value={details.model}
            isLoading={false}
          />
        )}
        <DetailRow
          icon={<Palette className="size-4" />}
          label="Краски"
          value={
            options.paintSources.find((s) => s.value === details.paintSource)
              ?.label ?? details.paintSource
          }
          isLoading={false}
        />
        {details.needsHelp && (
          <DetailRow
            icon={<HelpCircle className="size-4" />}
            label="Помощь"
            value="Нужна"
            isLoading={false}
          />
        )}
        {details.comment && (
          <DetailRow
            icon={<Brush className="size-4" />}
            label="Комментарий"
            value={details.comment}
            isLoading={false}
          />
        )}
      </>
    );
  }

  return null;
}
