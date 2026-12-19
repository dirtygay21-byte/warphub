import { RefreshCw } from "lucide-react";
import { DsButton } from "./ds";

type Props = { message: string; retry: () => unknown; busy?: boolean; label?: string };

export function RetryNotice({ message, retry, busy, label = "Повторить" }: Props) {
  return (
    <div role="status" className="my-3 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-white/10 bg-app-elevated p-4 text-fg">
      <span className="min-w-[140px] flex-1 text-[15px]">{message}</span>
      <DsButton disabled={busy} onClick={() => void retry()}>
        <RefreshCw size={16} aria-hidden /> {busy ? "Обновляем…" : label}
      </DsButton>
    </div>
  );
}
