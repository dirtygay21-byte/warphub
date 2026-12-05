/**
 * Где клуб (05.12.2026, данные владельца): адрес, здание, этаж и фото здания.
 * Показывается в подтверждении записи и в раскрытой карточке активной записи («Мои записи»).
 */
export const CLUB_LOCATION = {
  city: "Екатеринбург",
  street: "ул. Красноармейская, 1",
  building: "гостиница «Большой Урал»",
  place: "6 этаж, конференц-зал",
  photo: "/img/club-building.jpg",
} as const;

/** Адрес одной строкой — для копирования и поиска на карте. */
export const CLUB_ADDRESS_LINE = `${CLUB_LOCATION.city}, ${CLUB_LOCATION.street}, ${CLUB_LOCATION.building}`;

/** Поиск адреса на Яндекс Картах (без своих координат — карта сама находит здание). */
export const CLUB_MAP_URL = `https://yandex.ru/maps/?text=${encodeURIComponent(`${CLUB_LOCATION.city}, ${CLUB_LOCATION.street}`)}`;
