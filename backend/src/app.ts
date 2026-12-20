import { clientMetrics } from './plugins/client-metrics';
import { publicRosterShares } from './modules/roster/shares';
import { offlineModule } from './modules/roster/offline';
import { cors } from '@elysiajs/cors';
import { Elysia } from 'elysia';
import { apiModels } from './lib/api-schemas';
import { apiModule } from './modules/api';
import { onlineGamesModule } from './modules/online-games';
import { dominatusAdminModule, dominatusModule } from './modules/dominatus';
import { adminModule } from './modules/admin';
import { authModule } from './modules/auth';
import { internalModule } from './modules/internal';
import { rosterAdminModule, rosterModule } from './modules/roster';
import { jwtPlugin } from './plugins/jwt-plugin';
import { opsGuard } from './plugins/ops-guard';
import { notificationOwnerIds } from './modules/notifications/broadcasts';
import { sendTelegramMessage } from './modules/notifications/service';
import { protectedOpenapiPlugin } from './plugins/swagger-auth-plugin';
import { openapiPlugin } from './plugins/openapi-plugin';

export function createApp() {
  return new Elysia()
    .use(protectedOpenapiPlugin(openapiPlugin))
    .model(apiModels)
    .use(
      cors({
        origin: true,
        credentials: true,
        allowedHeaders: [
          'Authorization',
          'Content-Type',
          'X-Internal-Token',
          'X-Telegram-User-Id',
        ],
      }),
    )
    // частота запросов и журнал ошибок сервера (аудит 04.12.2026): оповещение — владельцам уведомлений (BROADCAST_OWNER_IDS)
    .use(opsGuard({ alert: (text) => { for (const id of notificationOwnerIds()) void sendTelegramMessage(id, text, 'admin'); } }))
    .use(jwtPlugin)
    .get('/health', () => ({ ok: true }), {
      detail: {
        tags: ['Health'],
        summary: 'Проверка состояния',
        description: 'Возвращает `{ ok: true }`, если сервер работает.',
      },
    })
    .use(clientMetrics)
    .use(publicRosterShares)
    .use(authModule)
    .use(internalModule)
    .use(adminModule)
    .use(rosterAdminModule)
    .use(offlineModule)
    .use(rosterModule)
    .use(onlineGamesModule)
    .use(dominatusModule)
    .use(dominatusAdminModule)
    .use(apiModule);
}
