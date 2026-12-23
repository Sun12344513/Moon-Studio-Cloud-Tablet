import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FolderOpen,
  Gauge,
  KeyRound,
  LayoutDashboard,
  MonitorPlay,
  Settings,
  Sliders,
  Tablet,
  Terminal,
  UserCircle,
  Video,
  Wrench,
} from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';

export type NavSectionId =
  | 'dashboard'
  | 'my-device'
  | 'device-status'
  | 'android-stream'
  | 'device-controls'
  | 'file-manager'
  | 'screen-recording'
  | 'performance-center'
  | 'utilities'
  | 'system-logs'
  | 'guest-profile'
  | 'session-management'
  | 'settings';

interface SidebarProps {
  activeNav: NavSectionId;
  onSelectNav: (id: NavSectionId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  guestName: string;
  runtimeAvailable: boolean;
}

interface NavGroup {
  heading: string;
  items: {
    id: NavSectionId;
    label: string;
    icon: typeof LayoutDashboard;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'my-device', label: 'My Device', icon: Tablet },
      { id: 'device-status', label: 'Device Status', icon: Activity },
    ],
  },
  {
    heading: 'Device',
    items: [
      { id: 'android-stream', label: 'Android Stream', icon: MonitorPlay },
      { id: 'device-controls', label: 'Device Controls', icon: Sliders },
      { id: 'file-manager', label: 'File Manager', icon: FolderOpen },
    ],
  },
  {
    heading: 'Tools',
    items: [
      { id: 'screen-recording', label: 'Screen Recording', icon: Video },
      { id: 'performance-center', label: 'Performance Center', icon: Gauge },
      { id: 'utilities', label: 'Utilities', icon: Wrench },
      { id: 'system-logs', label: 'System Logs', icon: Terminal },
    ],
  },
  {
    heading: 'Account',
    items: [
      { id: 'guest-profile', label: 'Guest Profile', icon: UserCircle },
      { id: 'session-management', label: 'Session Management', icon: KeyRound },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

export function Sidebar({
  activeNav,
  onSelectNav,
  collapsed,
  onToggleCollapse,
  guestName,
  runtimeAvailable,
}: SidebarProps) {
  return (
    <aside
      aria-label="Primary navigation"
      className={`shrink-0 border-r border-[#24314B] bg-[#0D1424] flex flex-col transition-all duration-200 ${
        collapsed ? 'w-[72px]' : 'w-[256px]'
      }`}
    >
      <div className="h-16 px-4 border-b border-[#24314B] flex items-center justify-between gap-2">
        <BrandMark size="sm" compact={collapsed} />
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 rounded-lg text-[#8B97AB] hover:text-[#F5F7FB] hover:bg-[#121C30] transition-colors shrink-0"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.heading} className="space-y-1">
            {!collapsed && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-[#8B97AB]/80 uppercase">
                {group.heading}
              </div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNav(item.id)}
                  title={collapsed ? item.label : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-sm transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#2F8BFF]/15 text-[#F5F7FB] font-medium border border-[#2F8BFF]/30'
                      : 'text-[#8B97AB] hover:text-[#F5F7FB] hover:bg-[#121C30]/80 border border-transparent'
                  } ${collapsed ? 'justify-center px-0' : ''}`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#2F8BFF]' : 'text-[#8B97AB]'
                    }`}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-[#24314B]">
        {!collapsed ? (
          <div className="rounded-xl bg-[#121C30] border border-[#24314B] p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F5F7FB] truncate">{guestName}</span>
              <Cpu className="w-3.5 h-3.5 text-[#8B97AB] shrink-0" />
            </div>
            <p className="text-[11px] text-[#8B97AB] truncate">
              Galaxy Tab S7+ · {runtimeAvailable ? 'Runtime online' : 'Runtime offline'}
            </p>
          </div>
        ) : (
          <div
            className="flex justify-center py-1"
            title={`${guestName} · ${runtimeAvailable ? 'Runtime online' : 'Runtime offline'}`}
          >
            <UserCircle className="w-5 h-5 text-[#8B97AB]" />
          </div>
        )}
      </div>
    </aside>
  );
}
