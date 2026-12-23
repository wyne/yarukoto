/** A task note contains only opaque references. No device paths or credentials. */
export const photoMarkdown = (id: string): string => `![Photo](yarukoto-photo:${id})`;
export const photoIdPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const maxPhotoBytes = 2 * 1024 * 1024;

export function photoIds(notes: string): string[] {
  const ids = new Set<string>();
  for (const match of notes.matchAll(/!\[Photo\]\(yarukoto-photo:([a-f0-9-]{36})\)/g)) {
    if (photoIdPattern.test(match[1])) ids.add(match[1]);
  }
  return [...ids];
}
