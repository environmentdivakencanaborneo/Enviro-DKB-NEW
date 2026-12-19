/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import Modal from './Modal';
import { WqLocation } from '../types';
import { wqLocationService } from '../services/wqLocationService';
import { MapPin, Plus, X, Edit2, CheckCircle2, XCircle, AlertCircle } from 'lucide-react';
import StatusBadge from './StatusBadge';

interface WqLocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  locations: WqLocation[];
  canManage: boolean;
  onLocationUpdated?: (updated: WqLocation, previousCode: string) => void;
}

export default function WqLocationModal({
  isOpen,
  onClose,
  locations,
  canManage,
  onLocationUpdated,
}: WqLocationModalProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Add form fields
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [defaultSource, setDefaultSource] = useState('Settling Pond Outlet');
  const [docSuffix, setDocSuffix] = useState('');
  const [kelasAir, setKelasAir] = useState<'I' | 'II' | 'III' | 'IV'>('II');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit fields
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editSource, setEditSource] = useState('');
  const [editDocSuffix, setEditDocSuffix] = useState('');
  const [editKelasAir, setEditKelasAir] = useState<'I' | 'II' | 'III' | 'IV'>('II');

  const handleStartEdit = (loc: WqLocation) => {
    setErrorMsg(null);
    setEditingId(loc.id);
    setEditCode(loc.code);
    setEditName(loc.name);
    setEditSource(loc.defaultSource);
    setEditDocSuffix(loc.docSuffix || '');
    setEditKelasAir(loc.kelasAir || 'II');
  };

  const handleSaveEdit = async (id: string) => {
    if (!canManage || isSubmitting) return;
    setErrorMsg(null);
    const cleanCode = editCode.trim().toUpperCase();
    const cleanName = editName.trim();
    const cleanSource = editSource.trim();

    if (cleanCode.length < 2 || cleanCode.length > 20) {
      setErrorMsg('Kode / ID titik wajib 2–20 karakter.');
      return;
    }
    if (cleanName.length < 3) {
      setErrorMsg('Nama titik sampling minimal 3 karakter.');
      return;
    }
    if (cleanSource.length < 2) {
      setErrorMsg('Sumber air limbah default minimal 2 karakter.');
      return;
    }
    if (locations.some((l) => l.id !== id && l.code.trim().toUpperCase() === cleanCode)) {
      setErrorMsg(`Kode titik ${cleanCode} sudah digunakan oleh lokasi lain.`);
      return;
    }

    try {
      setIsSubmitting(true);
      const updatedFields = {
        code: cleanCode,
        name: cleanName,
        defaultSource: cleanSource,
        docSuffix: editDocSuffix.trim(),
        kelasAir: editKelasAir,
      };
      const existingLoc = locations.find((l) => l.id === id);
      await wqLocationService.update(id, updatedFields);
      if (existingLoc && onLocationUpdated) {
        onLocationUpdated({ ...existingLoc, ...updatedFields }, existingLoc.code);
      }
      setEditingId(null);
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengubah titik sampling.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (loc: WqLocation) => {
    if (!canManage || isSubmitting) return;
    setErrorMsg(null);
    try {
      setIsSubmitting(true);
      await wqLocationService.update(loc.id, {
        isActive: !loc.isActive,
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengubah status keaktifan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || isSubmitting) return;
    setErrorMsg(null);

    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    const cleanSource = defaultSource.trim();

    if (cleanCode.length < 2 || cleanCode.length > 20) {
      setErrorMsg('Kode / ID titik wajib 2–20 karakter.');
      return;
    }
    if (cleanName.length < 3) {
      setErrorMsg('Nama titik sampling minimal 3 karakter.');
      return;
    }
    if (cleanSource.length < 2) {
      setErrorMsg('Sumber air limbah default minimal 2 karakter.');
      return;
    }

    if (locations.some((l) => l.code.trim().toUpperCase() === cleanCode)) {
      setErrorMsg(`Titik sampling dengan kode ${cleanCode} sudah terdaftar.`);
      return;
    }

    try {
      setIsSubmitting(true);
      await wqLocationService.add({
        code: cleanCode,
        name: name.trim(),
        defaultSource: defaultSource.trim(),
        docSuffix: docSuffix.trim(),
        kelasAir,
        isActive: true,
      });

      // Reset
      setCode('');
      setName('');
      setDefaultSource('Settling Pond Outlet');
      setDocSuffix('');
      setKelasAir('II');
      setShowAddForm(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal menambahkan titik sampling.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      titleId="wq-location-modal-title"
      maxWidthClass="max-w-2xl"
      panelClassName="flex flex-col overflow-hidden text-left shadow-2xl"
    >
          {/* Header */}
          <div className="px-6 py-4 border-b border-border-subtle flex items-center justify-between bg-bg-2/60">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-neon-cyan/15 border border-neon-cyan/35 flex items-center justify-center text-neon-cyan">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <h3 id="wq-location-modal-title" className="text-sm font-bold text-text-hi font-heading">
                  Kelola Master Titik Sampling Air Limbah
                </h3>
                <p className="text-[11px] text-text-mid">
                  Koleksi master titik KPL / Settling Pond (Wewenang Superintendent ke atas)
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Tutup kelola titik sampling"
              title="Tutup (Esc)"
              onClick={onClose}
              className="p-2 min-w-10 min-h-10 flex items-center justify-center rounded-lg text-text-low hover:text-text-hi hover:bg-bg-2 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-6 overflow-y-auto space-y-4 flex-1">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-neon-red/10 border border-neon-red/35 text-neon-red text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Action Bar */}
            {canManage && (
              <div className="flex justify-between items-center">
                <span className="text-xs text-text-mid font-medium">
                  Total Terdaftar: <strong className="text-text-hi font-mono tabular-nums">{locations.length} Lokasi</strong>
                </span>
                {!showAddForm && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setShowAddForm(true);
                    }}
                    className="neon-btn-primary px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Titik Baru
                  </button>
                )}
              </div>
            )}

            {/* New Point Form */}
            {showAddForm && canManage && (
              <form
                onSubmit={handleCreate}
                className="p-4 rounded-xl border border-neon-cyan/35 bg-neon-cyan/5 space-y-3 animate-slide-up"
              >
                <div className="flex items-center justify-between pb-1 border-b border-neon-cyan/25">
                  <span className="text-xs font-bold text-neon-cyan font-heading">
                    Tambah Titik Sampling Baru
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="text-xs text-text-low hover:text-text-hi cursor-pointer"
                  >
                    Batal
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-text-low uppercase mb-1">
                      Kode Titik (cth: KPL-02) *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="KPL-02"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono uppercase"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-text-low uppercase mb-1">
                      Nama Titik Sampling *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="KPL Tambang Blok Selatan"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-text-low uppercase mb-1">
                      Sumber Air Limbah Default *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Settling Pond Outlet"
                      value={defaultSource}
                      onChange={(e) => setDefaultSource(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-text-low uppercase mb-1">
                      Suffix Dokumen (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="cth: SP-02"
                      value={docSuffix}
                      onChange={(e) => setDocSuffix(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-text-low uppercase mb-1">
                      Kelas Air (PP 22/2021 Lampiran VI)
                    </label>
                    <select
                      value={kelasAir}
                      onChange={(e) => setKelasAir(e.target.value as any)}
                      className="w-full px-3 py-1.5 text-xs cursor-pointer"
                    >
                      <option value="I">Kelas I</option>
                      <option value="II">Kelas II (Default)</option>
                      <option value="III">Kelas III</option>
                      <option value="IV">Kelas IV</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-3 py-1.5 text-xs text-text-mid hover:text-text-hi cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="neon-btn-primary px-4 py-1.5 text-xs rounded-lg cursor-pointer"
                  >
                    {isSubmitting ? 'Menyimpan...' : 'Simpan Titik'}
                  </button>
                </div>
              </form>
            )}

            {/* List of locations */}
            <div className="border border-border-neon rounded-xl overflow-hidden divide-y divide-border-subtle bg-bg-1/40">
              {locations.length === 0 ? (
                <div className="p-8 text-center text-text-low text-xs">
                  Belum ada master titik sampling terdaftar.
                </div>
              ) : (
                locations.map((loc) => {
                  const isEditingThis = editingId === loc.id;

                  return (
                    <div
                      key={loc.id}
                      className={`p-3.5 transition-colors ${
                        !loc.isActive ? 'bg-bg-0/40 opacity-75' : 'bg-transparent hover:bg-bg-2/50'
                      }`}
                    >
                      {isEditingThis ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                            <div>
                              <label className="text-[10px] text-text-low font-bold block mb-0.5 uppercase">
                                Kode / ID Titik *
                              </label>
                              <input
                                id={`wq-edit-code-${loc.id}`}
                                type="text"
                                required
                                maxLength={20}
                                placeholder="MEA-01"
                                value={editCode}
                                onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                                className="w-full px-2 py-1 text-xs font-mono uppercase"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-text-low font-bold block mb-0.5 uppercase">
                                Nama Titik *
                              </label>
                              <input
                                type="text"
                                required
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="w-full px-2 py-1 text-xs"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-text-low font-bold block mb-0.5 uppercase">
                                Sumber Default *
                              </label>
                              <input
                                type="text"
                                required
                                value={editSource}
                                onChange={(e) => setEditSource(e.target.value)}
                                className="w-full px-2 py-1 text-xs"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-text-low font-bold block mb-0.5 uppercase">
                                Suffix Dokumen
                              </label>
                              <input
                                type="text"
                                value={editDocSuffix}
                                onChange={(e) => setEditDocSuffix(e.target.value)}
                                className="w-full px-2 py-1 text-xs"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-text-low font-bold block mb-0.5 uppercase">
                                Kelas Air
                              </label>
                              <select
                                value={editKelasAir}
                                onChange={(e) => setEditKelasAir(e.target.value as any)}
                                className="w-full px-2 py-1 text-xs cursor-pointer"
                              >
                                <option value="I">Kelas I</option>
                                <option value="II">Kelas II</option>
                                <option value="III">Kelas III</option>
                                <option value="IV">Kelas IV</option>
                              </select>
                            </div>
                          </div>
                          {editCode.trim().toUpperCase() !== loc.code.trim().toUpperCase() && (
                            <p className="text-[10.5px] text-neon-amber">
                              Kode titik akan diperbarui dari <span className="font-mono font-bold">{loc.code}</span> ke{' '}
                              <span className="font-mono font-bold">{editCode.trim().toUpperCase() || '-'}</span> untuk form input &amp; master lokasi.
                            </p>
                          )}
                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                setEditingId(null);
                              }}
                              className="px-2.5 py-1 text-xs text-text-mid hover:text-text-hi cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => handleSaveEdit(loc.id)}
                              className="neon-btn-primary px-3 py-1 rounded text-xs cursor-pointer"
                            >
                              {isSubmitting ? 'Menyimpan...' : 'Simpan'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-bg-0/80 text-neon-cyan border border-border-neon">
                                {loc.code}
                              </span>
                              <span className="font-semibold text-xs text-text-hi truncate">
                                {loc.name}
                              </span>
                              <span className="badge-monitored text-[10px] px-1.5 py-0.5 rounded font-mono">
                                Kelas {loc.kelasAir || 'II'}
                              </span>
                              <StatusBadge status={loc.isActive ? 'Aktif' : 'Non-compliant'} label={loc.isActive ? 'Aktif' : 'Nonaktif'} />
                            </div>
                            <div className="text-[11px] text-text-mid mt-1 flex items-center gap-3 flex-wrap">
                              <span>Sumber: {loc.defaultSource}</span>
                              {loc.docSuffix && (
                                <span>Suffix Dokumen: {loc.docSuffix}</span>
                              )}
                              <span className="text-text-low font-mono text-[10px]">
                                Label: {loc.name} ({loc.code})
                              </span>
                            </div>
                          </div>

                          {canManage && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEdit(loc)}
                                className="p-2 min-w-9 min-h-9 flex items-center justify-center rounded-lg text-text-mid hover:text-neon-cyan hover:bg-neon-cyan/10 transition-colors cursor-pointer"
                                title="Ubah Titik"
                                aria-label={`Ubah titik ${loc.code}`}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => handleToggleActive(loc)}
                                className={`p-2 min-w-9 min-h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                                  loc.isActive
                                    ? 'text-neon-red hover:bg-neon-red/15'
                                    : 'text-neon-green hover:bg-neon-green/15'
                                }`}
                                title={loc.isActive ? 'Nonaktifkan Titik' : 'Aktifkan Titik'}
                                aria-label={loc.isActive ? `Nonaktifkan titik ${loc.code}` : `Aktifkan titik ${loc.code}`}
                              >
                                {loc.isActive ? (
                                  <XCircle className="w-3.5 h-3.5" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3 border-t border-border-subtle bg-bg-2/60 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-bg-1 border border-border-subtle hover:bg-bg-2 text-text-mid hover:text-text-hi font-medium text-xs rounded-xl transition-colors cursor-pointer"
            >
              Tutup
            </button>
          </div>
    </Modal>
  );
}
