import React, { useState } from 'react';
import { Users, UserPlus, Trash2, Edit2, X, Phone } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import { useLanguage } from '../../context/LanguageContext';

const WorkersTab = ({ workers = [], branches = [], activeBranchId, onRefresh, showToast }) => {
  const { t, tError, formatCurrency, formatNumber } = useLanguage();
  const [form, setForm] = useState({ name: '', username: '', password: '', contact: '', branch_id: '' });
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const handleAddWorker = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/shop/workers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          branch_id: form.branch_id || activeBranchId
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('workers.toastAddFailed'));
      showToast(t('workers.toastCreated', { name: form.name, username: form.username }));
      setForm({ name: '', username: '', password: '', contact: '', branch_id: '' });
      onRefresh();
    } catch (err) {
      showToast(tError(err.message, 'workers.toastAddFailed'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateWorker = async (e) => {
    e.preventDefault();
    if (!editing) return;
    try {
      const res = await fetch(`/api/shop/workers/${editing.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editing.name,
          contact: editing.contact || '',
          branch_id: editing.shop_id,
          password: editing.newPassword || ''
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('workers.toastUpdateFailed'));
      showToast(t('workers.toastUpdated'));
      setEditing(null);
      onRefresh();
    } catch (err) {
      showToast(tError(err.message, 'workers.toastUpdateFailed'), 'error');
    }
  };

  const handleDeleteWorker = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/shop/workers/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('workers.toastDeleteFailed'));
      showToast(t('workers.toastDeleted', { name: deleteTarget.name }));
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      showToast(tError(err.message, 'workers.toastDeleteFailed'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Workers Table */}
      <div className="lg:col-span-8 glass-panel p-6 rounded-2xl">
        <div className="mb-5">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-400" />
            {t('workers.title')}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('workers.subtitle')}
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/20">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/50 text-[11px] uppercase text-slate-400">
                <th className="py-3 px-4">{t('workers.colWorker')}</th>
                <th className="py-3 px-4">{t('workers.colUsername')}</th>
                <th className="py-3 px-4">{t('workers.colBranch')}</th>
                <th className="py-3 px-4 text-right">{t('workers.colTodaySales')}</th>
                <th className="py-3 px-4 text-center">{t('workers.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {workers.length === 0 ? (
                <tr>
                  <td colSpan="5" className="py-10 text-center text-slate-500">
                    {t('workers.empty')}
                  </td>
                </tr>
              ) : (
                workers.map(w => (
                  <tr key={w.id} className="hover:bg-slate-900/20">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{w.name}</div>
                      {w.contact && (
                        <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                          <Phone className="w-2.5 h-2.5" /> {w.contact}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300">@{w.username}</td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/25 text-indigo-300 text-[10px] font-semibold">
                        {w.branch_name || t('app.defaultBranch')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="font-mono font-bold text-emerald-400">{formatCurrency(w.today_sales_amount || 0)}</div>
                      <div className="text-[10px] text-slate-500">{t('workers.salesCount', { count: formatNumber(w.today_transactions || 0) })}</div>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => setEditing({ ...w, newPassword: '' })}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          title={t('workers.editTitle')}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleteTarget(w)}
                          className="p-1.5 rounded-lg bg-red-950/30 hover:bg-red-950/60 text-red-400 cursor-pointer"
                          title={t('workers.deleteTitle')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Worker Form */}
      <div className="lg:col-span-4 glass-panel p-6 rounded-2xl h-fit">
        <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-4">
          <UserPlus className="w-4 h-4 text-indigo-400" />
          {t('workers.addWorkerTitle')}
        </h3>

        <form onSubmit={handleAddWorker} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">{t('workers.fullNameReq')}</label>
            <input
              type="text" required placeholder={t('workers.fullNamePlaceholder')}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">{t('workers.usernameReq')}</label>
            <input
              type="text" required placeholder={t('workers.usernamePlaceholder')}
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">{t('workers.contactOptional')}</label>
            <input
              type="tel" placeholder={t('workers.contactPlaceholder')}
              value={form.contact}
              onChange={(e) => setForm({ ...form, contact: e.target.value })}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">{t('workers.passwordReq')}</label>
            <input
              type="password" required minLength={6} placeholder={t('workers.passwordPlaceholder')}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">{t('workers.assignBranch')}</label>
            <select
              value={form.branch_id || activeBranchId || ''}
              onChange={(e) => setForm({ ...form, branch_id: e.target.value })}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
            >
              {branches.map(b => (
                <option key={b.id} value={b.id}>{b.branch_name}</option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-xl cursor-pointer disabled:opacity-50 mt-2"
          >
            {submitting ? t('common.creating') : t('workers.createWorkerBtn')}
          </button>
        </form>
      </div>

      {/* Edit Worker Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel w-full max-w-md rounded-2xl p-6 border border-slate-700 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white">{t('workers.editModalTitle', { username: editing.username })}</h3>
              <button onClick={() => setEditing(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateWorker} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">{t('workers.fullNameLabel')}</label>
                <input
                  type="text" required value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t('workers.contactLabel')}</label>
                <input
                  type="tel" value={editing.contact || ''}
                  onChange={(e) => setEditing({ ...editing, contact: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t('workers.assignedBranch')}</label>
                <select
                  value={editing.shop_id}
                  onChange={(e) => setEditing({ ...editing, shop_id: parseInt(e.target.value, 10) })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
                >
                  {branches.map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t('workers.resetPasswordLabel')}</label>
                <input
                  type="password" placeholder={t('workers.resetPasswordPlaceholder')}
                  value={editing.newPassword || ''}
                  onChange={(e) => setEditing({ ...editing, newPassword: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="flex-1 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">
                  {t('common.cancel')}
                </button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer">
                  {t('common.saveChanges')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('workers.confirmDeleteTitle')}
        message={t('workers.confirmDeleteMsg', { name: deleteTarget?.name || '', username: deleteTarget?.username || '' })}
        confirmText={t('workers.confirmDeleteBtn')}
        loading={deleting}
        onConfirm={handleDeleteWorker}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default WorkersTab;
