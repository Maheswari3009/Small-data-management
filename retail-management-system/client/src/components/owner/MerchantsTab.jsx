import React, { useState } from 'react';
import {
  Truck, Plus, Search, Edit2, Trash2, Phone, MapPin,
  Mail, Package, X, Building, Check
} from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import { useLanguage } from '../../context/LanguageContext';

const EMPTY_FORM = {
  name: '',
  business_name: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
  product_ids: []
};

const MerchantsTab = ({ merchants = [], allProducts = [], onRefresh, showToast }) => {
  const { t, tError, formatNumber } = useLanguage();
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = merchants.filter(m => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (m.name || '').toLowerCase().includes(q) ||
      (m.business_name || '').toLowerCase().includes(q) ||
      (m.phone || '').toLowerCase().includes(q) ||
      (m.address || '').toLowerCase().includes(q) ||
      (m.products || []).some(p => p.name.toLowerCase().includes(q))
    );
  });

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (m) => {
    setEditing(m);
    setForm({
      name: m.name || '',
      business_name: m.business_name || '',
      phone: m.phone || '',
      email: m.email || '',
      address: m.address || '',
      notes: m.notes || '',
      product_ids: m.product_ids || []
    });
    setShowModal(true);
  };

  const toggleProductId = (pid) => {
    setForm(prev => {
      const exists = prev.product_ids.includes(pid);
      return {
        ...prev,
        product_ids: exists
          ? prev.product_ids.filter(id => id !== pid)
          : [...prev.product_ids, pid]
      };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const url = editing ? `/api/merchants/${editing.id}` : '/api/merchants';
      const method = editing ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('merchants.toastSaveFailed'));

      showToast(editing ? t('merchants.toastUpdated') : t('merchants.toastAdded'));
      setShowModal(false);
      setEditing(null);
      setForm(EMPTY_FORM);
      onRefresh();
    } catch (err) {
      showToast(tError(err.message, 'merchants.toastSaveFailed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/merchants/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('merchants.toastDeleteFailed'));
      showToast(t('merchants.toastDeleted', { name: deleteTarget.name }));
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      showToast(tError(err.message, 'merchants.toastDeleteFailed'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-panel p-6 rounded-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Truck className="w-5 h-5 text-indigo-400" />
              {t('merchants.title')}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('merchants.subtitle')}
            </p>
          </div>
          <button
            onClick={openAdd}
            className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold py-2.5 px-4 rounded-xl flex items-center gap-1.5 self-start cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('merchants.addMerchant')}</span>
          </button>
        </div>

        {/* Search */}
        <div className="relative mb-5 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder={t('merchants.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700/70 rounded-xl py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        {/* Cards Grid */}
        {filtered.length === 0 ? (
          <div className="text-center py-12 border border-dashed border-slate-800 rounded-2xl bg-slate-950/30">
            <Truck className="w-10 h-10 text-slate-700 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-300">
              {search ? t('merchants.emptySearch') : t('merchants.emptyDefault')}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {t('merchants.emptyHint')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map(m => (
              <div key={m.id} className="glass-card p-5 rounded-2xl flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <h3 className="font-bold text-white text-sm">{m.name}</h3>
                      {m.business_name && (
                        <p className="text-xs text-indigo-300 flex items-center gap-1 mt-0.5">
                          <Building className="w-3 h-3" /> {m.business_name}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => openEdit(m)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
                        title={t('merchants.editTitle')}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setDeleteTarget(m)}
                        className="p-1.5 rounded-lg bg-red-950/30 hover:bg-red-950/60 text-red-400 cursor-pointer"
                        title={t('merchants.deleteTitle')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-300 mb-3">
                    <p className="flex items-center gap-2 font-mono text-emerald-400">
                      <Phone className="w-3.5 h-3.5 shrink-0" />
                      <span>{m.phone}</span>
                    </p>
                    {m.email && (
                      <p className="flex items-center gap-2 text-slate-400 truncate">
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{m.email}</span>
                      </p>
                    )}
                    {m.address && (
                      <p className="flex items-start gap-2 text-slate-400">
                        <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{m.address}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Linked Products */}
                <div className="border-t border-slate-800/80 pt-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
                    <span className="flex items-center gap-1 font-medium">
                      <Package className="w-3 h-3 text-indigo-400" />
                      {t('merchants.suppliedProducts', { count: formatNumber(m.product_count || 0) })}
                    </span>
                  </div>
                  {(m.products || []).length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic">{t('merchants.noProductsLinked')}</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {m.products.slice(0, 5).map(p => (
                        <span
                          key={p.id}
                          className={`text-[10px] px-2 py-0.5 rounded-full border ${
                            p.quantity_in_stock <= p.low_stock_threshold
                              ? 'bg-red-500/10 border-red-500/25 text-red-300'
                              : 'bg-slate-900 border-slate-700 text-slate-300'
                          }`}
                        >
                          {p.name}
                        </span>
                      ))}
                      {m.products.length > 5 && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300">
                          +{m.products.length - 5} {t('common.more')}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="glass-panel w-full max-w-lg rounded-2xl p-6 border border-slate-700 shadow-2xl my-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white">
                {editing ? t('merchants.editModalTitle') : t('merchants.addModalTitle')}
              </h3>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">{t('merchants.merchantNameReq')}</label>
                  <input
                    type="text" required placeholder={t('merchants.merchantNamePlaceholder')}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">{t('merchants.businessNameOptional')}</label>
                  <input
                    type="text" placeholder={t('merchants.businessNamePlaceholder')}
                    value={form.business_name}
                    onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">{t('merchants.phoneReq')}</label>
                  <input
                    type="tel" required placeholder={t('merchants.phonePlaceholder')}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white font-mono focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">{t('merchants.emailOptional')}</label>
                  <input
                    type="email" placeholder={t('merchants.emailPlaceholder')}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">{t('merchants.addressOptional')}</label>
                <input
                  type="text" placeholder={t('merchants.addressPlaceholder')}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1">{t('merchants.notesOptional')}</label>
                <input
                  type="text" placeholder={t('merchants.notesPlaceholder')}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* Associate Products */}
              <div>
                <label className="block text-slate-300 mb-1.5">
                  {t('merchants.productsSuppliedLabel', { count: form.product_ids.length })}
                </label>
                <div className="max-h-40 overflow-y-auto bg-slate-950/60 border border-slate-800 rounded-xl p-2 space-y-1">
                  {allProducts.length === 0 ? (
                    <p className="text-slate-500 text-center py-3">{t('merchants.noProductsBranch')}</p>
                  ) : (
                    allProducts.map(p => {
                      const selected = form.product_ids.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleProductId(p.id)}
                          className={`w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-left transition-all cursor-pointer ${
                            selected
                              ? 'bg-indigo-600/20 border border-indigo-500/40 text-white'
                              : 'hover:bg-slate-900 text-slate-300 border border-transparent'
                          }`}
                        >
                          <span>{p.name} <span className="text-slate-500">({p.category})</span></span>
                          {selected && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-medium cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? t('common.saving') : (editing ? t('common.saveChanges') : t('merchants.addMerchant'))}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('merchants.confirmDeleteTitle')}
        message={t('merchants.confirmDeleteMsg', { name: deleteTarget?.name || '' })}
        confirmText={t('merchants.confirmDeleteBtn')}
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default MerchantsTab;
