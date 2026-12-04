import { Skeleton } from "@/components/ui/ds";

/** Заглушка, пока грузится экран: в стиле приложения, без текста «Загружаем…». */
export default function PageFallback() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 pt-6" aria-busy="true" aria-label="Загрузка">
      <Skeleton className="h-7 w-1/2" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}
