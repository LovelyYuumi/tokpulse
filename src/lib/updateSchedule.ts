const STARTUP_DELAY = 3_000;
const CHECK_INTERVAL = 60 * 60 * 1000;
const RETRY_DELAY = 15 * 60 * 1000;

// All triggers share one wall-clock deadline. Native wake events can arrive before
// a suspended WebView resumes its timers, or after the timer has already fired.
export class UpdateSchedule {
  private timer?: ReturnType<typeof setTimeout>;
  private check?: () => void;
  private dueAt: number | null = null;
  private running = false;
  private delay = STARTUP_DELAY;

  enable(check: () => void) {
    this.check = check;
    if (!this.running && this.dueAt === null) this.dueAt = Date.now() + STARTUP_DELAY;
    this.arm();
  }

  disable() {
    this.check = undefined;
    clearTimeout(this.timer);
  }

  get checking() {
    return this.running;
  }

  // A manual check replaces the current timer, even during the startup delay.
  begin() {
    if (this.running) return false;
    clearTimeout(this.timer);
    this.running = true;
    return true;
  }

  finish(success: boolean) {
    this.running = false;
    this.delay = success ? CHECK_INTERVAL : RETRY_DELAY;
    this.dueAt = Date.now() + this.delay;
    this.arm();
  }

  wake() {
    if (!this.check || this.running || this.dueAt === null) return;
    if (Date.now() < this.dueAt) this.arm();
    else this.check();
  }

  private arm() {
    clearTimeout(this.timer);
    if (!this.check || this.running || this.dueAt === null) return;
    // If the system clock moved backwards, never defer longer than one interval.
    const now = Date.now();
    this.dueAt = Math.min(now + this.delay, this.dueAt);
    this.timer = setTimeout(() => this.wake(), Math.max(0, this.dueAt - now));
  }
}
