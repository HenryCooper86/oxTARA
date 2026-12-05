import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SessionStore } from "./session-store.mjs";
import { ReviewStore, parsePublicKeyBundle } from "./reviews.mjs";

const project = { id: "project-1", name: "Gateway", description: "Review fixture", vehicleType: "Car", version: "1", standard: "ISO/SAE 21434", feasibilityMethod: "max", items: [], controls: [] };
const snapshot = JSON.stringify({ kind: "oxtara-team-review", version: 1, project });
const actor = id => ({ id, login: `user-${id}` });
function fixture(t) {
  const sessions = new SessionStore(":memory:"), keys = generateKeyPairSync("ed25519");
  const members = new Map([["101", ["submitter"]], ["202", ["reviewer"]], ["303", ["approver"]], ["404", ["approver"]]]);
  const store = new ReviewStore({ db: sessions.db, members, privateKey: keys.privateKey, origin: "https://reviews.example.com" });
  t.after(() => sessions.close());
  const create = () => store.create(actor("101"), { title: "Gateway release", snapshot, reviewerId: "202", approverId: "303" });
  const decide = (who, record, action, extra = {}) => store.decide(actor(who), record.id, { revision: record.revision, digest: record.digest, action, note: "Independent evidence checked", ...extra });
  return { store, members, keys, db: sessions.db, create, decide };
}

test("distinct assigned actors review and approve an exact signed snapshot", t => {
  const f = fixture(t), created = f.create();
  assert.equal(created.status, "submitted");
  assert.equal(f.store.snapshot(actor("202"), created.id).text, f.store.snapshot(actor("303"), created.id).text);
  const reviewed = f.decide("202", created, "recommend");
  const approved = f.decide("303", reviewed, "approve");
  assert.equal(approved.status, "approved");
  const receipt = f.store.receipt(actor("101"), created.id);
  assert.equal(verify(null, Buffer.from(receipt.payload), f.keys.publicKey, Buffer.from(receipt.signature, "base64url")), true);
  const payload = JSON.parse(receipt.payload);
  assert.equal(payload.digest, created.digest);
  assert.equal(payload.decisions[0].actor.id, "202");
  assert.equal(payload.decisions[1].actor.id, "303");
  assert.throws(() => f.decide("303", approved, "approve"), /closed/);
});

test("client-selected identities, unrelated participants and missing roles cannot grant approval", t => {
  const f = fixture(t), created = f.create();
  assert.throws(() => f.store.create(actor("202"), { title: "Fake", snapshot, reviewerId: "202", approverId: "303" }), /permission/);
  assert.throws(() => f.store.create(actor("101"), { title: "Fake", snapshot, reviewerId: "101", approverId: "303" }), /distinct/);
  assert.throws(() => f.decide("303", created, "approve"), /review/);
  assert.throws(() => f.decide("101", created, "recommend"), /assigned/);
  assert.throws(() => f.store.get(actor("404"), created.id), /not found/i);
  assert.deepEqual(f.store.list(actor("404")), []);
  f.members.delete("202");
  assert.throws(() => f.decide("202", created, "recommend"), /permission/);
});

test("digest mismatch, stale revision and missing decision note leave state unchanged", t => {
  const f = fixture(t), created = f.create();
  for (const change of [{ digest: "0".repeat(64) }, { revision: -1 }, { note: " " }, { actor: actor("303") }]) {
    assert.throws(() => f.decide("202", created, "recommend", change));
  }
  assert.equal(f.store.get(actor("101"), created.id).revision, 0);
  f.decide("202", created, "recommend");
  assert.throws(() => f.decide("202", created, "recommend"), /changed/);
});

test("requested changes close the snapshot; approval receipt is unavailable", t => {
  const f = fixture(t), created = f.create();
  const rejected = f.decide("202", created, "requestChanges");
  assert.equal(rejected.status, "changesRequested");
  assert.throws(() => f.store.receipt(actor("101"), created.id), /approved/);
  assert.throws(() => f.decide("303", rejected, "approve"), /closed/);
});

