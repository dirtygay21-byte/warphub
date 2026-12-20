import { create } from "zustand";
import type { AvailabilitySegment, SessionPlayer, WhPlayerDetails } from "@/apiUtils/booking";
import type { Reservation, Table } from "@/types";
import { getToday } from "@/utils/date";

/**
 * Выбранный слот:
 *  - new  — свободный стол, игрок начинает новую игру и выбирает время;
 *  - join — присоединение к игре 1/2, время фиксировано;
 *  - pool — общая вместимость (покраска, посещение клуба).
 */
export type SelectedSlot =
  | {
      kind: "new";
      plan?:{id:string;game:NonNullable<WhPlayerDetails["game"]>;points:number|null;mode:"friendly"|"league"};
      tableId: number;
      /** категория стола: задаёт список игр в анкете */
      category?: "wh" | "small";
      label: string;
      window: { startsAt: string; endsAt: string };
      segments: AvailabilitySegment[];
      capacity: number;
      /** B1: минимум для укороченной записи, минут */
      minMinutes?: number;
    }
  | {
      kind: "join";
      hostId?: string;
      extraHours?: number;
      tableId: number;
      category?: "wh" | "small";
      startsAt: string;
      endsAt: string;
      occupied: number;
      capacity: number;
      players: SessionPlayer[];
    }
  | {
      kind: "pool";
      window: { startsAt: string; endsAt: string };
      segments: AvailabilitySegment[];
      capacity: number;
      freeSeats: number;
      /** B1: минимум для укороченной записи, минут */
      minMinutes?: number;
    };

export type LastBooking = {
  cost?:number|null;
  player?: WhPlayerDetails;
  /** id записи — для файла календаря (15.11.2026) */
  id?: string;
  startsAt: string | null;
  endsAt: string | null;
  moved?: boolean;
  joined: boolean;
  partySize: number;
};

export type DndInitialView = "home" | "trial";

type ReservationStore = {
  receivedId: string | null;
  moving: Reservation | null;
  suggestedStart: string | null;
  disciplineId: number | null;
  serviceId: number | null;
  tableId: number | null;
  selectedDate: Date;
  selectedTable: Table | null;
  selectedSlot: SelectedSlot | null;
  partyCount: number;
  seatClubArmyOptions: boolean[];
  buyArmyOptions: boolean[];
  lastBooking: LastBooking | null;
  dndInitialView: DndInitialView;
  /** «Записаться снова» (15.11.2026): данные игрока из прошлой записи — подставляются в форму */
  prefillDetails: WhPlayerDetails | null;

  setDisciplineId: (id: number | null) => void;
  setServiceId: (id: number | null) => void;
  setTableId: (id: number | null) => void;
  setSelectedDate: (date: Date) => void;
  setSelectedTable: (table: Table | null) => void;
  setSelectedSlot: (slot: SelectedSlot | null) => void;
  setPartyCount: (count: number) => void;
  setSeatClubArmyOptions: (options: boolean[]) => void;
  setBuyArmyOptions: (options: boolean[]) => void;
  setLastBooking: (booking: LastBooking | null) => void;
  setDndInitialView: (view: DndInitialView) => void;
  setPrefillDetails: (details: WhPlayerDetails | null) => void;
  resetReservation: () => void;
};

export const useReservationStore = create<ReservationStore>((set) => ({
  receivedId: null,
  moving: null, suggestedStart: null,
  disciplineId: null,
  serviceId: null,
  tableId: null,
  selectedDate: getToday(),
  selectedTable: null,
  selectedSlot: null,
  partyCount: 1,
  seatClubArmyOptions: [],
  buyArmyOptions: [],
  lastBooking: null,
  dndInitialView: "home",
  prefillDetails: null,
  setDisciplineId: (id: number | null) =>
    set({
      disciplineId: id,
      serviceId: null,
      tableId: null,
      selectedTable: null,
      selectedSlot: null,
    }),
  setServiceId: (id: number | null) =>
    set({ serviceId: id, moving: null, suggestedStart: null, tableId: null, selectedTable: null, selectedSlot: null }),
  setTableId: (id: number | null) => set({ tableId: id }),
  setSelectedDate: (date: Date) =>
    set({ selectedDate: date, tableId: null, selectedTable: null, selectedSlot: null }),
  setSelectedTable: (table: Table | null) =>
    set({ selectedTable: table, tableId: table?.id ?? null }),
  setSelectedSlot: (slot: SelectedSlot | null) =>
    set({
      selectedSlot: slot,
      tableId: slot && slot.kind !== "pool" ? slot.tableId : null,
    }),
  setPartyCount: (count: number) => set({ partyCount: count }),
  setSeatClubArmyOptions: (options: boolean[]) =>
    set({ seatClubArmyOptions: options }),
  setBuyArmyOptions: (options: boolean[]) => set({ buyArmyOptions: options }),
  setLastBooking: (booking: LastBooking | null) => set({ lastBooking: booking }),
  setDndInitialView: (view: DndInitialView) => set({ dndInitialView: view }),
  setPrefillDetails: (details: WhPlayerDetails | null) => set({ prefillDetails: details }),
  resetReservation: () =>
    set({
      moving: null, suggestedStart: null,
      disciplineId: null,
      serviceId: null,
      tableId: null,
      selectedDate: getToday(),
      selectedTable: null,
      selectedSlot: null,
      partyCount: 1,
      seatClubArmyOptions: [],
      buyArmyOptions: [],
      lastBooking: null,
      dndInitialView: "home",
      prefillDetails: null,
    }),
}));
