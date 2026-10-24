// The phone's side of backup and restore, for src/state/myBox.ts: the backup is written to the app's cache with expo-file-system and offered
// with the share sheet (expo-sharing: Save to Files, or another app), and a file the parent picked (expo-document-picker) is sent from where
// the picker copied it. Only the app imports this file; the tests give My box a fake.
//
// Expo's fetch sends a form part that has bytes() and a name (convertFormData), so a part is that, never React Native's { uri } (which
// Expo's fetch does not read) or a Blob made from bytes (React Native's Blob cannot be).
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { BoxFiles, PickedFile, UploadPart } from './myBox';

const ZIP = 'application/zip';

function part(name: string, bytes: () => Promise<Uint8Array>): UploadPart {
  return { name, type: ZIP, bytes };
}

/** The backups waiting in the cache for the share sheet: emptied before each new one (the file holds the password's hash). */
function backupDir(): Directory {
  const dir = new Directory(Paths.cache, 'backups');
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
  return dir;
}

export const phoneFiles: BoxFiles = {
  part: (bytes, name) => part(name, async () => bytes),
  async offer(bytes, name) {
    const file = new File(backupDir(), name);
    await file.write(bytes);
    await Sharing.shareAsync(file.uri, { mimeType: ZIP, UTI: 'public.zip-archive', dialogTitle: name });
    // iOS calls back when the sheet's choice is done with the file. Android may call back before the app it was given has read it: there
    // the file stays until the next backup.
    if (Platform.OS === 'ios') { try { file.delete(); } catch { /* already gone */ } }
  },
};

/** A file the parent picked (expo-document-picker, copied to the cache), as My box sends it. */
export function pickedFile(asset: { uri: string; name: string; size?: number }): PickedFile {
  const file = new File(asset.uri);
  const size = typeof asset.size === 'number' ? asset.size : file.size;
  return { name: asset.name, size, part: part(asset.name, () => file.bytes()) };
}
