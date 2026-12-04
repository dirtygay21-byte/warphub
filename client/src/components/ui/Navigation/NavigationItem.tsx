import clsx from "clsx";
import { haptic } from "@/utils/haptic";

export default function NavigationItem({
  id,
  icon,
  title,
  isActive,
  onClick,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      id={id}
      onClick={() => {
        if (!isActive) haptic.select();
        onClick();
      }}
      className={clsx(
        "flex min-h-11 min-w-16 flex-col items-center justify-center gap-1 hover:cursor-pointer",
        isActive && "font-semibold text-accent",
        !isActive && "text-fg-2"
      )}
    >
      {/* значок выбранного раздела подпрыгивает при выборе (анимации 2.0) */}
      <div className={clsx("size-6", isActive && "ds-bounce")}>{icon}</div>
      <span className="text-xs">{title}</span>
    </button>
  );
}
