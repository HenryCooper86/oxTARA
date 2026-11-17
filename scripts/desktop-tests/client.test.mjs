import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { DesktopClient } from "./client.mjs";

async function serverFor(t, handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test("uses the session returned by the server and passes arguments without script interpolation", async t => {
  const received = [];
  const base = await serverFor(t, async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    received.push({ path: req.url, method: req.method, body: body ? JSON.parse(body) : null });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ value: req.url === "/session" ? { sessionId: "test-session" } : 42 }));
  });
  const client = new DesktopClient(base);
  await client.start();
  assert.equal(await client.execute("return arguments[0]", ["quote'\\\n"]), 42);
  await client.close();
  assert.equal(received[1].path, "/session/test-session/execute/sync");
  assert.deepEqual(received[1].body.args, ["quote'\\\n"]);
  assert.equal(received[2].method, "DELETE");
});

test("surfaces protocol errors even in a successful HTTP response", async t => {
  const base = await serverFor(t, (_req, res) => res.end(JSON.stringify({ value: { error: "javascript error", message: "broken assertion" } })));
  await assert.rejects(new DesktopClient(base).start(), /broken assertion/);
});

test("rejects malformed and unsuccessful responses", async t => {
  const base = await serverFor(t, (_req, res) => { res.statusCode = 500; res.end("not json"); });
  await assert.rejects(new DesktopClient(base).start(), /500/);
});

test("bounds stalled driver requests", async t => {
  const base = await serverFor(t, () => {});
  await assert.rejects(new DesktopClient(base, 40).start(), /timeout|abort/i);
});

test("refuses non-loopback drivers and execution without a session", async () => {
  assert.throws(() => new DesktopClient("https://example.com"), /loopback/);
  await assert.rejects(new DesktopClient("http://127.0.0.1:4445").execute("return 1"), /session/);
});
