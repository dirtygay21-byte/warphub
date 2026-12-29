import {test,expect} from 'bun:test';
import {productUrl,parseProduct,amounts} from '../src/modules/orders/catalog';
import {parseDateParam,isDateAllowed,getClubSessionBounds} from '../src/modules/booking/rules';

test('New Year 2027 uses calendar dates, not recurring weekdays',()=>{
  for(let day=1;day<=10;day++){
    const date=parseDateParam('2027-01-'+String(day).padStart(2,'0'));
    expect(isDateAllowed(date,[7])).toBe(day>=6);
    if(day>=6)expect(getClubSessionBounds(date).openAt.getUTCHours()).toBe(7);
  }
  expect(isDateAllowed(parseDateParam('2027-01-11'))).toBe(false);
  expect(getClubSessionBounds(parseDateParam('2027-01-15')).openAt.getUTCHours()).toBe(15);
});
test('catalog accepts product pages only',()=>{
  const url=productUrl('https://wako-lab.ru/product/indomitus-task-force?utm_source=vk');
  expect(url).toBe('https://wako-lab.ru/product/indomitus-task-force');
  for(const u of ['http://wako-lab.ru/product/a','https://example.com/product/a','https://wako-lab.ru/collection/all']) expect(()=>productUrl(u)).toThrow();
  expect(parseProduct(url,'<title>Indomitus Task Force – купить за 8 560 ₽ | Wako-Lab</title>').price).toBe(856000);
  expect(parseProduct(url,'<script type="application/ld+json">{"@type":"Product","name":"Box","offers":{"price":"123.45","priceCurrency":"RUB"}}</script>').price).toBe(12345);
  expect(()=>parseProduct(url,'<title>No price</title>')).toThrow();
  expect(amounts([{price:856000,qty:2}],25)).toEqual({subtotal:1712000,total:1284000});
});
