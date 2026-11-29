/**
 * Уведомление администраторам о записи (N1): одно полное сообщение — что, когда, кто, все варианты.
 * И понятные причины, если бот не может написать (проверка уведомлений из админки).
 */
import { describe, expect, test } from 'bun:test';
import { bookerConfirmText, bookingNoticeText, type BookingNotice } from '../src/modules/booking/notify-text';
import { describeSendResult } from '../src/lib/telegram/format';

// сб, 25 октября 2026, 18:00–21:00 по Екатеринбургу (UTC+5)
const base: BookingNotice = {
  reason: 'created',
  serviceTitle: 'Игра Warhammer 40,000',
  startsAt: new Date('2026-10-25T13:00:00Z'),
  endsAt: new Date('2026-10-25T16:00:00Z'),
  createdAt: new Date('2026-10-23T22:47:00Z'),
  tableName: 'Стол 3',
  user: { telegramId: 123456789, firstName: 'Иван', lastName: 'Петров', username: 'ivan' },
  partySize: 1,
  details: { kind: 'wh_player', army: 'Orks', points: 2000, experienceLevel: 'player' },
  table: { occupied: 1, seats: 2 },
};

describe('bookingNoticeText', () => {
  test('игра за столом: вид, дата и время, стол, кто с Telegram ID, армия, очки, опыт, когда оформлено', () => {
    const t = bookingNoticeText(base);
    expect(t).toContain('Новая запись: Warhammer 40,000 — стол ждёт соперника (1/2)');
    expect(t).toContain('Услуга: Игра Warhammer 40,000');
    expect(t).toMatch(/Когда: .*25 октября, 18:00–21:00/);
    expect(t).toContain('Стол: Стол 3');
    expect(t).toContain('Кто: Иван Петров (@ivan) · Telegram ID: 123456789');
    expect(t).toContain('Армия: Orks');
    expect(t).toContain('Очки: 2000');
    expect(t).toContain('Игра: Warhammer 40,000');
    expect(t).toContain('Опыт: Игрок');
    expect(t).toMatch(/Оформлено: .*24 октября, 03:47/);
    expect(t).not.toContain('Мест:');
  });

  test('игра в заголовке: Kill Team, AoS (решение владельца 14.11.2026)', () => {
    const kt = bookingNoticeText({ ...base, details: { kind: 'wh_player', game: 'kt', army: 'Kommandos', points: null, experienceLevel: 'player' } });
    expect(kt.split('\n')[0]).toContain('Новая запись: Kill Team');
    expect(kt).toContain('Команда: Kommandos');
    const aos = bookingNoticeText({ ...base, details: { kind: 'wh_player', game: 'aos', army: 'Seraphon', points: 1000, experienceLevel: 'player' } });
    expect(aos.split('\n')[0]).toContain('Новая запись: Age of Sigmar');
  });

  test('стол собран', () => {
    expect(bookingNoticeText({ ...base, table: { occupied: 2, seats: 2 } })).toContain('стол собран (2/2)');
  });

  test('без стола (посещение клуба): заголовок «Новая запись», места, армия клуба', () => {
    const t = bookingNoticeText({
      ...base,
      serviceTitle: 'Посещение клуба',
      tableName: null,
      table: null,
      details: null,
      partySize: 3,
      seatClubArmyOptions: [true, false, true],
    });
    expect(t.split('\n')[0]).toBe('📅 <b>Новая запись: Посещение клуба</b>');
    expect(t).toContain('Мест: 3');
    expect(t).toContain('Армия клуба: 2 из 3 мест');
    expect(t).not.toContain('Стол:');
  });

  test('покраска: все поля формы и «нужна помощь»; отдельное сообщение, если помощь отметили позже', () => {
    const painting: BookingNotice = {
      ...base,
      serviceTitle: 'Покраска',
      tableName: null,
      table: null,
      partySize: 2,
      buyArmyOptions: [true, false],
      details: { kind: 'painting', faction: 'Necrons', model: 'Warriors', paintSource: 'club', needsHelp: false, comment: 'Первый раз <3' },
    };
    const t = bookingNoticeText(painting);
    expect(t).toContain('Фракция: Necrons');
    expect(t).toContain('Модель: Warriors');
    expect(t).toMatch(/Краски: \S/);
    expect(t).not.toContain('Нужна помощь');
    expect(t).toContain('Комментарий: Первый раз &lt;3');
    expect(t).toContain('Покупка армии: 1 из 2 мест');
    const help = bookingNoticeText({ ...painting, reason: 'help-requested', details: { ...painting.details!, needsHelp: true } as BookingNotice['details'] });
    expect(help.split('\n')[0]).toBe('🎨 <b>Покраска: нужна помощь</b>');
    expect(help).toContain('Нужна помощь: да');
  });

  test('покраска без фракции и модели (форма 30.11.2026): только краски и комментарий', () => {
    const t = bookingNoticeText({ ...base, serviceTitle: 'Покраска', table: null, tableName: null, details: { kind: 'painting', faction: '', model: '', paintSource: 'own', needsHelp: false, comment: 'Капитан Ультрамаринов' } } as BookingNotice);
    expect(t).not.toContain('Фракция');
    expect(t).not.toContain('Модель');
    expect(t).toContain('Комментарий: Капитан Ультрамаринов');
  });

  test('HTML экранируется в названиях и именах', () => {
    const t = bookingNoticeText({ ...base, serviceTitle: 'A&B', user: { ...base.user, firstName: '<b>X</b>', username: null } });
    expect(t).toContain('A&amp;B');
    expect(t).toContain('&lt;b&gt;X&lt;/b&gt;');
  });
});

