import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_APP_UPDATE_CONFIG,
  DEFAULT_FORCE_UPDATE_MESSAGE_HI,
  DEFAULT_FORCE_UPDATE_TITLE_HI,
  OPTIONAL_UPDATE_TITLE_HI,
  UPDATE_BUTTON_LABEL_HI,
  WEBSITE_UPDATE_BANNER_MESSAGE_HI,
} from '../src/types/appUpdate';
import {
  evaluateAppUpdateStatus,
  evaluateWebsiteUpdateBanner,
  isSafeApkDownloadUrl,
  sanitizeAppUpdateConfig,
} from '../src/services/appUpdateService';

test('Scenario 1: Latest version shows no update notice', () => {
  const res = evaluateAppUpdateStatus({
    installedVersionCode: 5,
    installedVersionName: '1.0.4',
    config: {
      ...DEFAULT_APP_UPDATE_CONFIG,
      latestVersionName: '1.0.4',
      latestVersionCode: 5,
      minimumSupportedVersionCode: 3,
      apkDownloadUrl: 'https://vegify.store/releases/vegify-1.0.4.apk',
      forceUpdateEnabled: true,
      optionalUpdateEnabled: true,
    },
    isNativeAndroid: true,
    isOnline: true,
  });
  assert.equal(res.status, 'up-to-date');
  assert.equal(res.isBlocked, false);
  assert.equal(res.canDismiss, true);
});

test('Scenario 2: Outdated APK (< minSupportedVersionCode) shows blocking Force Update notice', () => {
  const res = evaluateAppUpdateStatus({
    installedVersionCode: 2,
    installedVersionName: '1.0.1',
    config: {
      ...DEFAULT_APP_UPDATE_CONFIG,
      latestVersionName: '1.0.4',
      latestVersionCode: 5,
      minimumSupportedVersionCode: 3,
      apkDownloadUrl: 'https://vegify.store/releases/vegify-1.0.4.apk',
      forceUpdateEnabled: false,
      optionalUpdateEnabled: false,
    },
    isNativeAndroid: true,
    isOnline: true,
  });
  assert.equal(res.status, 'force-update');
  assert.equal(res.isBlocked, true);
  assert.equal(res.canDismiss, false);
  assert.equal(res.reason, 'below-min-version');
  assert.equal(res.title, DEFAULT_FORCE_UPDATE_TITLE_HI);
  assert.equal(res.message, DEFAULT_FORCE_UPDATE_MESSAGE_HI);
});

test('Scenario 3: Force Update ON blocks outdated app (< latestVersionCode) from ordering', () => {
  const res = evaluateAppUpdateStatus({
    installedVersionCode: 4,
    installedVersionName: '1.0.3',
    config: {
      ...DEFAULT_APP_UPDATE_CONFIG,
      latestVersionName: '1.0.4',
      latestVersionCode: 5,
      minimumSupportedVersionCode: 1,
      apkDownloadUrl: 'https://vegify.store/releases/vegify-1.0.4.apk',
      forceUpdateEnabled: true,
      optionalUpdateEnabled: false,
    },
    isNativeAndroid: true,
    isOnline: true,
  });
  assert.equal(res.status, 'force-update');
  assert.equal(res.isBlocked, true);
  assert.equal(res.reason, 'force-flag-outdated');
});

test('Scenario 4: After updating to latest versionCode app runs normally without block', () => {
  const outdatedCfg = {
    ...DEFAULT_APP_UPDATE_CONFIG,
    latestVersionName: '1.1.0',
    latestVersionCode: 2,
    minimumSupportedVersionCode: 2,
    apkDownloadUrl: 'https://vegify.store/releases/vegify-1.1.0.apk',
    forceUpdateEnabled: true,
  };
  const before = evaluateAppUpdateStatus({
    installedVersionCode: 1,
    installedVersionName: '1.0.0',
    config: outdatedCfg,
    isNativeAndroid: true,
    isOnline: true,
  });
  const after = evaluateAppUpdateStatus({
    installedVersionCode: 2,
    installedVersionName: '1.1.0',
    config: outdatedCfg,
    isNativeAndroid: true,
    isOnline: true,
  });
  assert.equal(before.isBlocked, true);
  assert.equal(after.isBlocked, false);
  assert.equal(after.status, 'up-to-date');
});

