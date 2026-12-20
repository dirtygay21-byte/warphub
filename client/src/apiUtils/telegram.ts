import { measure } from "@/utils/clientMetrics";
import { useAuthStore } from "@/stores/useAuthStore";
import type { TelegramAuthResponse } from "@/types";

export async function validateInitData(
  initDataRaw: string,
): Promise<TelegramAuthResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(
      `${import.meta.env.VITE_BACKEND_API_URL}/auth/telegram`,
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ initData: initDataRaw }),
      },
    );

    if (!response.ok) {
      throw new Error("Telegram auth failed");
    }

    const data = (await response.json()) as TelegramAuthResponse;

    useAuthStore.getState().setUser(data.user);
    useAuthStore.getState().setToken(data.token);
    measure("auth_ready");
    return data;
  } catch (error) {
    measure("auth_failed");
    throw error;
  } finally { clearTimeout(timeout); }
}
