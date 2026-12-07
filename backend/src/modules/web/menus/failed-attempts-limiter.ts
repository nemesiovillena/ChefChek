/**
 * Cuenta intentos fallidos por clave (p. ej. un grupo de menús) en una
 * ventana de tiempo. En memoria: el backend corre en una sola instancia y un
 * reinicio solo devuelve unos intentos a quien esté probando contraseñas.
 */
export class FailedAttemptsLimiter {
  private readonly attempts = new Map<
    string,
    { count: number; resetAt: number }
  >();

  constructor(
    private readonly maxFailures: number,
    private readonly windowMs: number,
  ) {}

  /** true si la clave ya agotó sus intentos en la ventana actual. */
  isBlocked(key: string, now = Date.now()): boolean {
    const entry = this.attempts.get(key);
    if (!entry || entry.resetAt <= now) {
      this.attempts.delete(key);
      return false;
    }
    return entry.count >= this.maxFailures;
  }

  recordFailure(key: string, now = Date.now()): void {
    const entry = this.attempts.get(key);
    if (!entry || entry.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }
    entry.count++;
  }
}