test("tampered signed records, snapshot contents, missing history and wrong keys fail verification", t => {
  const f = fixture(t), created = f.create();
  f.db.prepare("UPDATE team_reviews SET snapshot = ? WHERE id = ?").run(snapshot + " ", created.id);
  assert.throws(() => f.store.snapshot(actor("202"), created.id), /integrity/);
  const other = f.create();
  f.db.prepare("UPDATE team_review_events SET envelope = ? WHERE review_id = ?").run('{"payload":"{}","signature":"fake"}', other.id);
  assert.throws(() => f.store.get(actor("101"), other.id), /integrity/);
  const third = f.create(); f.decide("202", third, "recommend");
  f.db.prepare("DELETE FROM team_review_events WHERE review_id = ? AND revision = 0").run(third.id);
  assert.throws(() => f.store.get(actor("101"), third.id), /integrity/);
  const wrongKey = new ReviewStore({ db: f.db, members: f.members, privateKey: generateKeyPairSync("ed25519").privateKey, origin: "https://reviews.example.com" });
  const fourth = f.create();
  assert.throws(() => wrongKey.get(actor("101"), fourth.id), /integrity/);
});

test("failed event write rolls back the decision and can be safely retried", t => {
  const f = fixture(t), created = f.create();
  f.db.exec("CREATE TRIGGER deny_decision BEFORE INSERT ON team_review_events WHEN NEW.revision > 0 BEGIN SELECT RAISE(ABORT, 'injected write failure'); END");
  assert.throws(() => f.decide("202", created, "recommend"), /injected/);
  assert.equal(f.store.get(actor("101"), created.id).revision, 0);
  f.db.exec("DROP TRIGGER deny_decision");
  assert.equal(f.decide("202", created, "recommend").status, "reviewed");
});

test("retrying one submission key returns the same review and rejects changed content", t => {
  const f = fixture(t), input = { title: "Network retry", snapshot, reviewerId: "202", approverId: "303" };
  const key = "12345678-1234-1234-1234-123456789abc";
  const first = f.store.create(actor("101"), input, key);
  assert.equal(f.store.create(actor("101"), input, key).id, first.id);
  assert.equal(f.store.list(actor("101")).length, 1);
  assert.throws(() => f.store.create(actor("101"), { ...input, title: "Different intent" }, key), /key/);
});

test("approved records and signatures survive reopening the database with the same key", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oxtara-review-test-"));
  const file = path.join(root, "reviews.sqlite"), keys = generateKeyPairSync("ed25519");
  const members = new Map([["101", ["submitter"]], ["202", ["reviewer"]], ["303", ["approver"]]]);
  let sessions;
  try {
    sessions = new SessionStore(file);
    const options = { members, privateKey: keys.privateKey, origin: "https://reviews.example.com" };
    let store = new ReviewStore({ ...options, db: sessions.db });
    const created = store.create(actor("101"), { title: "Restart test", snapshot, reviewerId: "202", approverId: "303" });
    store.decide(actor("202"), created.id, { revision: 0, digest: created.digest, action: "recommend", note: "Reviewed" });
    store.decide(actor("303"), created.id, { revision: 1, digest: created.digest, action: "approve", note: "Approved" });
    const before = store.receipt(actor("101"), created.id);
    sessions.close(); sessions = new SessionStore(file);
    store = new ReviewStore({ ...options, db: sessions.db });
    assert.deepEqual(store.receipt(actor("101"), created.id), before);
    assert.equal(store.list(actor("202"))[0].status, "approved");
  } finally { sessions?.close(); await rm(root, { recursive: true, force: true }); }
});

