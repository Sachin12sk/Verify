export interface AppUpdateConfig {
  latestVersionName: string;
  latestVersionCode: number;
  minimumSupportedVersionCode: number;
  apkDownloadUrl: string;
  updateNoticeTitle: string;
  updateNoticeMessage: string;
  forceUpdateEnabled: boolean;
  optionalUpdateEnabled: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export type AppUpdateStatus =
  | 'up-to-date'
  | 'force-update'
  | 'optional-update'
  | 'offline-skipped'
  | 'web-skipped';

export interface InstalledAppInfo {
  versionName: string;
  versionCode: number;
  packageId: string;
  platform: 'android-capacitor' | 'ios-capacitor' | 'pwa-standalone' | 'web';
}

export interface AppUpdateEvaluation {
  status: AppUpdateStatus;
  installedVersionName: string;
  installedVersionCode: number;
  latestVersionName: string;
  latestVersionCode: number;
  minimumSupportedVersionCode: number;
  apkDownloadUrl: string;
  title: string;
  message: string;
  isBlocked: boolean;
  canDismiss: boolean;
  reason: 'below-min-version' | 'force-flag-outdated' | 'optional-outdated' | 'none';
}

export interface WebsiteUpdateBannerEvaluation {
  shouldShow: boolean;
  hasActiveUpdate: boolean;
  isForceReminder: boolean;
  message: string;
  buttonLabel: string;
  latestVersionName: string;
  latestVersionCode: number;
  apkDownloadUrl: string;
}

export const DEFAULT_FORCE_UPDATE_TITLE_HI = 'VEGIFY ऐप अपडेट करना जरूरी है';

export const DEFAULT_FORCE_UPDATE_MESSAGE_HI =
  'आप VEGIFY का पुराना वर्जन इस्तेमाल कर रहे हैं। बेहतर अनुभव, नए फीचर्स और सुरक्षित ऑर्डर के लिए कृपया अपना ऐप अपडेट करें। जब तक आप ऐप अपडेट नहीं करेंगे, आप नया ऑर्डर कन्फर्म नहीं कर पाएँगे।';

export const OPTIONAL_UPDATE_TITLE_HI = 'नया अपडेट उपलब्ध है';

export const WEBSITE_UPDATE_BANNER_MESSAGE_HI =
  'VEGIFY ऐप का नया अपडेट उपलब्ध है। बेहतर अनुभव और नए फीचर्स के लिए अभी अपडेट करें।';

export const UPDATE_BUTTON_LABEL_HI = 'अभी अपडेट करें';
export const LATER_BUTTON_LABEL_HI = 'बाद में';
export const INSTALL_APP_LABEL_HI = 'ऐप इंस्टॉल करें';
export const UPDATE_APP_LABEL_HI = 'ऐप अपडेट करें';

export const DEFAULT_APP_UPDATE_CONFIG: AppUpdateConfig = {
  latestVersionName: '1.0.0',
  latestVersionCode: 1,
  minimumSupportedVersionCode: 1,
  apkDownloadUrl: '',
  updateNoticeTitle: DEFAULT_FORCE_UPDATE_TITLE_HI,
  updateNoticeMessage: DEFAULT_FORCE_UPDATE_MESSAGE_HI,
  forceUpdateEnabled: false,
  optionalUpdateEnabled: false,
};

export const APP_UPDATE_CONFIG_COLLECTION = 'app_config';
export const APP_UPDATE_CONFIG_DOC_ID = 'android_update';
