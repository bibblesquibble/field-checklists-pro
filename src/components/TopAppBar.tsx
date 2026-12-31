import React from 'react';
import { ClipboardCheck, FolderClock, Settings, User } from 'lucide-react';
import { useChecklistStore } from '../store/useChecklistStore';

export interface TopAppBarProps {
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  historyCount: number;
}

export const TopAppBar: React.FC<TopAppBarProps> = ({
  onOpenHistory,
  onOpenSettings,
  historyCount,
}) => {
  const { profile } = useChecklistStore();
  const { template, pilotBrieferName, defaultInitials } = profile;

  const userDisplay = pilotBrieferName.trim() || defaultInitials.trim();

  return (
    <header
      className="w-full bg-[#0f1f38] text-white shadow-md border-b border-slate-700/60"
      style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)' }}
    >
      <div className="max-w-5xl mx-auto px-3 pb-2.5 flex items-center justify-between gap-2 min-w-0">
        {/* Brand / Auto-trimmed Company Logo inside solid white rounded badge */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {template.companyLogoDataUrl ? (
            <div className="bg-white rounded-lg px-2 py-1 h-10 max-w-[140px] flex items-center justify-center shrink-0 shadow-sm">
              <img
                src={template.companyLogoDataUrl}
                alt={template.companyName || 'Company Logo'}
                className="max-h-8 max-w-[124px] w-auto h-auto object-contain block"
              />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-6 h-6 text-sky-300" aria-hidden="true" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <h1 className="text-sm sm:text-base font-extrabold tracking-tight leading-tight truncate">
              Field Checklists Pro
            </h1>
            <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
              {!template.companyLogoDataUrl &&
                template.companyName &&
                template.companyName !== 'Your Company' && (
                  <span className="text-[11px] text-slate-300 truncate">
                    {template.companyName}
                  </span>
                )}
              {userDisplay && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] font-semibold text-sky-100 max-w-full truncate"
                  title={`Active User: ${userDisplay}`}
                >
                  <User className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{userDisplay}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Action Buttons (>= 44px touch targets) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenHistory}
            aria-label={`Saved checklists (${historyCount})`}
            className="relative min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-lg bg-white/10 hover:bg-white/20 active:bg-white/25 border border-white/20 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <FolderClock className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Saved</span>
            {historyCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-sky-400 text-[#0f1f38] text-[11px] font-extrabold">
                {historyCount > 99 ? '99+' : historyCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Setup and Settings"
            className="min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-lg bg-white/10 hover:bg-white/20 active:bg-white/25 border border-white/20 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Setup</span>
          </button>
        </div>
      </div>
    </header>
  );
};

export default TopAppBar;