test("signing-key rotation verifies historical events via previousPublicKeys and signs new events with the active key", t => {
  const sessions = new SessionStore(":memory:");
  t.after(() => sessions.close());
  const oldKeys = generateKeyPairSync("ed25519");
  const newKeys = generateKeyPairSync("ed25519");
  const strangerKeys = generateKeyPairSync("ed25519");
  const members = new Map([["101", ["submitter"]], ["202", ["reviewer"]], ["303", ["approver"]]]);

  const storeV1 = new ReviewStore({ db: sessions.db, members, privateKey: oldKeys.privateKey, origin: "https://reviews.example.com" });
  const created = storeV1.create(actor("101"), { title: "Pre-rotation", snapshot, reviewerId: "202", approverId: "303" });
  const reviewed = storeV1.decide(actor("202"), created.id, { revision: 0, digest: created.digest, action: "recommend", note: "Checked under key 1" });

  // Without previousPublicKeys, the rotated store refuses to verify the old chain.
  const withoutPrev = new ReviewStore({ db: sessions.db, members, privateKey: newKeys.privateKey, origin: "https://reviews.example.com" });
  assert.throws(() => withoutPrev.get(actor("101"), created.id), /integrity/);

  // With the old public key configured, history verifies and new decisions chain with the new active key.
  const oldPem = oldKeys.publicKey.export({ type: "spki", format: "pem" });
  const parsed = parsePublicKeyBundle(oldPem);
  const storeV2 = new ReviewStore({ db: sessions.db, members, privateKey: newKeys.privateKey, previousPublicKeys: parsed, origin: "https://reviews.example.com" });
  const approved = storeV2.decide(actor("303"), created.id, { revision: reviewed.revision, digest: created.digest, action: "approve", note: "Approved under key 2" });
  assert.equal(approved.status, "approved");

  const receipt = storeV2.receipt(actor("101"), created.id);
  assert.equal(verify(null, Buffer.from(receipt.payload), newKeys.publicKey, Buffer.from(receipt.signature, "base64url")), true);
  assert.equal(verify(null, Buffer.from(receipt.payload), strangerKeys.publicKey, Buffer.from(receipt.signature, "base64url")), false);
  const descriptor = storeV2.signingKeysDescriptor();
  assert.equal(descriptor.previousPublicKeys.length, 1);
  assert.equal(descriptor.previousPublicKeys[0].publicKey, oldPem);
});

test("retention archival and pruning remove only verified terminal reviews older than the cutoff", t => {
  const sessions = new SessionStore(":memory:");
  t.after(() => sessions.close());
  const keys = generateKeyPairSync("ed25519");
  const members = new Map([["101", ["submitter"]], ["202", ["reviewer"]], ["303", ["approver"]]]);
  let currentTime = "2026-01-01T00:00:00.000Z";
  const store = new ReviewStore({ db: sessions.db, members, privateKey: keys.privateKey, origin: "https://reviews.example.com", now: () => currentTime });

  // Old approved review (should be archived & pruned)
  const oldClosed = store.create(actor("101"), { title: "Old approved", snapshot, reviewerId: "202", approverId: "303" });
  store.decide(actor("202"), oldClosed.id, { revision: 0, digest: oldClosed.digest, action: "recommend", note: "OK" });
  store.decide(actor("303"), oldClosed.id, { revision: 1, digest: oldClosed.digest, action: "approve", note: "OK" });

  // Old but still active review (must NEVER be pruned)
  const oldActive = store.create(actor("101"), { title: "Old active", snapshot, reviewerId: "202", approverId: "303" });

  // Recent closed review (must NOT be pruned)
  currentTime = "2026-11-20T00:00:00.000Z";
  const recentClosed = store.create(actor("101"), { title: "Recent closed", snapshot, reviewerId: "202", approverId: "303" });
  store.decide(actor("202"), recentClosed.id, { revision: 0, digest: recentClosed.digest, action: "requestChanges", note: "Fix rationale" });

  const dry = store.pruneClosedReviews({ olderThanIso: "2026-06-01T00:00:00.000Z", dryRun: true });
  assert.deepEqual(dry.prunedIds, [oldClosed.id]);
  assert.equal(dry.skippedActive, 1);
  assert.equal(dry.skippedRecent, 1);
  assert.equal(store.get(actor("101"), oldClosed.id).status, "approved");

  const executed = store.pruneClosedReviews({ olderThanIso: "2026-06-01T00:00:00.000Z" });
  assert.deepEqual(executed.prunedIds, [oldClosed.id]);
  assert.equal(executed.archive.reviews.length, 1);
  assert.equal(executed.archive.reviews[0].envelopes.length, 3);
  assert.throws(() => store.get(actor("101"), oldClosed.id), /not found/i);
  assert.equal(store.get(actor("101"), oldActive.id).status, "submitted");
  assert.equal(store.get(actor("101"), recentClosed.id).status, "changesRequested");

  // Tampered snapshot causes pruning to fail closed rather than silently erasing evidence.
  sessions.db.prepare("UPDATE team_reviews SET snapshot = ? WHERE id = ?").run(snapshot + " ", recentClosed.id);
  assert.throws(() => store.pruneClosedReviews({ olderThanIso: "2027-01-01T00:00:00.000Z" }), /integrity/);
});
