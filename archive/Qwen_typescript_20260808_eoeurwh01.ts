interface ActionRecord {
  type: string;
  timestamp: number;
}

export class RateLimiter {
  private actions: ActionRecord[] = [];
  private maxPerHour: number;
  private minInterval: number;

  constructor(maxPerHour = 30, minIntervalMs = 60000) {
    this.maxPerHour = maxPerHour;
    this.minInterval = minIntervalMs;
  }

  canPerformAction(type: string): { allowed: boolean; waitMs: number; reason?: string } {
    const now = Date.now();
    const oneHourAgo = now - 3600000;

    // Clean old records
    this.actions = this.actions.filter((a) => a.timestamp > oneHourAgo);

    // Check hourly limit
    if (this.actions.length >= this.maxPerHour) {
      const oldest = this.actions[0];
      const waitMs = oldest.timestamp + 3600000 - now;
      return {
        allowed: false,
        waitMs,
        reason: `Hourly limit reached (${this.maxPerHour}). Wait ${Math.ceil(waitMs / 60000)} min.`,
      };
    }

    // Check minimum interval between actions
    const lastAction = this.actions[this.actions.length - 1];
    if (lastAction && now - lastAction.timestamp < this.minInterval) {
      const waitMs = this.minInterval - (now - lastAction.timestamp);
      return {
        allowed: false,
        waitMs,
        reason: `Too fast. Wait ${Math.ceil(waitMs / 1000)}s before next action.`,
      };
    }

    return { allowed: true, waitMs: 0 };
  }

  recordAction(type: string): void {
    this.actions.push({ type, timestamp: Date.now() });
  }

  getStats(): { total: number; remaining: number; resetIn: number } {
    const now = Date.now();
    const oneHourAgo = now - 3600000;
    this.actions = this.actions.filter((a) => a.timestamp > oneHourAgo);

    return {
      total: this.actions.length,
      remaining: Math.max(0, this.maxPerHour - this.actions.length),
      resetIn: this.actions.length > 0
        ? this.actions[0].timestamp + 3600000 - now
        : 0,
    };
  }
}