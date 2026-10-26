// In-memory data store for TimeLedger.
// Kept intentionally simple (no external DB) since the app only needs to
// survive a single server process lifetime for this exercise.

let people = [];
let sessions = [];
let adjustments = [];
let nextPersonId = 1;
let nextSessionId = 1;
let nextAdjustmentId = 1;

function reset() {
  people = [];
  sessions = [];
  adjustments = [];
  nextPersonId = 1;
  nextSessionId = 1;
  nextAdjustmentId = 1;
}

function listPeople() {
  return people.slice();
}

function findPerson(id) {
  return people.find((p) => p.id === id) || null;
}

function createPerson(name) {
  const person = { id: nextPersonId++, name };
  people.push(person);
  return person;
}

/**
 * Split `totalMinutes` equally among `creditedIds`, in whole minutes.
 */
function splitEqually(totalMinutes, creditedIds) {
  const n = creditedIds.length;
  const share = Math.floor(totalMinutes / n);
  return creditedIds.map((personId) => ({
    person_id: personId,
    share_minutes: share
  }));
}

function splitByWeights(totalMinutes, creditedIds, weights) {
  const w = creditedIds.map((id) => {
    const weight = weights ? weights[id] : undefined;
    return Number.isFinite(weight) && weight > 0 ? weight : 1;
  });
  const totalWeight = w.reduce((sum, weight) => sum + weight, 0);
  const raw = w.map((weight) => (totalMinutes * weight) / totalWeight);
  const base = raw.map((r) => Math.floor(r));
  const distributed = base.reduce((sum, b) => sum + b, 0);
  const remainder = totalMinutes - distributed;

  const shares = base.slice();
  for (let k = 0; k < remainder; k++) {
    shares[k] += 1;
  }

  return creditedIds.map((personId, index) => ({
    person_id: personId,
    share_minutes: shares[index]
  }));
}

function listSessions() {
  return sessions.slice();
}

function findSession(id) {
  return sessions.find((s) => s.id === id) || null;
}

/**
 * Remove a logged session entirely. Since computeBalances() always derives
 * balances fresh from the current session/adjustment history, removing the
 * record here is sufficient -- there is no separate "reversal" step to get
 * wrong or forget.
 *
 * Returns true if a session was found and removed, false otherwise.
 */
function deleteSession(id) {
  const index = sessions.findIndex((s) => s.id === id);
  if (index === -1) {
    return false;
  }
  sessions.splice(index, 1);
  return true;
}

function createSession({ description, minutes, loggedBy, creditedIds, weights }) {
  const shares = weights ? splitByWeights(minutes, creditedIds, weights) : splitEqually(minutes, creditedIds);
  const session = {
    id: nextSessionId++,
    description,
    minutes,
    logged_by: loggedBy,
    credited_ids: creditedIds.slice(),
    shares,
    created_at: new Date().toISOString()
  };
  sessions.push(session);
  return session;
}

function listAdjustments() {
  return adjustments.slice();
}

/**
 * Record that `personId` had `minutes` written off their credited total
 * (a client dispute, a duplicate log, etc). This should move their balance
 * down by exactly `minutes` -- a write-off only ever removes credited time,
 * it never adds any.
 */
function createAdjustment({ personId, minutes }) {
  const adjustment = {
    id: nextAdjustmentId++,
    person_id: personId,
    minutes,
    created_at: new Date().toISOString()
  };
  adjustments.push(adjustment);
  return adjustment;
}

/**
 * Compute each person's current credited-minutes balance, derived fresh
 * from the authoritative session/adjustment history every time it's
 * called (never cached), so it can never drift out of sync with the
 * underlying data.
 */
function computeBalances() {
  const balances = new Map();
  for (const person of people) {
    balances.set(person.id, 0);
  }

  for (const session of sessions) {
    for (const share of session.shares) {
      balances.set(share.person_id, (balances.get(share.person_id) || 0) + share.share_minutes);
    }
  }

  for (const adjustment of adjustments) {
    balances.set(adjustment.person_id, (balances.get(adjustment.person_id) || 0) + adjustment.minutes);
  }

  return people.map((person) => ({
    person_id: person.id,
    name: person.name,
    balance_minutes: balances.get(person.id) || 0
  }));
}

module.exports = {
  reset,
  listPeople,
  findPerson,
  createPerson,
  splitEqually,
  splitByWeights,
  listSessions,
  findSession,
  createSession,
  deleteSession,
  listAdjustments,
  createAdjustment,
  computeBalances
};
