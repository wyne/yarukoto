import crypto from 'node:crypto';

const { verifyUpdateSignature } = require('../scripts/verify-update-signature');

/** A key pair in Sparkle's encodings: the raw public key, base64. */
function keyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string };
  return { publicKey: Buffer.from(jwk.x, 'base64url').toString('base64'), privateKey };
}

const sign = (privateKey: crypto.KeyObject, data: Buffer) => crypto.sign(null, data, privateKey).toString('base64');

describe('update signature check', () => {
  const update = Buffer.from('the bytes of a disk image');

  test('accepts an update signed by the key the app holds', () => {
    const keys = keyPair();
    expect(verifyUpdateSignature(keys.publicKey, sign(keys.privateKey, update), update)).toBe(true);
  });

  test('rejects an update signed by a different key', () => {
    const app = keyPair();
    const other = keyPair();
    expect(verifyUpdateSignature(app.publicKey, sign(other.privateKey, update), update)).toBe(false);
  });

  test('rejects a signature over different bytes', () => {
    const keys = keyPair();
    const signature = sign(keys.privateKey, update);
    expect(verifyUpdateSignature(keys.publicKey, signature, Buffer.from('a different image'))).toBe(false);
  });

  test('refuses a public key that is not 32 bytes', () => {
    const keys = keyPair();
    expect(() => verifyUpdateSignature('c2hvcnQ=', sign(keys.privateKey, update), update)).toThrow('not 32');
  });

  test('refuses a public key with a stray character, which the app could not read', () => {
    const keys = keyPair();
    const signature = sign(keys.privateKey, update);
    expect(() => verifyUpdateSignature(`${keys.publicKey}!`, signature, update)).toThrow('not valid base64');
    expect(verifyUpdateSignature(`  ${keys.publicKey}\n`, signature, update)).toBe(true);
  });
});
