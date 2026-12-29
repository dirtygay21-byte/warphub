import { appendCharges, getChargeCatalog, type ReservationPricing } from "@/apiUtils/pricing";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { billPreview } from "./billPreview";

const rub = (value: number) => value.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " ₽";
const button = "min-h-11 rounded-xl border border-white/15 px-3 text-sm font-semibold disabled:opacity-40";
const primary = "min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-foreground disabled:opacity-40";

export function AddServices({ bill, onUpdated }: {
  bill: ReservationPricing;
  onUpdated: (bill: ReservationPricing) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const catalog = useQuery({ queryKey: ["admin-charge-catalog"], queryFn: getChargeCatalog, enabled: open });
  const items = catalog.data ?? [];
  const selected = items.filter(item => cart[item.id] > 0);
  const lines = selected.map(item => ({ catalogId: item.id, share: cart[item.id], unitPrice: item.unitPrice }));
  const preview = billPreview(bill, lines);
  const limit = 10 - (bill.charges?.length ?? 0);
  const save = useMutation({
    retry: false,
    mutationFn: () => appendCharges(bill, lines, preview.total),
    meta: { success: "Услуги добавлены в счёт" },
    onSuccess: data => {
      onUpdated(data);
      ref.current?.close();
    },
  });
  const change = (id: string, value: number) => setCart(old => ({ ...old, [id]: Math.min(10, Math.max(0, value)) }));
  const visible = items.filter(i => i.title.toLowerCase().includes(filter.trim().toLowerCase()));
  return <div className="p-3">
    <button type="button" className={primary + " w-full"} disabled={limit <= 0}
      onClick={() => {
        save.reset();
        setCart({});
        setFilter("");
        setOpen(true);
        ref.current?.showModal();
      }}>{limit > 0 ? "+ Добавить услуги" : "В счёте уже 10 позиций"}</button>
    <dialog ref={ref} aria-label="Добавить услуги" onClose={() => setOpen(false)}
      onCancel={e => { if (save.isPending) e.preventDefault(); }}
      onClick={e => e.stopPropagation()}
      className="m-auto w-[94vw] max-w-lg rounded-2xl border border-white/10 bg-[#15171a] text-white backdrop:bg-black/75">
      <div className="flex max-h-[86dvh] flex-col">
        <div className="space-y-2 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Добавить услуги</h3>
            <button type="button" className={button} disabled={save.isPending} onClick={() => ref.current?.close()}>Отмена</button>
          </div>
          <input type="search" aria-label="Поиск по услугам" placeholder="Поиск по услугам" value={filter}
            className="min-h-11 w-full rounded-xl bg-field px-3" onChange={e => setFilter(e.target.value)} />
        </div>
        <div className="min-h-0 flex-auto divide-y divide-white/10 overflow-y-auto overscroll-contain px-4">
          {catalog.isLoading && <p>Загружаем цены…</p>}
          {catalog.isError && <button type="button" className={button} onClick={() => void catalog.refetch()}>Повторить загрузку цен</button>}
          {catalog.isSuccess && !visible.length && <p>Услуг с таким названием нет</p>}
          {visible.map(item => {
            const count = cart[item.id] || 0;
            return <div key={item.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0 text-sm">{item.title}
                <p className="text-xs text-fg-2">{rub(item.unitPrice)}{count > 0 && " × " + count + " = " + rub(count * item.unitPrice)}</p>
                {(bill.charges?.some(c => c.title === item.title) || (item.id === "army:1000" && bill.armyRentalAmount > 0)) && <span className="text-xs text-warn">Уже есть в счёте</span>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {count > 0 && <>
                  <button type="button" aria-label={"Убрать " + item.title} className={button} disabled={save.isPending} onClick={() => change(item.id, count - 1)}>−</button>
                  <span>{count}</span>
                </>}
                <button type="button" aria-label={"Добавить " + item.title} className={count ? primary : button}
                  disabled={save.isPending || count >= 10 || (!count && lines.length >= limit)}
                  onClick={() => change(item.id, count + 1)}>+</button>
              </div>
            </div>;
          })}
        </div>
        <footer className="space-y-2 border-t border-white/10 p-4 text-sm" aria-live="polite">
          {selected.length > 0 && <p className="max-h-16 overflow-auto text-xs">{selected.map(i => i.title + " × " + cart[i.id]).join(" · ")}</p>}
          <p>Добавлено на {rub(preview.added)} · Скидки {rub(preview.discount)}</p>
          <p>Итого {rub(preview.total)} · Внесено {rub(bill.paidAmount)}</p>
          <p className="text-lg font-semibold">{preview.balance < 0 ? "Переплата " : "К оплате "}{rub(Math.abs(preview.balance))}</p>
          {lines.length >= limit && <p className="text-xs text-warn">Выбрано максимум позиций для этого счёта</p>}
          {save.isError && <p role="alert" className="text-warn">{save.error.message} Проверьте счёт перед повторной отправкой.</p>}
          <button type="button" className={primary + " w-full"} disabled={save.isPending || catalog.isFetching || catalog.isError || !lines.length || lines.length > limit}
            onClick={() => save.mutate()}>{save.isPending ? "Сохраняем…" : "Добавить в счёт"}</button>
        </footer>
      </div>
    </dialog>
  </div>;
}
