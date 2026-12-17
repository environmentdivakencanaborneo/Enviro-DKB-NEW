/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'firebase/storage';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from '../../utils/firebaseAuth';
import { WastewaterPhoto } from '../../types';
import { logger } from '../../utils/logger';
import { triggerToast } from '../../utils/errorHandler';
import { stripUndefined } from './common';

const MAX_FIRESTORE_PHOTO_DATA_URL_LENGTH = 395000;

export interface PhotoUploadInput {
  dataUrl?: string;
  downloadUrl?: string;
  storagePath?: string;
  sha256?: string;
  blob?: Blob;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  sizeBytes: number;
  takenAt?: string;
  createdBy?: string;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header?.match(/:(.*?);/);
  const mimeType = mimeMatch?.[1] || 'image/jpeg';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Gagal membaca data URL dari berkas foto.'));
        }
      };
      reader.onerror = () => reject(reader.error || new Error('Gagal membaca berkas foto.'));
      reader.readAsDataURL(blob);
    });
  }

  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const mimeType = blob.type || 'image/jpeg';
  return `data:${mimeType};base64,${btoa(binary)}`;
}

export function buildFirestoreFallbackPhotoDoc(params: {
  wastewaterId: string;
  dataUrl: string;
  sha256: string;
  photo: Pick<PhotoUploadInput, 'width' | 'height' | 'sizeBytes' | 'takenAt' | 'createdBy'>;
  sizeBytes: number;
  actor: string;
  createdAt?: unknown;
}): WastewaterPhoto {
  return stripUndefined({
    id: params.wastewaterId,
    wastewaterId: params.wastewaterId,
    dataUrl: params.dataUrl,
    sha256: params.sha256,
    mimeType: 'image/jpeg',
    width: params.photo.width,
    height: params.photo.height,
    sizeBytes: params.sizeBytes,
    takenAt: params.photo.takenAt || new Date().toISOString().slice(0, 16).replace('T', ' '),
    createdBy: params.actor,
    createdAt: params.createdAt ?? serverTimestamp(),
  }) as WastewaterPhoto;
}

export async function uploadSamplingPhotoToStorage(
  wastewaterId: string,
  photo: PhotoUploadInput,
  fallbackActor: string
): Promise<WastewaterPhoto> {
  const storagePath = `wastewater_photos/${wastewaterId}.jpg`;
  const resolvedActor = auth.currentUser?.email || photo.createdBy || fallbackActor || 'operator';

  let blob = photo.blob;
  if (!blob && photo.dataUrl && photo.dataUrl.startsWith('data:')) {
    blob = dataUrlToBlob(photo.dataUrl);
  }

  if (blob) {
    const buffer = await blob.arrayBuffer();
    const sha256 = await computeSha256Hex(buffer);

    try {
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, blob, {
        contentType: 'image/jpeg',
        customMetadata: {
          wastewaterId,
          sha256,
          uploadedBy: resolvedActor,
        },
      });
      const downloadUrl = await getDownloadURL(storageRef);

      return stripUndefined({
        id: wastewaterId,
        wastewaterId,
        storagePath,
        downloadUrl,
        sha256,
        mimeType: 'image/jpeg',
        width: photo.width,
        height: photo.height,
        sizeBytes: blob.size || photo.sizeBytes,
        takenAt: photo.takenAt || new Date().toISOString().slice(0, 16).replace('T', ' '),
        createdBy: resolvedActor,
        createdAt: serverTimestamp(),
      }) as WastewaterPhoto;
    } catch (storageErr) {
      logger.warn(
        '[Photos] Gagal mengunggah ke Firebase Storage, beralih ke penyimpanan lampiran terkompresi di Firestore:',
        storageErr
      );

      let fallbackDataUrl =
        photo.dataUrl && photo.dataUrl.startsWith('data:') ? photo.dataUrl : '';
      if (!fallbackDataUrl) {
        try {
          fallbackDataUrl = await blobToDataUrl(blob);
        } catch {
          fallbackDataUrl = '';
        }
      }

      if (
        fallbackDataUrl &&
        fallbackDataUrl.startsWith('data:image/') &&
        fallbackDataUrl.length <= MAX_FIRESTORE_PHOTO_DATA_URL_LENGTH
      ) {
        if (typeof window !== 'undefined') {
          triggerToast(
            'Cloud Storage belum terjangkau — foto sampling disimpan langsung sebagai lampiran terkompresi.',
            'warning'
          );
        }
        return buildFirestoreFallbackPhotoDoc({
          wastewaterId,
          dataUrl: fallbackDataUrl,
          sha256,
          photo,
          sizeBytes: blob.size || photo.sizeBytes,
          actor: resolvedActor,
        });
      }

      throw new Error(
        'Gagal mengunggah foto ke Cloud Storage dan lampiran cadangan melebihi batas ukuran. Coba unggah ulang foto beresolusi lebih kecil atau simpan tanpa foto.',
        { cause: storageErr }
      );
    }
  }

  if (photo.downloadUrl) {
    return stripUndefined({
      id: wastewaterId,
      wastewaterId,
      storagePath: photo.storagePath || storagePath,
      downloadUrl: photo.downloadUrl,
      sha256: photo.sha256,
      mimeType: 'image/jpeg',
      width: photo.width,
      height: photo.height,
      sizeBytes: photo.sizeBytes,
      takenAt: photo.takenAt || new Date().toISOString().slice(0, 16).replace('T', ' '),
      createdBy: resolvedActor,
      createdAt: serverTimestamp(),
    }) as WastewaterPhoto;
  }

  throw new Error('Berkas foto sampling tidak valid atau gagal disiapkan untuk penyimpanan.');
}