describe('describeSendResult', () => {
  test('доставлено и каждая причина отказа объяснена по-русски', () => {
    expect(describeSendResult({ ok: true }).ok).toBe(true);
    expect(describeSendResult({ ok: false, reason: 'disabled' }).message).toContain('TELEGRAM_NOTIFICATIONS=off');
    expect(describeSendResult({ ok: false, reason: 'network', description: 'timeout' }).message).toContain('api.telegram.org');
    expect(describeSendResult({ ok: false, reason: 'telegram', status: 403, description: 'Forbidden: bot was blocked by the user' }).message).toContain('«Старт»');
    expect(describeSendResult({ ok: false, reason: 'telegram', status: 401 }).message).toContain('TELEGRAM_BOT_TOKEN');
    expect(describeSendResult({ ok: false, reason: 'telegram', status: 400 }).message).toContain('отклонил');
  });
});

describe('ограниченное время (B1)', () => {
  test('запись короче полной длительности — строка «Ограниченное время»', () => {
    const t = bookingNoticeText({ ...base, endsAt: new Date('2026-10-25T16:00:00Z'), fullMinutes: 240 });
    expect(t).toContain('Ограниченное время: 3 ч вместо 4 ч');
    expect(t).toMatch(/18:00–21:00/);
    expect(bookingNoticeText({ ...base, startsAt: new Date('2026-10-25T13:00:00Z'), endsAt: new Date('2026-10-25T17:00:00Z'), fullMinutes: 240 })).not.toContain('Ограниченное');
  });
});

test('Kill Team: «Игра: Kill Team», «Команда», без строки очков', () => {
  const t = bookingNoticeText({
    reason: 'created',
    serviceTitle: 'Игра',
    startsAt: new Date('2026-11-06T13:00:00Z'),
    endsAt: new Date('2026-11-06T17:00:00Z'),
    createdAt: new Date('2026-11-01T10:00:00Z'),
    user: { telegramId: 1, firstName: 'Аня' },
    partySize: 1,
    details: { kind: 'wh_player', game: 'kt', army: 'Pathfinders', points: null, experienceLevel: 'player' },
  });
  expect(t).toContain('Игра: Kill Team');
  expect(t).toContain("Команда: Pathfinders (T'au Empire)");
  expect(t).not.toContain('Очки');
});

describe('bookerConfirmText — подтверждение записавшемуся (13.11.2026)', () => {
  test('игра за столом: что, когда, стол, ждёт соперника; без данных о других игроках', () => {
    const t = bookerConfirmText(base);
    expect(t.split('\n')[0]).toBe('✅ <b>Вы записаны: Игра Warhammer 40,000</b>');
    expect(t).toMatch(/Когда: .*25 октября, 18:00–21:00/);
    expect(t).toContain('Стол: Стол 3');
    expect(t).toContain('Стол ждёт соперника');
    expect(t).not.toContain('Telegram ID');
  });
  test('стол собран; без стола — строк о столе и сопернике нет', () => {
    expect(bookerConfirmText({ ...base, table: { occupied: 2, seats: 2 } })).toContain('стол собран');
    const t = bookerConfirmText({ ...base, serviceTitle: 'Посещение <клуба>', tableName: null, table: null });
    expect(t).toContain('Посещение &lt;клуба&gt;');
    expect(t).not.toContain('Стол');
  });
});
