import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

const ConfirmDialog = ({
  open,
  title,
  message,
  confirmText,
  cancelText,
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel
}) => {
  const { t } = useLanguage();
  if (!open) return null;

  const resolvedTitle = title ?? t('confirm.defaultTitle');
  const resolvedMessage = message ?? t('confirm.defaultMessage');
  const resolvedConfirm = confirmText ?? t('confirm.defaultConfirm');
  const resolvedCancel = cancelText ?? t('confirm.defaultCancel');

  const confirmClasses = variant === 'danger'
    ? 'bg-red-600 hover:bg-red-500 text-white'
    : 'bg-indigo-600 hover:bg-indigo-500 text-white';

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="glass-panel w-full max-w-md rounded-2xl p-6 border border-slate-700 shadow-2xl">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className={`p-2 rounded-xl border ${
              variant === 'danger'
                ? 'bg-red-500/10 border-red-500/25 text-red-400'
                : 'bg-indigo-500/10 border-indigo-500/25 text-indigo-400'
            }`}>
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-white">{resolvedTitle}</h3>
          </div>
          <button onClick={onCancel} disabled={loading} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed mb-6">{resolvedMessage}</p>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-sm font-medium cursor-pointer disabled:opacity-50"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 ${confirmClasses}`}
          >
            {loading ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
            ) : (
              resolvedConfirm
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmDialog;
