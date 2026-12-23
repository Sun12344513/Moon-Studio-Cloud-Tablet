import { useEffect, useState } from 'react';
import { AlertTriangle, Menu, MonitorPlay, X } from 'lucide-react';
import { AccountViews } from './components/AccountViews.tsx';
import { AndroidStreamView } from './components/AndroidStreamView.tsx';
import { AuthPortal } from './components/AuthPortal.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { DeviceControlsView } from './components/DeviceControlsView.tsx';
import { FileManagerView } from './components/FileManagerView.tsx';
import { MobileAccessGate } from './components/MobileAccessGate.tsx';
import { PerformanceCenterView } from './components/PerformanceCenterView.tsx';
import { Sidebar, type NavSectionId } from './components/Sidebar.tsx';
import { ToastContainer } from './components/ToastContainer.tsx';
import { UtilitiesView } from './components/UtilitiesView.tsx';
import { useMoonStudio } from './hooks/useMoonStudio.ts';
import { formatRemainingLifetime } from './lib/guestPolicy.ts';

const NAV_TITLES: Record<NavSectionId, string> = {
  dashboard: 'Dashboard',
  'my-device': 'My Device',
  'device-status': 'Device Status',
  'android-stream': 'Android Stream',
  'device-controls': 'Device Controls',
  'file-manager': 'File Manager',
  'screen-recording': 'Screen Recording',
  'performance-center': 'Performance Center',
  utilities: 'Utilities',
  'system-logs': 'System Logs',
  'guest-profile': 'Guest Profile',
  'session-management': 'Session Management',
  settings: 'Settings',
};

