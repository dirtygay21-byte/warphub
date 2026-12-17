export function BuilderTitle({ subtitle = 'Ростеры и игры' }: { subtitle?: string }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-fg-3">{subtitle}</p>
      <h1 className="font-display mt-1 text-[32px] font-bold uppercase leading-none">
        Warp<span className="text-accent">Builder</span>
      </h1>
    </div>
  );
}
