import { randomBytes, timingSafeEqual } from 'node:crypto';

export function createOverlayToken(): string {
  return randomBytes(16).toString('hex');
}

export function tokensEqual(candidate: string | undefined | null, expected: string): boolean {
  if (!candidate) return false;
  const left = Buffer.from(candidate, 'utf8');
  const right = Buffer.from(expected, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}
