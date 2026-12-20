import React, { useState, useEffect } from 'react';
import {
  Store, Building2, Volume2, VolumeX, Globe, Clock, Plus,
  MapPin, Phone, User, CheckCircle2, Percent, AlertTriangle, RefreshCw
} from 'lucide-react';
import { APP_TIMEZONE } from '../../utils/datetime';
import { calculateMarginPricing } from '../../utils/pricing';
import { useLanguage } from '../../context/LanguageContext';

const SettingsTab = ({
  user,
  shopForm,
  setShopForm,
  onUpdateShop,
  branches = [],
  activeBranchId,
  onSwitchBranch,
  onOpenAddBranch,
  voiceEnabled,
  voiceLanguage,
  voiceError,
  serverTtsConfigured,
  serverTtsProvider,
  availableLanguages = [],
  detectedVoices = [],
  lastPlayedInfo = null,
  browserInfo = null,
  voicesChangedCount = 0,
  onSavePreferences,
  onTestVoice,
  onRefreshVoices,
  showToast
}) => {
  const { language, setLanguage, languages, t, tError, formatDateTime, formatCurrency } = useLanguage();
  const [ownerName, setOwnerName] = useState(user?.name || '');
  const [ownerContact, setOwnerContact] = useState(user?.contact || '');
  const [selectedLang, setSelectedLang] = useState(language || voiceLanguage || 'en');
  const [enabled, setEnabled] = useState(Boolean(voiceEnabled));
  const [targetMargin, setTargetMargin] = useState(user?.target_profit_margin ?? 40);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [voiceFilter, setVoiceFilter] = useState('relevant'); // 'relevant' | 'all'

  useEffect(() => {
    setOwnerName(user?.name || '');
    setOwnerContact(user?.contact || '');
    setSelectedLang(language || voiceLanguage || 'en');
    setEnabled(Boolean(voiceEnabled));
    setTargetMargin(user?.target_profit_margin ?? 40);
  }, [user, voiceLanguage, voiceEnabled, language]);

  const samplePricing = calculateMarginPricing(100, targetMargin, 1);

  const handleSelectLanguage = async (langId) => {
    setSelectedLang(langId);
    // Immediately switch entire app UI & voice language without page refresh
    setLanguage(langId);
    const meta = languages.find(l => l.id === langId);
    showToast(t('settings.toastLanguageChanged', { lang: meta?.native || langId }));
    try {
      await onSavePreferences({ voice_language: langId });
    } catch {
      // localStorage already preserves the language choice on this browser
    }
  };

  const handleSaveVoiceAndProfile = async (e) => {
    e.preventDefault();
    const numMargin = Number(targetMargin);
    if (!Number.isFinite(numMargin) || numMargin < 0 || numMargin > 500) {
      showToast(t('settings.valMarginRange'), 'error');
      return;
    }
    setSavingPrefs(true);
    try {
      setLanguage(selectedLang);
      await onSavePreferences({
        name: ownerName.trim(),
        contact: ownerContact.trim(),
        voice_enabled: enabled,
        voice_language: selectedLang,
        target_profit_margin: numMargin
      });
      showToast(t('settings.toastPrefsSaved'));
    } catch (err) {
      showToast(tError(err.message), 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const statusLabel = (status) => {
    if (status === 'speaking') return t('voice.statusSpeaking');
    if (status === 'ended') return t('voice.statusEnded');
    if (status === 'error') return t('voice.statusError');
    if (status === 'timeout') return t('voice.statusTimeout');
    return status || 'ok';
  };

  return (
    <div className="space-y-6">
      {/* Multilingual UI, Voice Notification & Profit Margin Settings */}
      <div className="glass-panel p-6 rounded-2xl border border-purple-500/20">
        <div className="mb-5">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Volume2 className="w-5 h-5 text-purple-400" />
            {t('settings.title')}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('settings.subtitle')}
          </p>
        </div>

        <form onSubmit={handleSaveVoiceAndProfile} className="space-y-6 text-xs">
          {/* Global Application & Voice Language Selector */}
          <div className="bg-indigo-950/20 border border-indigo-500/25 rounded-2xl p-4 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Globe className="w-4 h-4 text-indigo-400" />
                {t('settings.appLanguageTitle')}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings.appLanguageSubtitle')}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {languages.map(l => {
                const isActive = language === l.id;
                return (
                  <button
                    key={`app-lang-${l.id}`}
                    type="button"
                    onClick={() => handleSelectLanguage(l.id)}
                    className={`py-2.5 px-4 rounded-xl border font-bold text-sm transition-all cursor-pointer flex items-center justify-center gap-2 ${
                      isActive
                        ? 'bg-indigo-600 border-indigo-400 text-white shadow-lg shadow-indigo-600/20'
                        : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span>{l.native}</span>
                    <span className="text-[11px] opacity-75">({l.label})</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Profile */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-300 font-medium mb-1">{t('settings.ownerNameLabel')}</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 pl-9 pr-3 text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">{t('settings.ownerContactLabel')}</label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="tel"
                  value={ownerContact}
                  onChange={(e) => setOwnerContact(e.target.value)}
                  placeholder={t('settings.ownerContactPlaceholder')}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 pl-9 pr-3 text-white"
                />
              </div>
            </div>
          </div>

          {/* Target Profit Margin Config */}
          <div className="bg-emerald-950/15 border border-emerald-500/25 rounded-2xl p-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <Percent className="w-4 h-4 text-emerald-400" />
                  {t('settings.profitMarkupTitle')}
                </h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  {t('settings.formulaLabel')}{' '}
                  <code className="font-mono text-emerald-300">
                    {t('settings.formulaText', { percent: samplePricing.profit_margin })}
                  </code>
                </p>
                <p className="text-[11px] text-emerald-300 mt-1 font-mono">
                  {t('settings.exampleText', {
                    percent: samplePricing.profit_margin,
                    profit: formatCurrency(samplePricing.expected_profit_per_unit),
                    sell: formatCurrency(samplePricing.suggested_selling_price)
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="500"
                  value={targetMargin}
                  onChange={(e) => setTargetMargin(e.target.value)}
                  className="w-24 bg-slate-900 border border-emerald-500/50 rounded-xl py-2 px-3 text-white font-bold font-mono text-center text-sm"
                />
                <span className="text-sm font-bold text-emerald-400">%</span>
              </div>
            </div>
          </div>

          {/* Voice Language Selection + Status + Test All 3 Buttons */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-slate-300 font-medium flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-400" /> {t('settings.preferredLangLabel')}
                </label>
                {onRefreshVoices && (
                  <button
                    type="button"
                    onClick={onRefreshVoices}
                    className="text-[10px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" /> {t('settings.refreshVoices')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {languages.map(l => {
                  const info = availableLanguages.find(a => a.id === l.id);
                  const active = selectedLang === l.id;
                  return (
                    <div
                      key={l.id}
                      onClick={() => handleSelectLanguage(l.id)}
                      className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        active
                          ? 'bg-purple-600/20 border-purple-500 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-sm">{l.native}</span>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold border ${
                            info?.hasSystemVoice
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                              : info?.hasServerFallback
                                ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300'
                                : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                          }`}>
                            {info?.hasSystemVoice
                              ? t('settings.badgeAvailable')
                              : info?.hasServerFallback
                                ? t('settings.badgeServerTts')
                                : t('settings.badgeUnavailable')}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">{l.label} ({l.bcp47})</div>
                        {info?.voiceName ? (
                          <div className="text-[9px] text-emerald-400/90 mt-1 truncate" title={info.voiceName}>
                            {info.voiceName}
                          </div>
                        ) : !info?.hasServerFallback ? (
                          <div className="text-[9px] text-amber-300/90 mt-1">
                            {t('settings.noVoiceForTag', { tag: l.bcp47 })}
                          </div>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTestVoice(shopForm.branch_name, l.id);
                        }}
                        className="w-full py-1.5 rounded-lg bg-slate-950/60 hover:bg-purple-600/40 border border-slate-700 text-[11px] font-semibold text-purple-200 flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Volume2 className="w-3 h-3" /> {t('settings.testLangBtn', { lang: l.native })}
                      </button>
                    </div>
                  );
                })}
              </div>

              {(() => {
                const selectedInfo = availableLanguages.find(a => a.id === selectedLang);
                const inlineWarning = selectedInfo?.unavailableMessage;
                const displayWarning = voiceError || inlineWarning;
                return displayWarning ? (
                  <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-200 p-3 rounded-xl text-[11px] leading-relaxed">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                    <span>{displayWarning}</span>
                  </div>
                ) : null;
              })()}

              <p className="text-[10px] text-slate-400">
                {t('settings.serverTtsLabel')}{' '}
                <strong className={serverTtsConfigured ? 'text-emerald-400' : 'text-amber-300'}>
                  {serverTtsConfigured
                    ? t('settings.serverTtsConfigured', { provider: serverTtsProvider })
                    : t('settings.serverTtsNotConfigured')}
                </strong>
                {' '}• {t('settings.browserVoicesDetected', { count: detectedVoices.length })}
              </p>

              {/* Voice Diagnostics Section */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-3 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-200 flex items-center gap-2">
                    <span>{t('settings.diagnosticsTitle')}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 font-mono">
                      {browserInfo?.label || '—'}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {t('settings.diagnosticsVoices')} <strong className="text-white">{detectedVoices.length}</strong>
                    {' '}• {t('settings.diagnosticsEvents')} <strong className="text-white">{voicesChangedCount}</strong>
                  </span>
                </div>

                {/* Selected voice summary for each language */}
                <div className="overflow-x-auto rounded-lg border border-slate-800/80">
                  <table className="w-full text-left border-collapse text-[10px]">
                    <thead>
                      <tr className="bg-slate-900/70 text-slate-400 border-b border-slate-800">
                        <th className="py-1.5 px-2.5">{t('settings.diagColLang')}</th>
                        <th className="py-1.5 px-2.5">{t('settings.diagColTarget')}</th>
                        <th className="py-1.5 px-2.5">{t('settings.diagColSelected')}</th>
                        <th className="py-1.5 px-2.5">{t('settings.diagColMatched')}</th>
                        <th className="py-1.5 px-2.5">{t('settings.diagColType')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {languages.map(l => {
                        const info = availableLanguages.find(a => a.id === l.id);
                        return (
                          <tr key={`diag-${l.id}`}>
                            <td className="py-1.5 px-2.5 font-semibold text-slate-200">{l.native}</td>
                            <td className="py-1.5 px-2.5 font-mono text-slate-400">{l.bcp47}</td>
                            <td className={`py-1.5 px-2.5 font-mono ${info?.hasSystemVoice ? 'text-emerald-300' : 'text-amber-300'}`}>
                              {info?.voiceName ? info.voiceName.replace(/\s*\([^)]*\)\s*$/, '') : t('settings.diagUnavailableFallback')}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono text-slate-300">{info?.voiceLang || '—'}</td>
                            <td className="py-1.5 px-2.5 text-slate-400">
                              {info?.hasSystemVoice
                                ? (info.voiceLocal ? t('settings.typeLocal') : t('settings.typeOnline'))
                                : info?.hasServerFallback
                                  ? t('settings.badgeServerTts')
                                  : t('settings.typeMissing')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {lastPlayedInfo && (
                  <div className={`text-[10px] rounded-lg px-2.5 py-1.5 border ${
                    lastPlayedInfo.status === 'error' || lastPlayedInfo.status === 'timeout'
                      ? 'bg-red-950/30 border-red-900/40 text-red-300'
                      : 'bg-emerald-950/20 border-emerald-500/25 text-emerald-300'
                  }`}>
                    {t('settings.lastPlayback', { lang: lastPlayedInfo.language?.toUpperCase() || '' })}{' '}
                    <strong>{statusLabel(lastPlayedInfo.status)}</strong>
                    {' '}• {lastPlayedInfo.engine === 'browser' ? lastPlayedInfo.voice : `${t('settings.badgeServerTts')} (${lastPlayedInfo.provider})`}
                    {lastPlayedInfo.elapsedMs ? ` • ${lastPlayedInfo.elapsedMs}ms` : ''}
                    {lastPlayedInfo.error ? ` • ${t('settings.errorPrefix')} ${lastPlayedInfo.error}` : ''}
                  </div>
                )}

                <details className="text-[10px] border-t border-slate-800/80 pt-2">
                  <summary className="cursor-pointer text-slate-300 font-medium">
                    {t('settings.availableVoicesSummary', { count: detectedVoices.length })}
                  </summary>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVoiceFilter('relevant')}
                      className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
                        voiceFilter === 'relevant'
                          ? 'bg-indigo-600/30 border-indigo-500/50 text-indigo-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {t('settings.filterRelevant')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoiceFilter('all')}
                      className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
                        voiceFilter === 'all'
                          ? 'bg-indigo-600/30 border-indigo-500/50 text-indigo-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {t('common.all')} ({detectedVoices.length})
                    </button>
                  </div>
                  {detectedVoices.length === 0 ? (
                    <p className="mt-2 text-amber-300">
                      {t('settings.noVoicesYet')}
                    </p>
                  ) : (() => {
                    const filtered = voiceFilter === 'all'
                      ? detectedVoices
                      : detectedVoices.filter(v => /^(en|hi|te)/i.test((v.lang || '').replace(/_/g, '-')));
                    return filtered.length === 0 ? (
                      <p className="mt-2 text-slate-400">{t('settings.noFilteredVoices')}</p>
                    ) : (
                      <ul className="mt-2 max-h-40 overflow-y-auto space-y-0.5 text-slate-400 font-mono">
                        {filtered.map((v, i) => {
                          const isTarget = /^(te|hi|en[-_]in)/i.test((v.lang || '').replace(/_/g, '-'));
                          return (
                            <li key={`${v.name}-${v.lang}-${i}`}>
                              <span className={isTarget ? 'text-emerald-400 font-bold' : ''}>
                                {v.name} — {v.lang}
                              </span>
                              {' '}{v.localService ? t('settings.localSuffix') : t('settings.onlineSuffix')}
                              {v.default ? ` ${t('settings.defaultSuffix')}` : ''}
                            </li>
                          );
                        })}
                      </ul>
                    );
                  })()}
                </details>
              </div>
            </div>

            <div className="lg:col-span-4 flex flex-col justify-between bg-slate-900/60 border border-slate-800 rounded-xl p-4">
              <div>
                <span className="text-slate-200 font-semibold block mb-1">{t('settings.voiceNotificationsTitle')}</span>
                <p className="text-[11px] text-slate-400">
                  {t('settings.voiceNotificationsDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnabled(p => !p)}
                className={`mt-3 py-2.5 px-4 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 cursor-pointer ${
                  enabled
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                    : 'bg-red-950/30 border-red-900/40 text-red-400'
                }`}
              >
                {enabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                <span>{enabled ? t('settings.voiceAlertsOn') : t('settings.voiceAlertsOff')}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t('settings.appTimezoneLabel')} <strong className="text-white">{APP_TIMEZONE} ({t('app.timezoneShort')})</strong> • {formatDateTime(new Date())}</span>
            </div>
            <button
              type="submit"
              disabled={savingPrefs}
              className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 px-5 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{savingPrefs ? t('common.saving') : t('settings.savePreferences')}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Shop & Active Branch Details */}
      <div className="glass-panel p-6 rounded-2xl">
        <h2 className="text-lg font-bold text-white flex items-center gap-2 mb-1">
          <Store className="w-5 h-5 text-indigo-400" />
          {t('settings.shopDetailsTitle')}
        </h2>
        <p className="text-xs text-slate-400 mb-5">
          {t('settings.editingActiveBranch')} <strong className="text-indigo-300">{shopForm.branch_name}</strong>
        </p>

        <form onSubmit={onUpdateShop} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-400 mb-1">{t('owner.shopNameReq')}</label>
              <input
                type="text" required
                value={shopForm.shop_name}
                onChange={(e) => setShopForm({ ...shopForm, shop_name: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">{t('owner.branchNameReq')}</label>
              <input
                type="text" required
                value={shopForm.branch_name}
                onChange={(e) => setShopForm({ ...shopForm, branch_name: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">{t('owner.addressLabel')}</label>
            <input
              type="text"
              value={shopForm.address}
              onChange={(e) => setShopForm({ ...shopForm, address: e.target.value })}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-slate-400 mb-1">{t('owner.contactPhoneReq')}</label>
              <input
                type="text" required
                value={shopForm.contact}
                onChange={(e) => setShopForm({ ...shopForm, contact: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">{t('owner.gstinLabel')}</label>
              <input
                type="text"
                value={shopForm.tax_id}
                onChange={(e) => setShopForm({ ...shopForm, tax_id: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">{t('owner.operatingHours')}</label>
              <input
                type="text" placeholder={t('owner.hoursPlaceholder')}
                value={shopForm.hours}
                onChange={(e) => setShopForm({ ...shopForm, hours: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold py-2.5 px-5 rounded-xl cursor-pointer"
          >
            {t('settings.saveShopDetails')}
          </button>
        </form>
      </div>

      {/* Store Branches List */}
      <div className="glass-panel p-6 rounded-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-indigo-400" />
              {t('settings.branchesTitle', { count: branches.length })}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">{t('settings.branchesSubtitle')}</p>
          </div>
          <button
            onClick={onOpenAddBranch}
            className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold py-2 px-4 rounded-xl flex items-center gap-1.5 self-start cursor-pointer"
          >
            <Plus className="w-4 h-4" /> {t('settings.addNewBranch')}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {branches.map(b => {
            const isActive = b.id === activeBranchId;
            return (
              <div
                key={b.id}
                className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                  isActive
                    ? 'bg-indigo-950/20 border-indigo-500/40'
                    : 'bg-slate-900/40 border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="font-bold text-white text-sm">{b.branch_name}</h3>
                    {isActive && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-bold">
                        {t('common.active')}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">{b.address || t('common.addressNotSet')}</span>
                  </p>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-1">
                    <Phone className="w-3 h-3 shrink-0" />
                    <span>{b.contact || '—'}</span>
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-center text-[11px] mt-3 pt-3 border-t border-slate-800">
                    <div><strong className="text-white block">{b.product_count}</strong><span className="text-slate-500">{t('settings.statItems')}</span></div>
                    <div><strong className="text-white block">{b.worker_count}</strong><span className="text-slate-500">{t('settings.statWorkers')}</span></div>
                    <div><strong className={`block ${b.low_stock_count > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>{b.low_stock_count}</strong><span className="text-slate-500">{t('settings.statLow')}</span></div>
                  </div>
                </div>
                {!isActive && (
                  <button
                    onClick={() => onSwitchBranch(b.id)}
                    className="w-full py-2 rounded-xl bg-slate-800 hover:bg-indigo-600 text-xs font-semibold text-white cursor-pointer"
                  >
                    {t('settings.switchBranch')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default SettingsTab;
