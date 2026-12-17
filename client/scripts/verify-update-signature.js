#!/usr/bin/env node
/**
 * Checks that an update's EdDSA signature verifies against the public key the
 * app was built with, before the feed that carries it is published.
 *
 *   node scripts/verify-update-signature.js <public key> <signature> <file>
 *
 * Both keys are Sparkle's base64 encodings: the public key is the raw 32 bytes
 * `generate_keys -p` prints, and the signature is `sign_update`'s
 * `sparkle:edSignature`. sign_update only ever sees the private key, so without
 * this a release signed with a key the app doesn't hold would publish fine, and
 * every copy that installed it would reject the update after it.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');

function publicKeyFromSparkle(base64) {
  const raw = Buffer.from(base64.trim(), 'base64');
  if (raw.length !== 32) throw new Error(`The public key is ${raw.length} bytes, not 32.`);
  return crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
}

/** True when `signature` is the key's signature of exactly `data`. */
function verifyUpdateSignature(publicKey, signature, data) {
  const sig = Buffer.from(signature.trim(), 'base64');
  if (sig.length !== 64) return false;
  return crypto.verify(null, data, publicKeyFromSparkle(publicKey), sig);
}

module.exports = { verifyUpdateSignature };

if (require.main === module) {
  const [publicKey, signature, file] = process.argv.slice(2);
  if (!publicKey || !signature || !file) {
    console.error('Usage: verify-update-signature.js <public key> <signature> <file>');
    process.exit(2);
  }
  if (!verifyUpdateSignature(publicKey, signature, fs.readFileSync(file))) {
    console.error(`${file}'s signature does not match the app's public key (SUPublicEDKey).`);
    console.error('The private key used to sign it is not the one this public key belongs to.');
    process.exit(1);
  }
}
