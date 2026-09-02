export class LatestRequestGuard {
  private latestRequestId = 0;

  begin() {
    this.latestRequestId += 1;
    return this.latestRequestId;
  }

  isLatest(requestId: number) {
    return requestId === this.latestRequestId;
  }

  invalidate() {
    this.latestRequestId += 1;
  }
}
