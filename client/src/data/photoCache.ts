// Keep photo bytes out of the task snapshot and Android's small cursor window.
// Lazy loading also lets sync run in headless contexts without a file system.
function directory() {
  const { Directory, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  return new Directory(Paths.document, 'note-photos');
}

function file(key: string) {
  const { File } = require('expo-file-system') as typeof import('expo-file-system');
  if (!/^[a-zA-Z0-9_-]+$/.test(key)) throw new Error('Invalid photo key');
  return new File(directory(), key);
}

export async function getPhoto(key: string): Promise<string | undefined> {
  const source = file(key);
  return source.exists ? source.text() : undefined;
}

export async function putPhoto(key: string, jpeg: string) {
  directory().create({ idempotent: true, intermediates: true });
  const target = file(key);
  if (target.exists) return;
  const temp = file(key + '-tmp');
  temp.write(jpeg);
  temp.move(target);
}

export async function photoKeys(prefix: string) {
  const dir = directory();
  return dir.exists ? dir.list().map(item => item.name).filter(name => name.startsWith(prefix)) : [];
}

export async function removePhotos(prefix: string) {
  const dir = directory();
  if (!dir.exists) return;
  for (const item of dir.list()) if (item.name.startsWith(prefix)) item.delete();
}
