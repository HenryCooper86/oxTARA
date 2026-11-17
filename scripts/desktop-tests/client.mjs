// Minimal W3C client for the embedded driver. No npm automation dependency.
export class DesktopClient {
  constructor(base, timeoutMs = 30_000) {
    const url = new URL(base);
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.username || url.password) {
      throw new Error("Desktop tests require a loopback HTTP driver");
    }
    this.base = url.origin;
    this.timeoutMs = timeoutMs;
    this.session = null;
  }

  async request(method, route, body) {
    const response = await fetch(`${this.base}${route}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error(`Driver returned invalid JSON (HTTP ${response.status})`); }
    if (!response.ok || payload?.value?.error) {
      throw new Error(`Driver HTTP ${response.status}: ${payload?.value?.message ?? payload?.value?.error ?? "request failed"}`);
    }
    if (!payload || !("value" in payload)) throw new Error("Driver response is missing value");
    return payload.value;
  }

  async start() {
    const value = await this.request("POST", "/session", { capabilities: {} });
    if (!value?.sessionId || !/^[\w-]+$/.test(value.sessionId)) throw new Error("Driver returned an invalid session ID");
    this.session = value.sessionId;
  }

  async execute(script, args = [], async = false) {
    if (!this.session) throw new Error("No desktop session");
    return this.request("POST", `/session/${this.session}/execute/${async ? "async" : "sync"}`, { script, args });
  }

  async close() {
    if (!this.session) return;
    const session = this.session;
    this.session = null;
    await this.request("DELETE", `/session/${session}`);
  }
}
