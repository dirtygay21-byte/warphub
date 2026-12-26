import { getInitData } from "@/utils/telegramLaunch";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import ProtectedRoute from "@/components/ProtectedRoute";
import TelegramInitializer from "@/components/TelegramInitializer";
import TanstackProvider from "@/apiUtils/provider";
import EffectsRoot from "@/components/EffectsRoot";
import MainLayout from "@/layouts/MainLayout";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import Toaster from "@/components/ui/ds/Toaster";
import { Suspense } from "react";
import PageFallback from "@/components/PageFallback";
import { lazyPage } from "@/utils/lazyPage";

// Экраны грузятся отдельными файлами при первом открытии (аудит 04.12.2026): в стартовой загрузке — оболочка, главная и запись.
const AdminLayout = lazyPage(() => import("@/layouts/AdminLayout"));
const AdminReservations = lazyPage(() => import("@/components/pages/Admin/Reservations"));
const AdminSupporters = lazyPage(() => import("@/components/pages/Admin/Supporters/AdminSupporters"));
const AdminDominatus = lazyPage(() => import("@/components/pages/Admin/Dominatus/AdminDominatus"));
const ContentManagment = lazyPage(() => import("@/components/pages/Admin/ContentManagment"));
const AdminWarhammer = lazyPage(() => import("@/components/pages/Admin/Warhammer/AdminWarhammer"));
const AdminDnd = lazyPage(() => import("@/components/pages/Admin/Dnd/AdminDnd"));
const AdminRewards = lazyPage(() => import("@/components/pages/Admin/Rewards/AdminRewards"));
const AdminNotifications = lazyPage(() => import("@/components/pages/Admin/Notifications/AdminNotifications"));
const ClubAnalytics = lazyPage(() => import("@/components/pages/Admin/ClubAnalytics"));
const AdminPricing = lazyPage(() => import("@/components/pages/Admin/Pricing/AdminPricing"));
const RunnerGame = lazyPage(() => import("@/components/games/RunnerGame"));
const DiceGame = lazyPage(() => import("@/components/games/DiceGame"));
const EggGame = lazyPage(() => import("@/components/games/EggGame"));
const GamesLayout = lazyPage(() => import("@/layouts/GamesLayout"));
const LeaguePage = lazyPage(() => import("@/components/pages/League/LeaguePage"));
const TournamentPage = lazyPage(() => import("@/components/pages/Tournament/TournamentPage"));
const AdminTournament = lazyPage(() => import("@/components/pages/Admin/Tournament/AdminTournament"));
const Reservation = lazyPage(() => import("@/components/pages/Reservations/Reservation"));
const News = lazyPage(() => import("@/components/pages/News/News"));
const Profile = lazyPage(() => import("@/components/pages/Profile/Profile"));
const SharedRosterPage = lazyPage(() => import("@/features/roster/ui/SharedRosterPage"));
const RosterPage = lazyPage(() => import("@/components/pages/Roster/RosterPage"));
const AdminRoster = lazyPage(() => import("@/components/pages/Admin/Roster/AdminRoster"));
const AdminAdmins = lazyPage(() => import("@/components/pages/Admin/Admins/AdminAdmins"));
const GamesHub = lazyPage(() => import("@/components/games/GamesHub"));
const MyRewards = lazyPage(() => import("@/components/games/GamesHub").then((m) => ({ default: m.MyRewards })));
const CardsGame = lazyPage(() => import("@/components/games/CardsGame"));
const CardCollection = lazyPage(() => import("@/components/games/CardsGame").then((m) => ({ default: m.CardCollection })));
const TutorialHub = lazyPage(() => import("@/components/tutorial/TutorialPages").then((m) => ({ default: m.TutorialHub })));
const TutorialViewer = lazyPage(() => import("@/components/tutorial/TutorialPages").then((m) => ({ default: m.TutorialViewer })));
const TutorialRound = lazyPage(() => import("@/components/tutorial/TutorialPages").then((m) => ({ default: m.TutorialRound })));

export default function App() {
  const start = new URLSearchParams(getInitData()).get('start_param');
  const shared = start?.match(/^roster_([a-f0-9-]{36})$/i)?.[1];
  return (
    <TanstackProvider>
      <EffectsRoot>
        <TelegramInitializer>

        <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <AppErrorBoundary>
          <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/roster/shared/:id" element={<SharedRosterPage />} />
            <Route path="/" element={shared ? <Navigate replace to={"/roster/shared/" + shared}/> : <MainLayout />}>
              <Route path="reservations" element={<Reservation />} />
              <Route path="news" element={<News />} />
              <Route path="profile" element={<Profile />} />
            </Route>

            <Route path="/roster" element={<RosterPage />} />

            <Route path="/games" element={<GamesLayout />}>
              <Route index element={<GamesHub />} />
              <Route path="rewards" element={<MyRewards />} />
              <Route path="runner" element={<RunnerGame />} />
              <Route path="dice" element={<DiceGame />} />
              <Route path="egg" element={<EggGame />} />
              <Route path="cards" element={<CardsGame />} />
              <Route path="cards/collection" element={<CardCollection />} />
            </Route>

            {/* клубная лига (этап 3, 15.11.2026) — полноэкранный каркас без нижнего меню */}
            <Route path="/league" element={<GamesLayout />}>
              <Route index element={<LeaguePage />} />
            </Route>
            {/* турнир ивента (этап 4) */}
            <Route path="/tournament/:eventId" element={<GamesLayout />}>
              <Route index element={<TournamentPage />} />
            </Route>

            {/* «Как играть» — тот же полноэкранный каркас без нижнего меню, что у мини-игр */}
            <Route path="/learn" element={<GamesLayout />}>
              <Route index element={<TutorialHub />} />
              <Route path=":game" element={<TutorialViewer />} />
              <Route path=":game/round" element={<TutorialRound />} />
            </Route>

            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminReservations />} />
              <Route path="analytics" element={<ClubAnalytics />} />
              <Route path="pricing" element={<AdminPricing />} />
              <Route path="content" element={<ContentManagment />} />
              <Route path="warhammer" element={<AdminWarhammer />} />
              <Route path="tournament/:eventId" element={<AdminTournament />} />
              <Route path="dnd" element={<AdminDnd />} />
              <Route path="roster" element={<AdminRoster />} />
              <Route path="rewards" element={<AdminRewards />} />
              <Route path="notifications" element={<AdminNotifications />} />
              <Route path="admins" element={<AdminAdmins />} />
              <Route path="supporters" element={<AdminSupporters />} />
              <Route path="dominatus" element={<AdminDominatus />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
          </AppErrorBoundary>
        </BrowserRouter>
        </TelegramInitializer>
        <Toaster />
      </EffectsRoot>
    </TanstackProvider>
  );
}
