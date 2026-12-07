import { FailedAttemptsLimiter } from "./failed-attempts-limiter";

describe("límite de intentos fallidos", () => {
  it("bloquea al llegar al máximo y se libera al pasar la ventana", () => {
    const limiter = new FailedAttemptsLimiter(3, 1000);
    for (let i = 0; i < 3; i++) {
      expect(limiter.isBlocked("g", 0)).toBe(false);
      limiter.recordFailure("g", 0);
    }
    expect(limiter.isBlocked("g", 500)).toBe(true);
    expect(limiter.isBlocked("otro", 500)).toBe(false);
    expect(limiter.isBlocked("g", 1000)).toBe(false);
  });
});
