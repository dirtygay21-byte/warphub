import { useRegistrationStageStore } from '@/stores/useRegistrationStageStore';
import { useReservationStore } from '@/stores/useReservationStore';
import type { OpenGame } from '@/apiUtils/booking';
import { haptic } from '@/utils/haptic';

export function useJoinGame() {
  const { setDisciplineId, setServiceId, setSelectedDate, setSelectedSlot, setPartyCount, setPrefillDetails } =
    useReservationStore();
  const { nextStage } = useRegistrationStageStore();

  return (g: OpenGame) => {
    haptic.tap();
    useReservationStore.getState().resetReservation();
    useRegistrationStageStore.getState().resetStages();
    const [y, m, d] = g.date.split('-').map(Number);
    setPrefillDetails(null);
    setDisciplineId(g.disciplineId);
    setServiceId(g.serviceId);
    setSelectedDate(new Date(y!, m! - 1, d!));
    setPartyCount(1);
    setSelectedSlot({
      kind: 'join',
      hostId: g.hostId,
      extraHours: g.extraHours,
      tableId: g.tableId,
      category: g.tableCategory,
      startsAt: g.startsAt,
      endsAt: g.endsAt,
      occupied: g.occupied,
      capacity: g.capacity,
      players: g.players,
    });
    nextStage();
    nextStage();
    nextStage();
  };
}
