export class OrderError extends Error {}
export type Product = { url: string; title: string; price: number; image: string | null; sku: string; availability: string };
export function productUrl(raw: string) {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new OrderError('Вставьте ссылку на товар Wako-Lab'); }
  if (u.protocol !== 'https:' || !['wako-lab.ru','www.wako-lab.ru'].includes(u.host) || u.username || u.password ||
      !/^\/product\/[a-z0-9_%-]+\/?$/i.test(u.pathname) || /%(2f|5c|2e|25)/i.test(u.pathname)) {
    throw new OrderError('Нужна ссылка https://wako-lab.ru/product/… без перехода на другой сайт');
  }
  return 'https://wako-lab.ru' + u.pathname.replace(/\/$/, '');
}
const plain = (s: unknown) => String(s || '').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').replace(/&quot;/g,'"').replace(/&amp;/g,'&').trim();
const attr = (s: string, key: string) => new RegExp('\\s'+key+'\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27)', 'i').exec(s)?.slice(1).find(Boolean);
export function parseProduct(url: string, html: string): Product {
  const meta = new Map<string,string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]+>/gi)) {
    const key = attr(tag,'property') || attr(tag,'itemprop') || attr(tag,'name');
    if (key && !meta.has(key)) meta.set(key,attr(tag,'content') || '');
  }
  let product;
  for (const [,body] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const obj = JSON.parse(body);
      product = [obj].flat().flatMap(v => v?.['@graph'] || v).find(v => v?.['@type'] === 'Product');
      if (product) break;
    } catch { continue; }
  }
  const offer = [product?.offers].flat()[0];
  if (offer?.['@type'] === 'AggregateOffer' && offer.lowPrice !== offer.highPrice || Array.isArray(product?.offers) && product.offers.length > 1)
    throw new OrderError('Несколько вариантов цены. Уточните конкретный товар у организатора.');
  const heading = plain(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const title = plain(product?.name || meta.get('og:title') || heading).split(/\s+[–—-]\s+купить|\s*\|\s*Wako/i)[0].slice(0,120);
  const raw = offer?.price ?? offer?.lowPrice ?? meta.get('product:price:amount') ?? meta.get('price') ?? heading.match(/купить за\s*([\d\s.,]+)\s*₽/i)?.[1];
  const price = Math.round(Number(String(raw).replace(/\s/g,'').replace(',','.'))*100);
  // Wako-Lab uses RUR in both AggregateOffer and its nested Offer for current ruble prices.
  const variants = Array.isArray(offer?.offers) ? offer.offers : [];
  const currencies = [offer?.priceCurrency, meta.get('product:price:currency'), ...variants.map((v: {priceCurrency?:string} | null) => v?.priceCurrency)];
  const foreignCurrency = currencies.some(code => code != null && !/^RU[BR]$/i.test(String(code).trim()));
  if (!title || !Number.isSafeInteger(price) || price < 1 || price > 100000000 || foreignCurrency)
    throw new OrderError('Магазин не вернул название или точную цену в рублях. Проверьте ссылку и повторите позже.');
  const availability = String(offer?.availability || (variants.length === 1 && variants[0]?.availability) || meta.get('product:availability') || '').split('/').pop() || '';
  if (/out.?of.?stock|discontinued|sold.?out/i.test(availability)) throw new OrderError('Сейчас товара нет в наличии');
  let image = null;
  try {
    const img = [product?.image].flat()[0];
    const src = img?.url || img || meta.get('og:image');
    if (src) {
      const u = new URL(src,url);
      if (u.protocol === 'https:' && !u.username && !u.password && (u.hostname === 'cdn.insales-shop.ru' || /(^|\.)(wako-lab\.ru|insales\.ru|insales-cdn\.com|insales-cdn\.ru)$/.test(u.hostname))) image = u.href;
    }
  } catch { /* Optional image */ }
  return {url,title,price,image,sku:plain(product?.sku || meta.get('sku')).slice(0,50),availability:availability.slice(0,40)};
}
const cache = new Map<string,{until:number; data:Product}>();
let busy = 0;
export async function fetchProduct(raw:string) {
  const url = productUrl(raw);
  const hit = cache.get(url);
  if (hit && hit.until > Date.now()) return hit.data;
  if (busy >= 6) throw new OrderError('Магазин занят. Повторите через минуту.');
  busy++;
  try {
    const res = await fetch(url,{signal:AbortSignal.timeout(8500), redirect:'error',headers:{Accept:'text/html'}});
    if (!res.ok || !res.body) throw new Error();
    const reader = res.body.getReader(), decoder = new TextDecoder();
    let html = '';
    try {
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        html += decoder.decode(value,{stream:true});
        if (html.length > 3000000) throw new Error();
      }
    } finally { await reader.cancel(); }
    const data = parseProduct(url, html + decoder.decode());
    if (cache.size >= 300) cache.delete(cache.keys().next().value!);
    cache.set(url,{until:Date.now()+60000,data});
    return data;
  } catch (e) {
    if (e instanceof OrderError) throw e;
    throw new OrderError('Нет ответа от Wako-Lab. Проверьте ссылку и повторите позже.');
  } finally { busy--; }
}
export function amounts(items: {price:number; qty:number}[], discount:number) {
  const subtotal = items.reduce((sum,i)=>sum+i.price*i.qty,0);
  return {subtotal,total:Math.round(subtotal*(100-discount)/100)};
}
