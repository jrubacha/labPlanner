/** A random v4 UUID (requires a secure context: https or localhost). */
export function uuid(): string {
  return crypto.randomUUID();
}
