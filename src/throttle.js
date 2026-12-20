export class TokenBucket {
  constructor(opts = {}) {
    this.capacity = Math.max(1, Number(opts.capacity || 100));
    this.refillPerSec = Math.max(0.1, Number(opts.refillPerSec || 50));
    this.tokens = this.capacity;
    this.lastRefill = opts.nowMs || Date.now();
    this.throttledCount = 0;
    this.totalConsumed = 0;
  }


  _refill(nowMs) {
    const dt = Math.max(0, (nowMs - this.lastRefill) / 1000);
    if (dt > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + dt * this.refillPerSec);
      this.lastRefill = nowMs;
    }
  }

  tryConsume(cost = 1, nowMs = Date.now()) {
    this._refill(nowMs);
    if (this.tokens >= cost) {
      this.tokens -= cost;
      this.totalConsumed += cost;
      return true;
    }
    this.throttledCount += 1;
    return false;
  }

  reset() {
    this.tokens = this.capacity;
    this.throttledCount = 0;
  }

  stats() {
    return {
      capacity: this.capacity,
      tokens: Math.round(this.tokens * 100) / 100,
      refillPerSec: this.refillPerSec,
      throttledCount: this.throttledCount
    };
  }
}
