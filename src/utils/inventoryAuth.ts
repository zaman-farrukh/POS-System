/**
 * Inventory access gate helper using salted SHA-256 hashing via Web Crypto API.
 *
 * Security note:
 * - No plaintext password is stored in source code or the production bundle.
 * - For the offline Electron app and static Netlify demo, this prevents accidental
 *   or unauthorized cashier access. For full server-grade enforcement, move auth
 *   to a backend API / database user table in Phase 3.
 */

const SALT = 'velo-pos-inv-v1:';
const HASH_STORAGE_KEY = 'velo-pos-inv-hash-v1';

// Salted SHA-256 hash of the initial default manager password
const DEFAULT_INVENTORY_HASH =
  'b25c192daea6384f2f3ef9513876d2f69ecb5e130bfc71ffb29a667909563e24';

function getStoredHash(): string {
  try {
    const custom = window.localStorage.getItem(HASH_STORAGE_KEY);
    if (custom && /^[a-f0-9]{64}$/.test(custom)) {
      return custom;
    }
  } catch {
    // Ignore storage read failures
  }
  return DEFAULT_INVENTORY_HASH;
}

export async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(`${SALT}${password}`);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyInventoryPassword(candidate: string): Promise<boolean> {
  if (!candidate) return false;
  const computed = await hashPassword(candidate);
  const expected = getStoredHash();
  // Constant-time length-safe comparison
  if (computed.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) {
    diff |= computed.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export async function updateInventoryPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const isValid = await verifyInventoryPassword(currentPassword);
  if (!isValid) {
    throw new Error('Current password is incorrect.');
  }
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  const nextHash = await hashPassword(newPassword);
  window.localStorage.setItem(HASH_STORAGE_KEY, nextHash);
}
