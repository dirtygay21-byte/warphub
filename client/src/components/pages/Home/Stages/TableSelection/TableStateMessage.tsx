import type { ReactNode } from "react";

export default function TableStateMessage({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-app-elevated px-4 py-5 text-sm text-fg-2">
      {children}
    </div>
  );
}
