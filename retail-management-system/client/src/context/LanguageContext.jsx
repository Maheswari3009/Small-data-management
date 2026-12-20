import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  LANGUAGE_META,
  LANGUAGE_LIST,
  SUPPORTED_LANGUAGES,
  normalizeAppLang,
  translate,
  translateUnit,
  translateBackendMessage
} from '../i18n';
import {
  formatISTDate,
  formatISTDateTime,
  formatISTTime,
  formatINR
} from '../utils/datetime';
import { voiceAlertEngine } from '../utils/voiceAlert';

export const APP_LANGUAGE_STORAGE_KEY = 'smartretail_app_language';

const readStoredLanguage = () => {
  try {
    const saved = window.localStorage.getItem(APP_LANGUAGE_STORAGE_KEY);
    return SUPPORTED_LANGUAGES.includes(saved) ? saved : null;
  } catch {
    return null;
  }
};

const writeStoredLanguage = (lang) => {
  try {
    window.localStorage.setItem(APP_LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // ignore storage quota/privacy errors
  }
};

const LanguageContext = createContext(null);

export const LanguageProvider = ({ children }) => {
  const [language, setLanguageState] = useState(() => readStoredLanguage() || 'en');

  const applyLanguageSideEffects = useCallback((lang) => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.title = translate(lang, 'app.pageTitle');
    }
    voiceAlertEngine.setConfig({ language: lang });
  }, []);

  useEffect(() => {
    applyLanguageSideEffects(language);
  }, [language, applyLanguageSideEffects]);

  const setLanguage = useCallback((nextLang) => {
    const safe = normalizeAppLang(nextLang);
    writeStoredLanguage(safe);
    setLanguageState(safe);
    applyLanguageSideEffects(safe);
    return safe;
  }, [applyLanguageSideEffects]);

  const syncFromUserIfUnset = useCallback((userLang) => {
    if (!userLang || !SUPPORTED_LANGUAGES.includes(userLang)) return;
    if (!readStoredLanguage()) {
      writeStoredLanguage(userLang);
      setLanguageState(userLang);
      applyLanguageSideEffects(userLang);
    }
  }, [applyLanguageSideEffects]);

  const locale = LANGUAGE_META[language]?.locale || 'en-IN';

  const t = useCallback((key, params) => translate(language, key, params), [language]);
  const tUnit = useCallback((unit) => translateUnit(language, unit), [language]);
  const tError = useCallback((msg, fallbackKey) => translateBackendMessage(language, msg, fallbackKey), [language]);

  const formatDate = useCallback((value) => formatISTDate(value, locale), [locale]);
  const formatDateTime = useCallback((value) => formatISTDateTime(value, locale), [locale]);
  const formatTime = useCallback((value, withSeconds = false) => formatISTTime(value, withSeconds, locale), [locale]);
  const formatCurrency = useCallback((amount) => formatINR(amount, locale), [locale]);
  const formatNumber = useCallback((num, options) => {
    const n = Number(num ?? 0);
    if (!Number.isFinite(n)) return '0';
    return n.toLocaleString(locale, options);
  }, [locale]);

  const value = useMemo(() => ({
    language,
    setLanguage,
    syncFromUserIfUnset,
    locale,
    meta: LANGUAGE_META[language] || LANGUAGE_META.en,
    languages: LANGUAGE_LIST,
    t,
    tUnit,
    tError,
    formatDate,
    formatDateTime,
    formatTime,
    formatCurrency,
    formatNumber
  }), [
    language,
    setLanguage,
    syncFromUserIfUnset,
    locale,
    t,
    tUnit,
    tError,
    formatDate,
    formatDateTime,
    formatTime,
    formatCurrency,
    formatNumber
  ]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
};