export async function deleteSamplingPhotoAssets(wastewaterId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'wastewater_photos', wastewaterId));
  } catch {
    // Non-fatal if doc does not exist
  }
  try {
    await deleteObject(ref(storage, `wastewater_photos/${wastewaterId}.jpg`));
  } catch {
    // Non-fatal if storage object does not exist
  }
}

export const waterQualityPhotoService = {
  getPhoto: async (wastewaterId: string): Promise<WastewaterPhoto | null> => {
    try {
      const snap = await getDoc(doc(db, 'wastewater_photos', wastewaterId));
      if (!snap.exists()) return null;
      const raw = snap.data() as WastewaterPhoto;
      if (!raw.downloadUrl && raw.storagePath) {
        try {
          const url = await getDownloadURL(ref(storage, raw.storagePath));
          return { ...raw, id: snap.id, downloadUrl: url };
        } catch {
          return { ...raw, id: snap.id };
        }
      }
      return { ...raw, id: snap.id };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'wastewater_photos');
      return null;
    }
  },

  /**
   * Utilitas khusus Admin untuk memigrasikan dokumen lama wastewater_photos (dataUrl base64)
   * ke Firebase Storage dan menghapus field dataUrl besar dari Firestore (S-02).
   */
  migrateLegacyPhotosToStorage: async (): Promise<{
    scanned: number;
    migrated: number;
    skipped: number;
    failed: string[];
  }> => {
    const snap = await getDocs(collection(db, 'wastewater_photos'));
    let migrated = 0;
    let skipped = 0;
    const failed: string[] = [];

    for (const d of snap.docs) {
      const data = d.data() as WastewaterPhoto;
      if (data.storagePath && data.downloadUrl && !data.dataUrl) {
        skipped += 1;
        continue;
      }
      if (!data.dataUrl) {
        skipped += 1;
        continue;
      }

      try {
        const blob = dataUrlToBlob(data.dataUrl);
        const buffer = await blob.arrayBuffer();
        const sha256 = await computeSha256Hex(buffer);
        const storagePath = `wastewater_photos/${d.id}.jpg`;
        const storageRef = ref(storage, storagePath);
        await uploadBytes(storageRef, blob, {
          contentType: 'image/jpeg',
          customMetadata: {
            wastewaterId: data.wastewaterId || d.id,
            sha256,
            migratedBy: auth.currentUser?.email || '',
          },
        });
        const downloadUrl = await getDownloadURL(storageRef);
        await updateDoc(doc(db, 'wastewater_photos', d.id), {
          storagePath,
          downloadUrl,
          sha256,
          sizeBytes: blob.size || data.sizeBytes,
          dataUrl: deleteField(),
        });
        migrated += 1;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'gagal migrasi';
        failed.push(`${d.id}: ${msg}`);
      }
    }

    return {
      scanned: snap.docs.length,
      migrated,
      skipped,
      failed,
    };
  },
};
