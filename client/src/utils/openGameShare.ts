import type { OpenGame, WhPlayerDetails } from "@/apiUtils/booking";
import { formatClubDate, formatClubTimeRange } from "@/utils/clubTime";
import { shareToChat, WARPHUB_BOT_URL } from "@/utils/telegramApp";

export function gameTerms(player?: {mode?: WhPlayerDetails["mode"]; points?:number|null}) {
  return [player?.points ? "до " + player.points + " очков" : null,
    player?.mode === "league" ? "В лигу" : player?.mode === "friendly" ? "Без рейтинга" : null].filter(Boolean).join(" · ");
}

export function inviteToGame(g: Pick<OpenGame,"serviceTitle"|"startsAt"|"endsAt"|"hostId"> & {
  players?:OpenGame["players"]; player?:WhPlayerDetails;
}) {
  if (!g.hostId) return;
  const p = g.players?.[0];
  const game = g.player?.game;
  const title = p?.gameLabel || (game && ({"40k":"Warhammer 40,000",aos:"Age of Sigmar",kt:"Kill Team",warcry:"Warcry"})[game]) || g.serviceTitle;
  const text = ["Ищу соперника в WarpHub", [title,gameTerms(p ?? g.player)].filter(Boolean).join(" · "),
    formatClubDate(g.startsAt) + " · " + formatClubTimeRange(g.startsAt,g.endsAt)].join("\n");
  shareToChat(text, WARPHUB_BOT_URL+"?startapp=game_"+g.hostId);
}