export default function App() {
  const studio = useMoonStudio();
  const [activeNav, setActiveNav] = useState<NavSectionId>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [immersive, setImmersive] = useState(false);

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [mobileAccepted, setMobileAccepted] = useState(false);
  const [mobileBannerDismissed, setMobileBannerDismissed] = useState(false);
  const [mobileReturnedNotice, setMobileReturnedNotice] = useState(false);

  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobileViewport(mobile);
      if (mobile) {
        setSidebarCollapsed(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleManualScreenshot = () => {
    const videoEl = studio.videoRef.current;
    if (!videoEl || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      studio.pushToast(
        'Screenshot unavailable',
        'warning',
        'Manual capture requires an active WebRTC Android video frame. No synthetic screenshot was created.'
      );
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `moon-studio-galaxy-tab-s7-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    studio.pushToast('Screenshot captured', 'success', `${canvas.width} × ${canvas.height} PNG downloaded.`);
  };

  // Mobile restriction gate
  if (isMobileViewport && !mobileAccepted) {
    if (mobileReturnedNotice) {
      return (
        <div className="min-h-screen bg-[#070B14] text-[#F5F7FB] p-6 flex flex-col items-center justify-center text-center gap-4">
          <BrandMark size="lg" />
          <p className="text-sm text-[#8B97AB] max-w-sm">
            Please open Moon Studio on a tablet, laptop, or desktop browser for full Samsung Galaxy Tab S7+ streaming controls.
          </p>
          <button
            type="button"
            onClick={() => setMobileReturnedNotice(false)}
            className="px-4 py-2 rounded-xl border border-[#24314B] bg-[#121C30] text-xs font-medium text-[#F5F7FB]"
          >
            Back
          </button>
        </div>
      );
    }

    return (
      <MobileAccessGate
        onContinue={() => {
          setMobileAccepted(true);
          setSidebarCollapsed(true);
        }}
        onReturn={() => setMobileReturnedNotice(true)}
      />
    );
  }

  // Initial loading skeleton
  if (studio.initializing) {
    return (
      <div className="min-h-screen bg-[#070B14] text-[#F5F7FB] flex items-center justify-center p-6">
        <div className="space-y-4 w-full max-w-sm text-center">
          <div className="flex justify-center">
            <BrandMark size="lg" />
          </div>
          <div className="h-2 rounded-full bg-[#121C30] overflow-hidden border border-[#24314B]">
            <div className="h-full w-1/2 bg-[#2F8BFF] animate-pulse" />
          </div>
          <p className="text-xs text-[#8B97AB]">Verifying isolated session state...</p>
        </div>
      </div>
    );
  }

  // Authentication portal when no active guest session
  if (!studio.guest || !studio.session) {
    return (
      <>
        <AuthPortal
          onCreateGuest={studio.createGuestSession}
          loading={studio.authLoading}
          errorMessage={studio.authError}
        />
        <ToastContainer toasts={studio.toasts} onDismiss={studio.dismissToast} />
      </>
    );
  }

  const lifetime = formatRemainingLifetime(studio.guest.expiresAt, studio.guest.createdAt);
  const runtimeAvailable = studio.probe?.runtimeStatus === 'available';

  return (
    <div className="min-h-screen bg-[#070B14] text-[#F5F7FB] flex overflow-x-hidden">
      {!immersive && (
        <Sidebar
          activeNav={activeNav}
          onSelectNav={(id) => setActiveNav(id)}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          guestName={studio.guest.displayName}
          runtimeAvailable={runtimeAvailable}
        />
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact mobile compatibility warning banner if user chose Continue Anyway */}
        {isMobileViewport && mobileAccepted && !mobileBannerDismissed && !immersive && (
          <div
            role="status"
            className="bg-[#2F8BFF]/15 border-b border-[#2F8BFF]/30 px-4 py-2 flex items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2 text-[#F5F7FB] min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-[#63A5FF] shrink-0" />
              <span className="truncate">Mobile compatibility mode active — desktop or tablet recommended.</span>
            </div>
            <button
              type="button"
              onClick={() => setMobileBannerDismissed(true)}
              aria-label="Dismiss mobile compatibility warning"
              className="text-[#8B97AB] hover:text-[#F5F7FB] p-0.5 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Top Workspace Bar */}
        {!immersive && (
          <header className="h-16 px-4 sm:px-6 border-b border-[#24314B] bg-[#0D1424]/80 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {isMobileViewport && (
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed((c) => !c)}
                  aria-label="Toggle navigation sidebar"
                  className="p-2 rounded-lg border border-[#24314B] bg-[#121C30] text-[#F5F7FB]"
                >
                  <Menu className="w-4 h-4" />
                </button>
              )}
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-[#8B97AB] hidden sm:inline">Moon Studio</span>
                <span className="text-[#24314B] hidden sm:inline">/</span>
                <span className="font-medium text-[#F5F7FB] truncate">{NAV_TITLES[activeNav]}</span>
              </div>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <div className="hidden md:flex items-center gap-3 text-xs text-[#8B97AB]">
                <span>{studio.guest.displayName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{lifetime.days}d {lifetime.hours}h left</span>
              </div>

              {activeNav !== 'android-stream' ? (
                <button
                  type="button"
                  onClick={() => setActiveNav('android-stream')}
                  className="px-3.5 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>Android Stream</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveNav('dashboard')}
                  className="px-3.5 py-2 rounded-xl border border-[#24314B] bg-[#121C30] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] transition-colors whitespace-nowrap"
                >
                  Dashboard
                </button>
              )}
            </div>
          </header>
        )}

        {/* Active View Content */}
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          <div className="max-w-7xl mx-auto">
            {(activeNav === 'dashboard' || activeNav === 'my-device' || activeNav === 'device-status') && (
              <DashboardView
                mode={activeNav}
                guest={studio.guest}
                session={studio.session}
                device={studio.device}
                futureOsConfigs={studio.futureOsConfigs}
                appConfig={studio.appConfig}
                probe={studio.probe}
                telemetry={studio.telemetry}
                streamStatus={studio.streamStatus}
                wsConnected={studio.wsConnected}
                activities={studio.activities}
                onNavigate={setActiveNav}
                onRetryProbe={studio.probeRuntime}
                onRetryProvisioning={studio.retryProvisioning}
                onSendControl={studio.sendDeviceControl}
              />
            )}

            {activeNav === 'android-stream' && (
              <AndroidStreamView
                device={studio.device}
                probe={studio.probe}
                streamStatus={studio.streamStatus}
                wsConnected={studio.wsConnected}
                prefs={studio.prefs}
                scalingMode={studio.scalingMode}
                onChangeScalingMode={studio.setScalingMode}
                inputMode={studio.inputMode}
                onChangeInputMode={studio.setInputMode}
                showTouchReticle={studio.showTouchReticle}
                inputPaused={studio.inputPaused}
                activePointersCount={studio.activePointersCount}
                shakeConfig={studio.shakeConfig}
                onStartShake={studio.startShake}
                onStopShake={studio.stopShake}
                onResetShake={studio.resetShake}
                recording={studio.recording}
                onStartRecording={studio.startRecording}
                onPauseRecording={studio.pauseRecording}
                onResumeRecording={studio.resumeRecording}
                onStopRecording={studio.stopRecording}
                videoRef={studio.videoRef}
                trackerRef={studio.trackerRef}
                wsRef={studio.wsRef}
                onCancelAllTouches={studio.cancelAllTouches}
                onReleaseAllPointers={studio.releaseAllPointers}
                onResetTouchController={studio.resetTouchController}
                onStopInput={studio.stopInput}
                onResumeInput={studio.resumeInput}
                onReconnect={studio.attemptWebRtcConnect}
                onRetryProbe={studio.probeRuntime}
                onRetryProvisioning={studio.retryProvisioning}
                onReturnDashboard={() => {
                  setImmersive(false);
                  setActiveNav('dashboard');
                }}
                onSendControl={studio.sendDeviceControl}
                onManualScreenshot={handleManualScreenshot}
                immersive={immersive}
                onToggleImmersive={setImmersive}
              />
            )}

            {activeNav === 'device-controls' && (
              <DeviceControlsView
                prefs={studio.prefs}
                inputMode={studio.inputMode}
                scalingMode={studio.scalingMode}
                runtimeAvailable={runtimeAvailable}
                onChangeInputMode={studio.setInputMode}
                onChangeScalingMode={studio.setScalingMode}
                onSendControl={studio.sendDeviceControl}
                onCancelAllTouches={studio.cancelAllTouches}
                onNavigate={setActiveNav}
              />
            )}

            {activeNav === 'file-manager' && (
              <FileManagerView
                files={studio.files}
                token={studio.token}
                onRefresh={() => studio.refreshAllData()}
                onFileUploaded={studio.addUploadedFile}
                onDeleteFile={studio.deleteFile}
                onInstallApk={studio.installApk}
                onToast={studio.pushToast}
              />
            )}

            {(activeNav === 'performance-center' || activeNav === 'screen-recording') && (
              <PerformanceCenterView
                mode={activeNav}
                telemetry={studio.telemetry}
                probe={studio.probe}
                activePerformanceMode={studio.prefs.performanceMode}
                onChangePerformanceMode={studio.changePerformanceMode}
                recording={studio.recording}
                onStartRecording={studio.startRecording}
                onPauseRecording={studio.pauseRecording}
                onResumeRecording={studio.resumeRecording}
                onStopRecording={studio.stopRecording}
                onNavigate={setActiveNav}
              />
            )}

            {(activeNav === 'utilities' || activeNav === 'system-logs') && (
              <UtilitiesView
                mode={activeNav}
                device={studio.device}
                guest={studio.guest}
                session={studio.session}
                probe={studio.probe}
                telemetry={studio.telemetry}
                prefs={studio.prefs}
                logs={studio.logs}
                onNavigate={setActiveNav}
                onSendControl={studio.sendDeviceControl}
                onManualScreenshot={handleManualScreenshot}
                onRetryProbe={studio.probeRuntime}
              />
            )}

            {(activeNav === 'guest-profile' || activeNav === 'session-management' || activeNav === 'settings') && (
              <AccountViews
                mode={activeNav}
                guest={studio.guest}
                currentSession={studio.session}
                sessions={studio.sessions}
                prefs={studio.prefs}
                scalingMode={studio.scalingMode}
                showTouchReticle={studio.showTouchReticle}
                onToggleTouchReticle={studio.setShowTouchReticle}
                onChangeScalingMode={studio.setScalingMode}
                onChangePerformanceMode={studio.changePerformanceMode}
                onRevokeSession={studio.revokeSession}
                onDeleteGuestAccount={studio.terminateGuestAccount}
              />
            )}
          </div>
        </main>
      </div>

      <ToastContainer toasts={studio.toasts} onDismiss={studio.dismissToast} />
    </div>
  );
}
