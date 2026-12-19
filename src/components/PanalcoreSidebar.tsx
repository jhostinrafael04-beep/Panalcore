import {
  Activity,
  Award,
  Bot,
  MessageSquareLock,
  Settings,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { CoreViewId, UserSummary } from '../types';

interface PanalcoreSidebarProps {
  activeView: CoreViewId;
  onSelectView: (view: CoreViewId) => void;
  user: UserSummary;
}

const CORE_MODULES: Array<{ id: CoreViewId; label: string; icon: typeof UserCheck }> = [
  { id: 'identidad', label: 'Identidad', icon: UserCheck },
  { id: 'certificado', label: 'Certificado', icon: Award },
  { id: 'permisos', label: 'Permisos', icon: ShieldCheck },
  { id: 'historial', label: 'Historial', icon: Activity },
  { id: 'agentes', label: 'Agentes', icon: Bot },
  { id: 'comunicaciones', label: 'Comunicaciones', icon: MessageSquareLock },
  { id: 'configuracion', label: 'Configuración', icon: Settings },
];

export function PanalcoreSidebar({
  activeView,
  onSelectView,
  user,
}: PanalcoreSidebarProps) {
  return (
    <aside className="w-[244px] shrink-0 bg-[#0F141B] border-r border-white/8 flex flex-col justify-between h-full">
      <div className="p-4">
        <div className="flex items-center gap-2.5 px-2.5 py-2 mb-6">
          <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <path
              d="M14 2L24.5 8V20L14 26L3.5 20V8L14 2Z"
              stroke="#E5A00D"
              strokeWidth="2"
              fill="rgba(217, 119, 6, 0.14)"
            />
            <path
              d="M14 8L19.5 11.2V17.6L14 20.8L8.5 17.6V11.2L14 8Z"
              fill="#E5A00D"
            />
          </svg>
          <span className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
            Panalcore
          </span>
        </div>

        <nav className="space-y-1" aria-label="Estructura de Panalcore">
          {CORE_MODULES.map(({ id, label, icon: Icon }) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectView(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#D97706]/15 text-[#FDE68A]'
                    : 'text-[#94A3B8] hover:text-[#E6EDF3] hover:bg-white/[0.04]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#E5A00D]' : 'text-[#6E7681]'}`} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-white/8 shrink-0">
        <div className="px-2">
          <p className="text-[13px] font-medium text-[#E6EDF3] truncate">{user.fullName}</p>
          <p className="text-xs text-[#8B949E] truncate">{user.email}</p>
        </div>
      </div>
    </aside>
  );
}
