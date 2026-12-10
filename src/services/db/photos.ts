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
import { stripUndefined } from './common';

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

export async function uploadSamplingPhotoToStorage(
  wastewaterId: string,
  photo: PhotoUploadInput,
  fallbackActor: string
): Promise<WastewaterPhoto> {
  const storagePath = `wastewater_photos/${wastewaterId}.jpg`;

  let blob = photo.blob;
  if (!blob && photo.dataUrl && photo.dataUrl.startsWith('data:')) {
    blob = dataUrlToBlob(photo.dataUrl);
  }

  if (blob) {
    const buffer = await blob.arrayBuffer();
    const sha256 = await computeSha256Hex(buffer);
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, blob, {
      contentType: 'image/jpeg',
      customMetadata: {
        wastewaterId,
        sha256,
        uploadedBy: auth.currentUser?.email || fallbackActor || '',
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
      createdBy: auth.currentUser?.email || photo.createdBy || fallbackActor,
      createdAt: serverTimestamp(),
    }) as WastewaterPhoto;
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
      createdBy: auth.currentUser?.email || photo.createdBy || fallbackActor,
      createdAt: serverTimestamp(),
    }) as WastewaterPhoto;
  }

  throw new Error('Berkas foto sampling tidak valid atau gagal disiapkan untuk Storage.');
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
