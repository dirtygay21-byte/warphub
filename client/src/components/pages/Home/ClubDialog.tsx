import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export function ClubDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="ds-sheet fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-32px)] max-w-sm overflow-y-auto rounded-[20px] border border-white/10 bg-app-elevated p-0 text-fg shadow-xl backdrop:bg-black/75"
    >
      <div className="space-y-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-[22px] leading-tight font-semibold uppercase">{title}</h2>
          <button
            type="button"
            className="ds-hit grid place-items-center text-fg-2"
            aria-label="Закрыть"
            onClick={close}
          >
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}

export const primary =
  'ds-press min-h-11 w-full rounded-[14px] bg-accent px-3 py-2 font-bold text-accent-foreground disabled:opacity-50';
export const secondary =
  'ds-press min-h-11 w-full rounded-[14px] bg-white/[0.07] px-3 py-2 text-sm font-semibold disabled:opacity-50';
