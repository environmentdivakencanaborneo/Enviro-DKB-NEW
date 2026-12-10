/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ReclamationGuarantee } from '../types';
import { daysUntilLocal } from './dateUtils';

export interface GuaranteeMetrics {
  totalActiveValue: number;
  reclamationTotal: number;
  postMiningTotal: number;
  activeCount: number;
  renewalCount: number;
  expiringCount: number;
  overdueCount: number;
  totalActiveAndRenewalCount: number;
}

/**
 * Menghitung metrik agregat Jaminan Reklamasi & Pascatambang secara konsisten di seluruh modul:
 * - totalActiveValue: Jumlah nilai jaminan dengan status 'Active' + 'Renewal Needed'
 * - reclamationTotal: Sub-total nilai kategori 'Jaminan Reklamasi'
 * - postMiningTotal: Sub-total nilai kategori 'Jaminan Pascatambang'
 * - activeCount: Jumlah dokumen berstatus 'Active'
 * - renewalCount: Jumlah dokumen berstatus 'Renewal Needed'
 * - expiringCount: Jumlah dokumen berstatus 'Active' dengan sisa masa berlaku 0..90 hari (WITA)
 * - overdueCount: Jumlah dokumen berstatus 'Active' yang sudah melewati tanggal jatuh tempo (< 0 hari)
 */
export function calculateGuaranteeMetrics(guarantees: ReclamationGuarantee[] = []): GuaranteeMetrics {
  let totalActiveValue = 0;
  let reclamationTotal = 0;
  let postMiningTotal = 0;
  let activeCount = 0;
  let renewalCount = 0;
  let expiringCount = 0;
  let overdueCount = 0;

  for (const g of guarantees) {
    const val = Number(g.value) || 0;
    const isUnderActive = g.status === 'Active' || g.status === 'Renewal Needed';
    if (isUnderActive) {
      totalActiveValue += val;
      if ((g.guaranteeCategory || 'Jaminan Reklamasi') === 'Jaminan Pascatambang') {
        postMiningTotal += val;
      } else {
        reclamationTotal += val;
      }
    }

    if (g.status === 'Active') {
      activeCount += 1;
      if (g.dueDate) {
        const diffDays = daysUntilLocal(g.dueDate);
        if (diffDays < 0) {
          overdueCount += 1;
        } else if (diffDays <= 90) {
          expiringCount += 1;
        }
      }
    } else if (g.status === 'Renewal Needed') {
      renewalCount += 1;
    }
  }

  return {
    totalActiveValue,
    reclamationTotal,
    postMiningTotal,
    activeCount,
    renewalCount,
    expiringCount,
    overdueCount,
    totalActiveAndRenewalCount: activeCount + renewalCount,
  };
}
