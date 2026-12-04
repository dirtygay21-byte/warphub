import { LoadingBlock } from "@/components/ui/ds";

/** Заглушка, пока грузится экран: в стиле приложения, без текста «Загружаем…». */
export default function PageFallback() {
  return <LoadingBlock rows={3} className="px-4 pt-6" />;
}
