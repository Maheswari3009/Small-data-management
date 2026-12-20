import { useState, useEffect, useCallback, useRef } from 'react';
import { voiceAlertEngine } from '../utils/voiceAlert';
import { useLanguage } from '../context/LanguageContext';

export const useVoiceAlert = (
  initialEnabled = true,
  initialLanguage = 'en',
  onVoiceError = null,
  onVoiceSuccess = null
) => {
  const { t } = useLanguage();
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [enabled, setEnabled] = useState(initialEnabled);
  const [language, setLanguage] = useState(initialLanguage);
  const [lastError, setLastError] = useState('');
  const [lastPlayedInfo, setLastPlayedInfo] = useState(null);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [serverTtsConfigured, setServerTtsConfigured] = useState(false);
  const [serverTtsProvider, setServerTtsProvider] = useState('none');
  const [availableLanguages, setAvailableLanguages] = useState(voiceAlertEngine.getAvailableLanguages());
  const [detectedVoices, setDetectedVoices] = useState(voiceAlertEngine.getDetectedVoicesList());
  const [browserInfo, setBrowserInfo] = useState(voiceAlertEngine.browserInfo);
  const [voicesChangedCount, setVoicesChangedCount] = useState(voiceAlertEngine.voicesChangedCount);
  const [lastVoicesRefreshAt, setLastVoicesRefreshAt] = useState(voiceAlertEngine.lastVoicesRefreshAt);

  const onErrorRef = useRef(onVoiceError);
  const onSuccessRef = useRef(onVoiceSuccess);
  onErrorRef.current = onVoiceError;
  onSuccessRef.current = onVoiceSuccess;

  useEffect(() => {
    setEnabled(Boolean(initialEnabled));
    const safeLang = ['en', 'te', 'hi'].includes(initialLanguage) ? initialLanguage : 'en';
    setLanguage(safeLang);
    voiceAlertEngine.setConfig({ enabled: Boolean(initialEnabled), language: safeLang });
    voiceAlertEngine.checkServerTtsStatus();
  }, [initialEnabled, initialLanguage]);

  useEffect(() => {
    const unsubscribe = voiceAlertEngine.subscribe((state) => {
      setIsSpeaking(state.isSpeaking);
      setEnabled(state.enabled);
      setLanguage(state.language);
      setLastError(state.lastError || '');
      setLastPlayedInfo(state.lastPlayedInfo || null);
      setSpeechSupported(state.speechSupported !== false);
      setServerTtsConfigured(Boolean(state.serverTtsConfigured));
      setServerTtsProvider(state.serverTtsProvider || 'none');
      setAvailableLanguages(state.availableLanguages || []);
      setDetectedVoices(state.detectedVoices || []);
      if (state.browserInfo) setBrowserInfo(state.browserInfo);
      setVoicesChangedCount(state.voicesChangedCount || 0);
      setLastVoicesRefreshAt(state.lastVoicesRefreshAt || null);
    });
    // Ensure latest voices are synced immediately on mount
    voiceAlertEngine.refreshVoices();
    voiceAlertEngine.notifyState();
    // NOTE: Do NOT call voiceAlertEngine.stop() on unmount cleanup!
    // React 19 StrictMode mounts/unmounts/remounts in dev, which otherwise cancels speech immediately.
    return () => {
      unsubscribe();
    };
  }, []);

  const reportResult = useCallback((promise, reportSuccess = false) => {
    promise.then((res) => {
      if (!res || res.skipped) return;
      if (!res.ok && res.error && onErrorRef.current) {
        onErrorRef.current(res.error);
      } else if (res.ok && reportSuccess && onSuccessRef.current) {
        const engineLabel = res.engine === 'browser'
          ? t('voice.playedBrowser', { voice: res.voice })
          : t('voice.playedServer', { provider: res.provider });
        onSuccessRef.current(engineLabel);
      }
    }).catch((err) => {
      if (onErrorRef.current) onErrorRef.current(err?.message || t('voice.failedGeneric'));
    });
    return promise;
  }, [t]);

  const stop = useCallback(() => {
    voiceAlertEngine.stop();
  }, []);

  const speakProductAlert = useCallback((product, branchName) => {
    return reportResult(voiceAlertEngine.speakProductAlert(product, branchName, language));
  }, [language, reportResult]);

  const speakNotification = useCallback((notif, branchName) => {
    return reportResult(voiceAlertEngine.speakNotification(notif, branchName, language));
  }, [language, reportResult]);

  const speakAllAlerts = useCallback((alerts, branchName, isAllBranches) => {
    return reportResult(voiceAlertEngine.speakAllAlerts(alerts, branchName, isAllBranches, language));
  }, [language, reportResult]);

  const speakSaleAlert = useCallback((saleInfo) => {
    return reportResult(voiceAlertEngine.speakSaleAlert(saleInfo, language));
  }, [language, reportResult]);

  const speakOrderReminder = useCallback((orderInfo) => {
    return reportResult(voiceAlertEngine.speakOrderReminder(orderInfo, language));
  }, [language, reportResult]);

  const testVoice = useCallback((branchName = '', overrideLang = null) => {
    return reportResult(voiceAlertEngine.testVoice(branchName, overrideLang || language), true);
  }, [language, reportResult]);

  const refreshVoices = useCallback(() => {
    voiceAlertEngine.refreshVoices();
    voiceAlertEngine.notifyState();
  }, []);

  return {
    isSpeaking,
    enabled,
    language,
    lastError,
    lastPlayedInfo,
    speechSupported,
    serverTtsConfigured,
    serverTtsProvider,
    availableLanguages,
    detectedVoices,
    browserInfo,
    voicesChangedCount,
    lastVoicesRefreshAt,
    stop,
    speakProductAlert,
    speakNotification,
    speakAllAlerts,
    speakSaleAlert,
    speakOrderReminder,
    testVoice,
    refreshVoices
  };
};
