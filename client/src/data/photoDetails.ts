export interface PhotoDetails {
  bytes: number;
  width: number;
  height: number;
}

/** What a saved photo's own JPEG says about it, so it works offline. */
export function photoDetails(jpeg: string): PhotoDetails | null {
  const data = atob(jpeg);
  const at = (pos: number) => data.charCodeAt(pos);
  const word = (pos: number) => at(pos) * 256 + at(pos + 1);
  // Each segment gives its length. The one that starts a frame has the size.
  for (let pos = 2; pos + 8 < data.length && at(pos) === 0xff; pos += 2 + word(pos + 2)) {
    const marker = at(pos + 1);
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) return { bytes: data.length, width: word(pos + 7), height: word(pos + 5) };
    if (marker === 0xda) break;
  }
  return null;
}

export function describePhoto({ bytes, width, height }: PhotoDetails): string {
  const size = bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `JPEG · ${width} × ${height} · ${size}`;
}
