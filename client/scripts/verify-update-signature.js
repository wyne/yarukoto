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

/**
 * Node's base64 decoder skips characters it doesn't recognise; Sparkle's is
 * strict. Round-tripping holds the key to Sparkle's reading, so a typo fails here
 * rather than in an app that can't start its updater.
 */
function strictBase64(value, what) {
  const text = value.trim();
  const raw = Buffer.from(text, 'base64');
  if (raw.toString('base64') !== text) throw new Error(`The ${what} is not valid base64.`);
  return raw;
}

function publicKeyFromSparkle(base64) {
  const raw = strictBase64(base64, 'public key');
  if (raw.length !== 32) throw new Error(`The public key is ${raw.length} bytes, not 32.`);
  return crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
}

/** True when `signature` is the key's signature of exactly `data`. */
function verifyUpdateSignature(publicKey, signature, data) {
  const key = publicKeyFromSparkle(publicKey);
  let sig;
  try {
    sig = strictBase64(signature, 'signature');
  } catch {
    return false;
  }
  if (sig.length !== 64) return false;
  return crypto.verify(null, data, key, sig);
}

module.exports = { verifyUpdateSignature };

if (require.main === module) {
  const [publicKey, signature, file] = process.argv.slice(2);
  if (!publicKey || !signature || !file) {
    console.error('Usage: verify-update-signature.js <public key> <signature> <file>');
    process.exit(2);
  }
  let verified;
  try {
    verified = verifyUpdateSignature(publicKey, signature, fs.readFileSync(file));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  if (!verified) {
    console.error(`${file}'s signature does not match the app's public key (SUPublicEDKey).`);
    console.error('The private key used to sign it is not the one this public key belongs to.');
    process.exit(1);
  }
}
