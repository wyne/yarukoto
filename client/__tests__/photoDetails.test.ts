import fs from 'node:fs';
import path from 'node:path';
import { describePhoto, photoDetails } from '../src/data/photoDetails';

test('reads the size of a photo from its own bytes', () => {
  const file = fs.readFileSync(path.resolve(__dirname, '../assets/washi/ink-sample.jpg'));
  const details = photoDetails(file.toString('base64'))!;
  expect(details.bytes).toBe(file.length);
  expect(details.width).toBeGreaterThan(0);
  expect(details.height).toBeGreaterThan(0);
});

test('has no details for bytes that are not a photo', () => {
  expect(photoDetails(Buffer.from('not a photo at all').toString('base64'))).toBeNull();
});

test('describes the size in the nearest unit', () => {
  expect(describePhoto({ bytes: 200, width: 60, height: 90 })).toBe('JPEG · 60 × 90 · 1 KB');
  expect(describePhoto({ bytes: 1.5 * 1024 * 1024, width: 1600, height: 1200 })).toBe('JPEG · 1600 × 1200 · 1.5 MB');
});
