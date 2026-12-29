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

test('Wako-Lab kit uses RUR and a nested variant, with a price in rubles', () => {
  const url = 'https://wako-lab.ru/product/disciples-of-the-nekrosor';
  const image = 'https://cdn.insales-shop.ru/images/products/1/5041/3415528369/kit.jpg';
  const page = (currency = 'RUR', nested = currency, stock = 'InStock', highPrice = '6890.0') =>
    '<script type="application/ld+json">' + JSON.stringify({
      '@type':'Product', name:'Disciples of the Nekrosor', sku:'K185', image,
      offers:{'@type':'AggregateOffer', lowPrice:'6890.0', highPrice, priceCurrency:currency,
        offers:[{'@type':'Offer', priceCurrency:nested, price:'6890.0', availability:'https://schema.org/'+stock}]}
    }) + '</script>';
  const kit = parseProduct(url, page());
  expect(kit).toEqual({url, title:'Disciples of the Nekrosor', price:689000, sku:'K185', image, availability:'InStock'});
  expect(amounts([{price:kit.price, qty:1}],25).total).toBe(516750);
  expect(parseProduct(url, page('RUB')).price).toBe(kit.price);
  expect(parseProduct(url, page().replace('cdn.insales-shop.ru','cdn.insales-shop.ru.example.org')).image).toBeNull();
  expect(() => parseProduct(url, page('USD'))).toThrow();
  expect(() => parseProduct(url, page('RUR','EUR'))).toThrow();
  expect(() => parseProduct(url, page('RUR','RUR','OutOfStock'))).toThrow();
  expect(() => parseProduct(url, page('RUR','RUR','InStock','7000.0'))).toThrow();
});