test('Scenario 5: Optional Update shows notice and LATER suppresses it for that versionCode', () => {
  const cfg = {
    ...DEFAULT_APP_UPDATE_CONFIG,
    latestVersionName: '1.0.5',
    latestVersionCode: 6,
    minimumSupportedVersionCode: 2,
    apkDownloadUrl: 'https://vegify.store/releases/vegify-1.0.5.apk',
    forceUpdateEnabled: false,
    optionalUpdateEnabled: true,
  };
  const shown = evaluateAppUpdateStatus({
    installedVersionCode: 4,
    installedVersionName: '1.0.3',
    config: cfg,
    isNativeAndroid: true,
    isOnline: true,
    dismissedVersionCode: null,
  });
  assert.equal(shown.status, 'optional-update');
  assert.equal(shown.title, OPTIONAL_UPDATE_TITLE_HI);
  assert.equal(shown.isBlocked, false);
  assert.equal(shown.canDismiss, true);

  const dismissed = evaluateAppUpdateStatus({
    installedVersionCode: 4,
    installedVersionName: '1.0.3',
    config: cfg,
    isNativeAndroid: true,
    isOnline: true,
    dismissedVersionCode: 6,
  });
  assert.equal(dismissed.status, 'up-to-date');
  assert.equal(dismissed.isBlocked, false);

  // Newer versionCode still shows optional notice even if older version was dismissed
  const newerShown = evaluateAppUpdateStatus({
    installedVersionCode: 4,
    installedVersionName: '1.0.3',
    config: { ...cfg, latestVersionCode: 7, latestVersionName: '1.0.6' },
    isNativeAndroid: true,
    isOnline: true,
    dismissedVersionCode: 6,
  });
  assert.equal(newerShown.status, 'optional-update');
});

test('Scenario 6: Admin config changes apply immediately; offline & web never falsely blocked', () => {
  const offline = evaluateAppUpdateStatus({
    installedVersionCode: 1,
    installedVersionName: '1.0.0',
    config: {
      ...DEFAULT_APP_UPDATE_CONFIG,
      latestVersionCode: 99,
      minimumSupportedVersionCode: 99,
      forceUpdateEnabled: true,
    },
    isNativeAndroid: true,
    isOnline: false,
  });
  assert.equal(offline.status, 'offline-skipped');
  assert.equal(offline.isBlocked, false);

  const webClient = evaluateAppUpdateStatus({
    installedVersionCode: 1,
    installedVersionName: '1.0.0',
    config: {
      ...DEFAULT_APP_UPDATE_CONFIG,
      latestVersionCode: 99,
      minimumSupportedVersionCode: 99,
      forceUpdateEnabled: true,
    },
    isNativeAndroid: false,
    isOnline: true,
  });
  assert.equal(webClient.status, 'web-skipped');
  assert.equal(webClient.isBlocked, false);

  // Admin custom message applies immediately
  const custom = evaluateAppUpdateStatus({
    installedVersionCode: 1,
    installedVersionName: '1.0.0',
    config: {
      ...DEFAULT_APP_UPDATE_CONFIG,
      latestVersionCode: 3,
      minimumSupportedVersionCode: 2,
      updateNoticeTitle: 'नया VEGIFY अपडेट उपलब्ध',
      updateNoticeMessage: 'कृपया तुरंत अपडेट करें।',
      forceUpdateEnabled: true,
    },
    isNativeAndroid: true,
    isOnline: true,
  });
  assert.equal(custom.title, 'नया VEGIFY अपडेट उपलब्ध');
  assert.equal(custom.message, 'कृपया तुरंत अपडेट करें।');
});

