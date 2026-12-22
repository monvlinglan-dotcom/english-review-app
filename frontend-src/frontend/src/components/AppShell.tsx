import { NavLink, Outlet } from "react-router-dom";
import { BookOpen, Headphones, House, Settings as SettingsIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Flame } from "@/components/duo";
import { useDashboard } from "@/lib/queries";
import { useSyncStatus, type SyncMode } from "@/lib/gas";

const SYNC_LABEL: Record<SyncMode, string> = { local: "本地模式", offline: "离线模式", syncing: "同步中…", online: "已云端同步" };
const SYNC_TONE: Record<SyncMode, string> = {
  local: "border-duo-line bg-white text-duo-muted",
  offline: "border-[#FFD8A8] bg-[#FFF4E5] text-[#B45309]",
  syncing: "border-[#84D8FF] bg-duo-blue-soft text-[#0369A1]",
  online: "border-[#B8F28B] bg-duo-green-soft text-[#1A5900]",
};

function SyncBadge({ className }: { className?: string }) {
  const st = useSyncStatus();
  const title =
    st.mode === "local"
      ? "未配置 Apps Script 链接，数据只保存在本机"
      : st.mode === "offline"
        ? `连不上 Apps Script，已改用本地数据${st.message ? `（${st.message}）` : ""}，恢复网络后自动补传`
        : st.mode === "online" && st.pending
          ? "有改动等待上传"
          : "";
  return (
    <NavLink
      to="/settings"
      title={title}
      data-testid="sync-status-badge"
      data-mode={st.mode}
      className={cn("inline-flex items-center gap-1.5 rounded-full border-2 px-2.5 py-0.5 text-[11px] font-extrabold", SYNC_TONE[st.mode], className)}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full bg-current", st.mode === "syncing" && "animate-pulse")} />
      {SYNC_LABEL[st.mode]}
      {st.mode === "offline" && <span className="font-semibold">· 已存本地</span>}
    </NavLink>
  );
}

const NAV = [
  { to: "/", label: "今日复习", icon: House, id: "home" },
  { to: "/shadowing", label: "跟读清单", icon: Headphones, id: "shadowing" },
  { to: "/library", label: "词库", icon: BookOpen, id: "library" },
  { to: "/settings", label: "设置", icon: SettingsIcon, id: "settings" },
];

export default function AppShell() {
  const { data, isError } = useDashboard();
  const streak = !isError && data ? data.streak : 0;
  return (
    <div className="min-h-dvh bg-duo-cream text-duo-ink md:flex">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r-2 border-duo-line bg-white px-4 py-6 md:flex lg:w-64">
        <div className="mb-8 flex items-center gap-2 px-2">
          <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="h-10 w-10 rounded-xl" />
          <div>
            <p className="font-heading text-xl font-black leading-none text-duo-green">口语复盘</p>
            <p className="mt-1 text-xs font-semibold text-duo-muted">每日美式口语闯关</p>
          </div>
        </div>
        <nav className="flex flex-col gap-1.5">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === "/"}
              data-testid={`nav-desktop-${n.id}`}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-2xl border-2 px-4 py-3 font-heading text-[15px] font-extrabold tracking-wide transition-colors",
                  isActive
                    ? "border-[#84D8FF] bg-duo-blue-soft text-duo-blue"
                    : "border-transparent text-duo-muted hover:bg-[#F7F7F7]",
                )
              }
            >
              <n.icon className="h-6 w-6" strokeWidth={2.4} />
              {n.label}
            </NavLink>
          ))}
        </nav>
        <SyncBadge className="mt-auto mb-3 self-start" />
        <div className="flex items-center gap-2 rounded-2xl border-2 border-duo-line px-4 py-3" data-testid="sidebar-streak">
          <Flame className="h-7 w-7" lit={streak > 0} />
          <span className="font-heading text-lg font-black text-duo-orange">{streak}</span>
          <span className="text-sm font-semibold text-duo-muted">天连胜</span>
        </div>
      </aside>

      <main className="min-w-0 flex-1 pb-safe-nav md:pb-10">
        <Outlet />
      </main>

      {/* Mobile bottom nav with safe-area */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-duo-line bg-white/95 backdrop-blur md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        data-testid="bottom-nav"
      >
        <SyncBadge className="absolute -top-3.5 right-3 shadow-sm" />
        <div className="mx-auto flex max-w-lg justify-around px-2 pt-1.5 pb-1">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === "/"}
              data-testid={`nav-${n.id}`}
              className={({ isActive }) =>
                cn(
                  "flex min-h-[52px] min-w-[64px] flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-2 text-[11px] font-bold transition-colors",
                  isActive ? "border-[#84D8FF] bg-duo-blue-soft text-duo-blue" : "border-transparent text-duo-muted",
                )
              }
            >
              <n.icon className="h-6 w-6" strokeWidth={2.4} />
              {n.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
