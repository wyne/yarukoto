export async function exportPhoto(jpeg: string, name: string): Promise<void> {
  const data = Uint8Array.from(atob(jpeg), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads the address after this returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