test('Security: APK Download URL allows only valid https:// links', () => {
  assert.equal(isSafeApkDownloadUrl('https://vegify.store/app/vegify.apk'), true);
  assert.equal(isSafeApkDownloadUrl('https://github.com/user/repo/releases/download/v2/VEGIFY.apk'), true);
  assert.equal(isSafeApkDownloadUrl('http://vegify.store/app/vegify.apk'), false);
  assert.equal(isSafeApkDownloadUrl('javascript:alert(1)'), false);
  assert.equal(isSafeApkDownloadUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeApkDownloadUrl('https://user:pass@evil.example/a.apk'), false);
  assert.equal(isSafeApkDownloadUrl(''), false);

  const sanitized = sanitizeAppUpdateConfig({
    latestVersionCode: 2,
    minimumSupportedVersionCode: 5, // clamped <= latestVersionCode
    apkDownloadUrl: 'javascript:alert(1)',
  });
  assert.equal(sanitized.minimumSupportedVersionCode, 2);
  assert.equal(sanitized.apkDownloadUrl, '');
});

test('Website Update Banner: shows exact Hindi message & button only when valid APK update is active on web', () => {
  const activeCfg = {
    ...DEFAULT_APP_UPDATE_CONFIG,
    latestVersionName: '1.1.0',
    latestVersionCode: 2,
    minimumSupportedVersionCode: 1,
    apkDownloadUrl: 'https://vegify.store/releases/vegify-1.1.0.apk',
    forceUpdateEnabled: false,
    optionalUpdateEnabled: true,
  };

  const shown = evaluateWebsiteUpdateBanner({
    config: activeCfg,
    isNativeAndroid: false,
    isOnline: true,
    dismissedBannerVersionCode: null,
  });
  assert.equal(shown.shouldShow, true);
  assert.equal(shown.hasActiveUpdate, true);
  assert.equal(shown.message, WEBSITE_UPDATE_BANNER_MESSAGE_HI);
  assert.equal(shown.buttonLabel, UPDATE_BUTTON_LABEL_HI);

  // Hidden on native Capacitor Android (uses in-app modal instead)
  const nativeHidden = evaluateWebsiteUpdateBanner({
    config: activeCfg,
    isNativeAndroid: true,
    isOnline: true,
  });
  assert.equal(nativeHidden.shouldShow, false);

  // Hidden when offline
  const offlineHidden = evaluateWebsiteUpdateBanner({
    config: activeCfg,
    isNativeAndroid: false,
    isOnline: false,
  });
  assert.equal(offlineHidden.shouldShow, false);

  // Hidden when URL is missing or unsafe
  const unsafeHidden = evaluateWebsiteUpdateBanner({
    config: { ...activeCfg, apkDownloadUrl: 'http://vegify.store/insecure.apk' },
    isNativeAndroid: false,
    isOnline: true,
  });
  assert.equal(unsafeHidden.shouldShow, false);
  assert.equal(unsafeHidden.hasActiveUpdate, false);

  // Dismissible per versionCode, but keeps hasActiveUpdate true for install/update guide
  const dismissed = evaluateWebsiteUpdateBanner({
    config: activeCfg,
    isNativeAndroid: false,
    isOnline: true,
    dismissedBannerVersionCode: 2,
  });
  assert.equal(dismissed.shouldShow, false);
  assert.equal(dismissed.hasActiveUpdate, true);

  // Reappears for newer versionCode
  const newer = evaluateWebsiteUpdateBanner({
    config: { ...activeCfg, latestVersionCode: 3, latestVersionName: '1.2.0' },
    isNativeAndroid: false,
    isOnline: true,
    dismissedBannerVersionCode: 2,
  });
  assert.equal(newer.shouldShow, true);
});
