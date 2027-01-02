import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AppUpdateConfig,
  AppUpdateEvaluation,
  DEFAULT_FORCE_UPDATE_MESSAGE_HI,
  DEFAULT_FORCE_UPDATE_TITLE_HI,
} from '../types/appUpdate';
import {
  evaluateAppUpdateStatus,
  fetchAppUpdateConfigFromFirestore,
  fetchAppUpdateConfigFromServer,
  getDismissedOptionalVersionCode,
  sanitizeAppUpdateConfig,
  setDismissedOptionalVersionCode,
  subscribeAppUpdateConfig,
} from '../services/appUpdateService';
import {
  getInstalledAppInfo,
  InstalledNativeAppInfo,
  subscribeCapacitorLifecycle,
} from '../services/nativeShell';

interface AppUpdateContextValue {
  installedInfo: InstalledNativeAppInfo;
  config: AppUpdateConfig | null;
  evaluation: AppUpdateEvaluation;
  isForceUpdateBlocked: boolean;
  isChecking: boolean;
  isOnline: boolean;
  lastCheckedAt: number | null;
  recheckNow: () => Promise<AppUpdateEvaluation>;
  dismissOptionalUpdate: () => void;
  applyServerUpdateRequirement: (nextConfig?: AppUpdateConfig) => void;
}

const DEFAULT_INSTALLED_INFO: InstalledNativeAppInfo = {
  versionName: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0',
  versionCode:
    typeof __APP_VERSION_CODE__ !== 'undefined' && __APP_VERSION_CODE__ >= 1
      ? __APP_VERSION_CODE__
      : 1,
  packageId: 'com.vegify.store',
  platform: 'web',
};

const DEFAULT_EVALUATION: AppUpdateEvaluation = {
  status: 'web-skipped',
  installedVersionName: DEFAULT_INSTALLED_INFO.versionName,
  installedVersionCode: DEFAULT_INSTALLED_INFO.versionCode,
  latestVersionName: DEFAULT_INSTALLED_INFO.versionName,
  latestVersionCode: DEFAULT_INSTALLED_INFO.versionCode,
  minimumSupportedVersionCode: 1,
  apkDownloadUrl: '',
  title: DEFAULT_FORCE_UPDATE_TITLE_HI,
  message: DEFAULT_FORCE_UPDATE_MESSAGE_HI,
  isBlocked: false,
  canDismiss: true,
  reason: 'none',
};

const AppUpdateContext = createContext<AppUpdateContextValue>({
  installedInfo: DEFAULT_INSTALLED_INFO,
  config: null,
  evaluation: DEFAULT_EVALUATION,
  isForceUpdateBlocked: false,
  isChecking: false,
  isOnline: true,
  lastCheckedAt: null,
  recheckNow: async () => DEFAULT_EVALUATION,
  dismissOptionalUpdate: () => {},
  applyServerUpdateRequirement: () => {},
});

