import { getInitData } from "@/utils/telegramLaunch";
import { measure } from "@/utils/clientMetrics";
import { useMiniAppResume } from "@/hooks/useMiniAppResume";
import { useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { validateInitData } from "@/apiUtils/telegram";
import { storageUnavailable } from "@/apiUtils/authToken";
import { getAdminMe } from "@/apiUtils/admin";
import { ApiError } from "@/apiUtils/general";
import { useAuthStore } from "@/stores/useAuthStore";
import { RetryNotice } from "./ui/RetryNotice";
import { LoadingScreen } from "./ui/ds";

export default function TelegramInitializer({ children }: { children: ReactNode }) {
  useMiniAppResume();
  const initData = getInitData();
  const login = useQuery({
    queryKey: ["telegram-init-data"],
    queryFn: () => validateInitData(initData),
    enabled: Boolean(initData), retry: false, staleTime: Infinity,
  });
  const role = useQuery({
    queryKey: ["admin-me"], queryFn: getAdminMe, enabled: login.isSuccess,
    retry: false, staleTime: 300000, refetchOnWindowFocus: false,
  });
  const { setIsAdmin, setAuthChecked, authChecked, isAdmin } = useAuthStore();
  const denied = role.error instanceof ApiError && role.error.status === 403;
  const ready = !initData || (login.isSuccess && !role.isPending);
  useEffect(() => {
    if (initData) setIsAdmin(role.isSuccess);
    setAuthChecked(ready);
  }, [initData, ready, role.isSuccess, setAuthChecked, setIsAdmin]);

  useEffect(() => {
    if (ready && initData) measure("ready");
  }, [initData, ready]);
  if (initData && login.isError) return (
    <div className="p-5"><RetryNotice message="Не удалось войти через Telegram" retry={login.refetch} busy={login.isFetching} /></div>
  );
  if (initData && (!ready || !authChecked || role.isSuccess !== isAdmin)) return <LoadingScreen />;
  if (role.isError && !denied && location.pathname.includes("/admin")) return (
    <div className="p-5"><RetryNotice message="Не удалось проверить права администратора" retry={role.refetch} busy={role.isFetching} /></div>
  );
  return <>
    {storageUnavailable() && <p role="status" className="bg-app-elevated p-3 text-center text-sm text-warn">
      Хранилище недоступно. Скопируйте важные изменения перед выходом.
    </p>}
    {children}
  </>;
}
