import { LoadingScreen } from "@/components/ui/ds";
import { Navigate } from "react-router-dom";
import { useAuthStore } from "@/stores/useAuthStore";

export default function ProtectedRoute({
  children,
}: {
  children: React.ReactNode;
}) {
  const isAdmin = useAuthStore((state) => state.isAdmin);
  const authChecked = useAuthStore((state) => state.authChecked);

  // Пока идёт вход через Telegram, права ещё неизвестны — ждём,
  // иначе админа выбросит на главную при открытии /admin напрямую.
  if (!isAdmin && !authChecked) {
    return (
      <LoadingScreen />
    );
  }

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  return children;
}
