const SAFE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return arr;
}

export function generateId(prefix: string): string {
  const bytes = randomBytes(6);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

export function generateSolicitudCode(): string {
  const bytes = randomBytes(7);
  let code = '';
  for (const b of bytes) {
    code += SAFE_CHARS.charAt(b % SAFE_CHARS.length);
  }
  return `SOL-${code}`;
}

/** Genera PIN de 4 dígitos usando CSPRNG (crypto.getRandomValues) */
export function generateSecurePin(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const num = 1000 + ((arr[0] ?? 0) % 9000);
  return String(num);
}

export function generateSecureToken(): string {
  const bytes = randomBytes(24);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
