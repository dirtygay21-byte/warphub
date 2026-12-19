import { getAdminMe, type AdminArea, type AdminMe } from "@/apiUtils/admin";
import { useQuery } from "@tanstack/react-query";

const GAME_AREAS: AdminArea[] = ["40k", "aos", "kt", "warcry"];

/**
 * До получения роли не открываем административные разделы. Сервер проверяет каждый запрос.
 */
export function useAdminMe() {
  const query = useQuery({ queryKey: ["admin-me"], queryFn: getAdminMe, staleTime: 5 * 60_000 });
  const me: AdminMe | undefined = query.data;
  const full = me?.full === true;
  const has = (...areas: AdminArea[]) => full || areas.some((a) => me?.areas?.includes(a) === true);
  return {
    me,
    accessError: query.isError,
    retryAccess: query.refetch,
    full,
    has,
    hasGames: has(...GAME_AREAS),
    areaLabels: me && !me.full ? me.areas.map((a) => me.areaOptions.find((o) => o.value === a)?.label ?? a) : [],
  };
}
