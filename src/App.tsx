import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ClipboardCheck, Info, Plane, X } from 'lucide-react';
import { TopAppBar } from './components/TopAppBar';
import { HistoryModal } from './components/HistoryModal';
import { SettingsModal } from './components/SettingsModal';
import { JobBriefingTab } from './components/JobBriefingTab';
import { UasPreflightTab } from './components/UasPreflightTab';
import { initShareIntentListener, resolveSharedLocation } from './services/shareIntent';
import { useChecklistStore } from './store/useChecklistStore';

export default function App() {
  const {
    activeTab,
    setActiveTab,
    history,
    device,
    statusBanner,
    setStatusBanner,
    clearStatusBanner,
    applySharedLocation,
    refreshDeviceLocation,
  } = useChecklistStore();

  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const initialGpsRanRef = useRef(false);

  // Wire Android / Capacitor / Web share intent listener for shared Google Maps links & pins
  useEffect(() => {
    const cleanup = initShareIntentListener((rawText) => {
      void (async () => {
        setStatusBanner('Resolving shared location...');
        try {
          const resolved = await resolveSharedLocation(rawText);
          if (resolved) {
            await applySharedLocation(resolved.lat, resolved.lon, resolved.label, 'shared-pin');
          } else {
            setStatusBanner('Could not extract coordinates from shared link.');
          }
        } catch {
          setStatusBanner('Unable to resolve shared location.');
        }
      })();
    });

    return cleanup;
  }, [applySharedLocation, setStatusBanner]);

  // Single non-blocking initial GPS + weather check on mount when no location is set yet
  useEffect(() => {
    if (initialGpsRanRef.current) return;
    initialGpsRanRef.current = true;

    const hasLocation =
      device.latitude !== null && device.longitude !== null && Boolean(device.locationLabel.trim());
    if (hasLocation) return;

    const isNative = Capacitor.isNativePlatform();
    const hasBrowserGeo =
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator &&
      typeof navigator.geolocation?.getCurrentPosition === 'function';

    if (!isNative && !hasBrowserGeo) return;

    void refreshDeviceLocation({
      fetchWeather: true,
      fetchAirspace: true,
      silent: true,
    });
  }, [device.latitude, device.longitude, device.locationLabel, refreshDeviceLocation]);

  // Auto-dismiss transient status banners after 6 seconds
  useEffect(() => {
    if (!statusBanner) return;
    const timer = window.setTimeout(() => {
      clearStatusBanner();
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [statusBanner, clearStatusBanner]);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-slate-100 text-slate-900 flex flex-col">
      {/* Top Dark-Navy App Bar */}
      <TopAppBar
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        historyCount={history.length}
      />

      {/* Primary Two-Tab Navigation — Strictly Equal Width, >= 48px Height, Zero Coupling */}
      <nav
        aria-label="Primary Checklists"
        className="sticky top-0 z-30 w-full bg-[#0f1f38] border-b-2 border-slate-700 shadow-sm"
      >
        <div
          role="tablist"
          aria-label="Checklist Selector"
          className="mx-auto max-w-5xl grid grid-cols-2 gap-1.5 px-2.5 py-2"
        >
          <button
            type="button"
            role="tab"
            id="tab-brief"
            aria-selected={activeTab === 'brief'}
            aria-controls="panel-brief"
            onClick={() => setActiveTab('brief')}
            className={`min-h-[50px] w-full flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm sm:text-base font-bold tracking-tight transition-colors ${
              activeTab === 'brief'
                ? 'bg-white text-[#0f1f38] shadow-md ring-2 ring-sky-400'
                : 'bg-[#172e52] text-slate-100 hover:bg-[#1e3a66] border border-slate-600/70'
            }`}
          >
            <ClipboardCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="truncate">Job Brief</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-uas"
            aria-selected={activeTab === 'uas'}
            aria-controls="panel-uas"
            onClick={() => setActiveTab('uas')}
            className={`min-h-[50px] w-full flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm sm:text-base font-bold tracking-tight transition-colors ${
              activeTab === 'uas'
                ? 'bg-white text-[#0f1f38] shadow-md ring-2 ring-sky-400'
                : 'bg-[#172e52] text-slate-100 hover:bg-[#1e3a66] border border-slate-600/70'
            }`}
          >
            <Plane className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="truncate">Drone Pre-Flight</span>
          </button>
        </div>
      </nav>

      {/* Dismissible Status / Toast Banner */}
      {statusBanner && (
        <div
          role="status"
          aria-live="polite"
          className="mx-auto w-full max-w-5xl px-3 pt-2.5"
        >
          <div className="flex items-center justify-between gap-2 rounded-lg border-2 border-sky-700 bg-sky-50 px-3 py-2 text-sm font-semibold text-slate-900 shadow-sm">
            <div className="flex items-center gap-2 min-w-0">
              <Info className="h-4 w-4 shrink-0 text-sky-800" aria-hidden="true" />
              <span className="break-words">{statusBanner}</span>
            </div>
            <button
              type="button"
              onClick={clearStatusBanner}
              aria-label="Dismiss notification"
              className="fcp-tap shrink-0 inline-flex items-center justify-center rounded-md px-2 text-slate-700 hover:bg-sky-100 hover:text-slate-950"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Main Active Checklist Panel */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-2.5 sm:px-4 py-3 pb-8 fcp-safe-bottom">
        {activeTab === 'brief' ? (
          <section id="panel-brief" role="tabpanel" aria-labelledby="tab-brief">
            <JobBriefingTab onOpenSettings={() => setSettingsOpen(true)} />
          </section>
        ) : (
          <section id="panel-uas" role="tabpanel" aria-labelledby="tab-uas">
            <UasPreflightTab />
          </section>
        )}
      </main>

      {/* Modals */}
      <HistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
