import type { GatewayHealth } from './GatewayRoutingProvider';

export type GatewayState = 'checking' | 'ready' | 'unavailable';

type HealthProvider = {
  health(signal?: AbortSignal): Promise<GatewayHealth>;
};

export class GatewayHealthMonitor {
  private requestId = 0;
  private controller: AbortController | null = null;

  constructor(private readonly timeoutMs = 4_000) {}

  async check(provider: HealthProvider, update: (state: GatewayState) => void) {
    this.controller?.abort();
    const requestId = ++this.requestId;
    const controller = new AbortController();
    this.controller = controller;
    update('checking');
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      await provider.health(controller.signal);
      if (this.requestId === requestId) update('ready');
    } catch {
      if (this.requestId === requestId) update('unavailable');
    } finally {
      clearTimeout(timeout);
      if (this.requestId === requestId) this.controller = null;
    }
  }

  cancel() {
    this.requestId += 1;
    this.controller?.abort();
    this.controller = null;
  }
}