export const AppUpdateProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [installedInfo, setInstalledInfo] =
    useState<InstalledNativeAppInfo>(DEFAULT_INSTALLED_INFO);
  const [config, setConfig] = useState<AppUpdateConfig | null>(null);
  const [dismissedVersionCode, setDismissedVersionCode] = useState<number | null>(
    () => (typeof window !== 'undefined' ? getDismissedOptionalVersionCode() : null)
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);

  const mountedRef = useRef(true);
  const installedInfoRef = useRef(installedInfo);
  const configRef = useRef<AppUpdateConfig | null>(config);
  const dismissedRef = useRef<number | null>(dismissedVersionCode);
  const isOnlineRef = useRef<boolean>(isOnline);

  installedInfoRef.current = installedInfo;
  configRef.current = config;
  dismissedRef.current = dismissedVersionCode;
  isOnlineRef.current = isOnline;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshInstalledInfo = useCallback(async (): Promise<InstalledNativeAppInfo> => {
    const info = await getInstalledAppInfo();
    if (mountedRef.current) {
      setInstalledInfo(info);
    }
    installedInfoRef.current = info;
    return info;
  }, []);

  const computeEvaluation = useCallback(
    (
      info: InstalledNativeAppInfo,
      cfg: AppUpdateConfig | null,
      online: boolean,
      dismissed: number | null
    ): AppUpdateEvaluation => {
      return evaluateAppUpdateStatus({
        installedVersionCode: info.versionCode,
        installedVersionName: info.versionName,
        config: cfg,
        isNativeAndroid: info.platform === 'android-capacitor',
        isOnline: online,
        dismissedVersionCode: dismissed,
      });
    },
    []
  );

  const recheckNow = useCallback(async (): Promise<AppUpdateEvaluation> => {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (mountedRef.current) setIsOnline(online);
    isOnlineRef.current = online;

    const info = await refreshInstalledInfo();

    // Never falsely mark outdated while offline
    if (!online) {
      return computeEvaluation(info, configRef.current, false, dismissedRef.current);
    }

    if (mountedRef.current) setIsChecking(true);
    try {
      let nextCfg: AppUpdateConfig | null = null;
      try {
        nextCfg = await fetchAppUpdateConfigFromFirestore();
      } catch {
        nextCfg = null;
      }
      if (!nextCfg) {
        nextCfg = await fetchAppUpdateConfigFromServer();
      }
      const effectiveCfg = nextCfg ?? configRef.current;
      if (mountedRef.current) {
        if (nextCfg) setConfig(nextCfg);
        setLastCheckedAt(Date.now());
      }
      if (nextCfg) configRef.current = nextCfg;
      return computeEvaluation(info, effectiveCfg, true, dismissedRef.current);
    } finally {
      if (mountedRef.current) setIsChecking(false);
    }
  }, [computeEvaluation, refreshInstalledInfo]);

  // Initial load + real-time Firestore subscription so Admin changes apply instantaneously
  useEffect(() => {
    let unsubFirestore: (() => void) | null = null;

    void refreshInstalledInfo();

    try {
      unsubFirestore = subscribeAppUpdateConfig(
        (remoteCfg) => {
          if (!mountedRef.current) return;
          if (remoteCfg) {
            setConfig(remoteCfg);
            configRef.current = remoteCfg;
            setLastCheckedAt(Date.now());
          } else {
            // If Firestore doc hasn't been created yet, check server fallback once
            fetchAppUpdateConfigFromServer().then((serverCfg) => {
              if (!mountedRef.current || !serverCfg) return;
              setConfig(serverCfg);
              configRef.current = serverCfg;
              setLastCheckedAt(Date.now());
            });
          }
        },
        () => {
          // On Firestore listener error (e.g. offline/blocked), fall back silently to server API
          if (!mountedRef.current) return;
          fetchAppUpdateConfigFromServer().then((serverCfg) => {
            if (!mountedRef.current || !serverCfg) return;
            setConfig(serverCfg);
            configRef.current = serverCfg;
            setLastCheckedAt(Date.now());
          });
        }
      );
    } catch {
      fetchAppUpdateConfigFromServer().then((serverCfg) => {
        if (!mountedRef.current || !serverCfg) return;
        setConfig(serverCfg);
        configRef.current = serverCfg;
        setLastCheckedAt(Date.now());
      });
    }

    return () => {
      if (unsubFirestore) unsubFirestore();
    };
  }, [refreshInstalledInfo]);

  // Online/offline listeners & app resume re-checks (both browser visibilitychange & Capacitor appStateChange)
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      isOnlineRef.current = true;
      void recheckNow();
    };
    const onOffline = () => {
      setIsOnline(false);
      isOnlineRef.current = false;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void recheckNow();
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    const unsubLifecycle = subscribeCapacitorLifecycle(() => {
      void recheckNow();
    });

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubLifecycle();
    };
  }, [recheckNow]);

  const evaluation = useMemo(
    () => computeEvaluation(installedInfo, config, isOnline, dismissedVersionCode),
    [computeEvaluation, installedInfo, config, isOnline, dismissedVersionCode]
  );

  const dismissOptionalUpdate = useCallback(() => {
    const targetVersion = evaluation.latestVersionCode;
    setDismissedOptionalVersionCode(targetVersion);
    setDismissedVersionCode(targetVersion);
  }, [evaluation.latestVersionCode]);

  const applyServerUpdateRequirement = useCallback((nextConfig?: AppUpdateConfig) => {
    if (!nextConfig) return;
    const sanitized = sanitizeAppUpdateConfig(nextConfig);
    setConfig(sanitized);
    configRef.current = sanitized;
    setLastCheckedAt(Date.now());
  }, []);

  const value = useMemo<AppUpdateContextValue>(
    () => ({
      installedInfo,
      config,
      evaluation,
      isForceUpdateBlocked: evaluation.isBlocked,
      isChecking,
      isOnline,
      lastCheckedAt,
      recheckNow,
      dismissOptionalUpdate,
      applyServerUpdateRequirement,
    }),
    [
      installedInfo,
      config,
      evaluation,
      isChecking,
      isOnline,
      lastCheckedAt,
      recheckNow,
      dismissOptionalUpdate,
      applyServerUpdateRequirement,
    ]
  );

  return (
    <AppUpdateContext.Provider value={value}>
      {children}
    </AppUpdateContext.Provider>
  );
};

export function useAppUpdate(): AppUpdateContextValue {
  return useContext(AppUpdateContext);
}
