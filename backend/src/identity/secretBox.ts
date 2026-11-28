import * as crypto from 'crypto';
import * as os from 'os';

/**
 * AES-256-GCM encryption for secrets stored at rest (broker API keys).
 *
 * The key comes from CREDENTIALS_KEY — a long random string kept outside the
 * database (env / secret manager), so a copied database file alone reveals nothing.
 * Required in production. In development it falls back to a key derived from this
 * machine, which is what older versions used for the local credentials file.
 */
function machineKey(): Buffer {
  const machineId = `${os.hostname()}:${os.homedir()}:trading-terminal`;
  return crypto.scryptSync(machineId, 'trading-terminal-salt', 32);
}

let cachedKey: Buffer | null = null;

function key(): Buffer {
  if (cachedKey) return cachedKey;
  const secret = process.env.CREDENTIALS_KEY;
  if (secret) {
    if (secret.length < 32) throw new Error('CREDENTIALS_KEY must be at least 32 characters');
    cachedKey = crypto.scryptSync(secret, 'trading-terminal-credentials', 32);
  } else if (process.env.NODE_ENV === 'production') {
    throw new Error('CREDENTIALS_KEY is not set — refusing to store broker keys without it');
  } else {
    cachedKey = machineKey();
  }
  return cachedKey;
}

function encryptWith(k: Buffer, plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', k, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptWith(k: Buffer, packed: string): string {
  const [ivHex, tagHex, dataHex] = packed.split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

export function encryptSecret(plaintext: string): string {
  return encryptWith(key(), plaintext);
}

export function decryptSecret(packed: string): string {
  return decryptWith(key(), packed);
}

/** Reads data written by older versions with the machine-derived key. */
export function decryptLegacy(packed: string): string {
  return decryptWith(machineKey(), packed);
}

/** Fails fast at startup when production is missing the key. */
export function assertSecretKeyConfigured(): void {
  key();
}
