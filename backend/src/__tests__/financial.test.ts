/**
 * Financial Correctness Tests
 *
 * Covers:
 *  0. Duplicate name (case-insensitive) is rejected
 *  1. Deposit increases balance accurately
 *  2. Transfer conserves total funds (sender - amount = receiver + amount)
 *  3. Insufficient balance is rejected; balances unchanged
 *  4. Self-transfer is rejected
 *  5. Idempotency — duplicate deposit is a no-op
 *  6. Idempotency — duplicate transfer is a no-op
 *  7. Failed transfer leaves zero ledger entries (atomic rollback)
 *  8. Concurrent transfers from the same wallet never overdraft (race condition / double-spend)
 *  9. Concurrent transfers between two wallets in opposite directions (deadlock safety)
 * 10. Sequential transfers drain balance to exactly zero
 */

import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../app';
import { pool } from '../db/client';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function createUser(name: string): Promise<{ userId: string; apiKey: string }> {
  const res = await request(app)
    .post('/users')
    .send({ name });
  expect(res.status).toBe(201);
  return { userId: res.body.data.user.id, apiKey: res.body.data.user.api_key };
}

async function deposit(
  apiKey: string,
  userId: string,
  amount: number,
  idempotencyKey?: string
): Promise<request.Response> {
  const req = request(app)
    .post('/wallet/deposit')
    .set('Authorization', `Bearer ${apiKey}`)
    .send({ user_id: userId, amount });
  if (idempotencyKey) req.set('Idempotency-Key', idempotencyKey);
  return req;
}

async function transfer(
  apiKey: string,
  fromUserId: string,
  toUserId: string,
  amount: number,
  idempotencyKey?: string
): Promise<request.Response> {
  const req = request(app)
    .post('/wallet/transfer')
    .set('Authorization', `Bearer ${apiKey}`)
    .send({ from_user_id: fromUserId, to_user_id: toUserId, amount });
  if (idempotencyKey) req.set('Idempotency-Key', idempotencyKey);
  return req;
}

async function getBalance(apiKey: string, userId: string): Promise<number> {
  const res = await request(app)
    .get(`/wallet/${userId}/balance`)
    .set('Authorization', `Bearer ${apiKey}`);
  expect(res.status).toBe(200);
  return parseFloat(res.body.data.balance);
}

async function getLedgerCount(walletId: string): Promise<number> {
  const { rows } = await pool.query(
    'SELECT COUNT(*) FROM ledger_entries WHERE wallet_id = $1',
    [walletId]
  );
  return parseInt(rows[0].count);
}

async function getWalletId(userId: string): Promise<string> {
  const { rows } = await pool.query(
    'SELECT id FROM wallets WHERE user_id = $1',
    [userId]
  );
  return rows[0].id;
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(async () => {
  // Truncate in dependency order before each test for a clean slate
  await pool.query('DELETE FROM ledger_entries');
  await pool.query('DELETE FROM transactions');
  await pool.query('DELETE FROM wallets');
  await pool.query('DELETE FROM users');
});

afterAll(async () => {
  await pool.end();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('0. Duplicate name prevention', () => {
  it('rejects a second user with the exact same name', async () => {
    await createUser('Emeka Okafor');
    const res = await request(app).post('/users').send({ name: 'Emeka Okafor' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already exists/i);
  });

  it('rejects case-insensitive duplicates (emeka okafor vs EMEKA OKAFOR)', async () => {
    await createUser('Ngozi Adeyemi');
    const res = await request(app).post('/users').send({ name: 'NGOZI ADEYEMI' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already exists/i);
  });

  it('rejects mixed-case duplicates (Ngozi vs ngozi)', async () => {
    await createUser('Chidi Nwachukwu');
    const res = await request(app).post('/users').send({ name: 'chidi nwachukwu' });
    expect(res.status).toBe(409);
  });

  it('allows two users with different names', async () => {
    const res1 = await request(app).post('/users').send({ name: 'Amara Eze' });
    const res2 = await request(app).post('/users').send({ name: 'Tunde Bakare' });
    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);
  });
});

describe('1. Deposit increases balance accurately', () => {
  it('balance equals the deposited amount after a single deposit', async () => {
    const { userId, apiKey } = await createUser('Emeka Okafor');

    const res = await deposit(apiKey, userId, 5000);
    expect(res.status).toBe(201);

    const balance = await getBalance(apiKey, userId);
    expect(balance).toBe(5000);
  });

  it('multiple deposits accumulate correctly', async () => {
    const { userId, apiKey } = await createUser('Ngozi Adeyemi');

    await deposit(apiKey, userId, 2000);
    await deposit(apiKey, userId, 3000);
    await deposit(apiKey, userId, 500);

    const balance = await getBalance(apiKey, userId);
    expect(balance).toBe(5500);
  });
});

describe('2. Transfer conserves total funds', () => {
  it('sender balance decreases and receiver balance increases by the exact amount', async () => {
    const sender = await createUser('Chidi Nwachukwu');
    const receiver = await createUser('Amara Eze');

    await deposit(sender.apiKey, sender.userId, 10000);

    const res = await transfer(sender.apiKey, sender.userId, receiver.userId, 3000);
    expect(res.status).toBe(201);

    const senderBalance = await getBalance(sender.apiKey, sender.userId);
    const receiverBalance = await getBalance(receiver.apiKey, receiver.userId);

    expect(senderBalance).toBe(7000);
    expect(receiverBalance).toBe(3000);
    // Conservation: total money in system is unchanged
    expect(senderBalance + receiverBalance).toBe(10000);
  });
});

describe('3. Insufficient balance is rejected', () => {
  it('returns 422 and leaves both balances unchanged', async () => {
    const sender = await createUser('Tunde Bakare');
    const receiver = await createUser('Kemi Adeleke');

    await deposit(sender.apiKey, sender.userId, 1000);

    const res = await transfer(sender.apiKey, sender.userId, receiver.userId, 5000);
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/insufficient/i);

    const senderBalance = await getBalance(sender.apiKey, sender.userId);
    const receiverBalance = await getBalance(receiver.apiKey, receiver.userId);

    expect(senderBalance).toBe(1000);  // unchanged
    expect(receiverBalance).toBe(0);   // never received anything
  });

  it('transfer of exactly zero is rejected by validation', async () => {
    const sender = await createUser('Femi Okonkwo');
    const receiver = await createUser('Yetunde Adegoke');

    await deposit(sender.apiKey, sender.userId, 1000);

    const res = await transfer(sender.apiKey, sender.userId, receiver.userId, 0);
    expect(res.status).toBe(400);
  });
});

describe('4. Self-transfer is rejected', () => {
  it('returns 400 when from_user_id equals to_user_id', async () => {
    const { userId, apiKey } = await createUser('Obinna Obi');
    await deposit(apiKey, userId, 5000);

    const res = await transfer(apiKey, userId, userId, 1000);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/yourself/i);

    // Balance must be unchanged
    const balance = await getBalance(apiKey, userId);
    expect(balance).toBe(5000);
  });
});

describe('5. Idempotency — duplicate deposit is a no-op', () => {
  it('replaying the same deposit idempotency key does not credit the wallet twice', async () => {
    const { userId, apiKey } = await createUser('Bisi Awosanya');

    const key = 'dep-unique-key-001';
    const first = await deposit(apiKey, userId, 2000, key);
    const second = await deposit(apiKey, userId, 2000, key); // replay

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    // Both responses refer to the same transaction id
    expect(first.body.data.id).toBe(second.body.data.id);

    // Balance must reflect only one deposit
    const balance = await getBalance(apiKey, userId);
    expect(balance).toBe(2000);
  });
});

describe('6. Idempotency — duplicate transfer is a no-op', () => {
  it('replaying the same transfer idempotency key does not debit/credit twice', async () => {
    const sender = await createUser('Dayo Adeyinka');
    const receiver = await createUser('Sola Olawale');

    await deposit(sender.apiKey, sender.userId, 5000);

    const key = 'txfr-unique-key-001';
    const first = await transfer(sender.apiKey, sender.userId, receiver.userId, 1000, key);
    const second = await transfer(sender.apiKey, sender.userId, receiver.userId, 1000, key); // replay

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.data.id).toBe(second.body.data.id);

    const senderBalance = await getBalance(sender.apiKey, sender.userId);
    const receiverBalance = await getBalance(receiver.apiKey, receiver.userId);

    // Only one transfer happened
    expect(senderBalance).toBe(4000);
    expect(receiverBalance).toBe(1000);
    expect(senderBalance + receiverBalance).toBe(5000);
  });
});

describe('7. Atomic rollback — failed transfer creates no ledger entries', () => {
  it('an insufficient-balance rejection leaves no partial ledger state', async () => {
    const sender = await createUser('Uche Nwosu');
    const receiver = await createUser('Ify Onwudiwe');

    await deposit(sender.apiKey, sender.userId, 500);

    const senderWalletId = await getWalletId(sender.userId);
    const receiverWalletId = await getWalletId(receiver.userId);

    const before = await getLedgerCount(senderWalletId);
    expect(before).toBe(1); // only the deposit entry

    await transfer(sender.apiKey, sender.userId, receiver.userId, 9999);

    // No new ledger entries must exist on either side
    expect(await getLedgerCount(senderWalletId)).toBe(1);
    expect(await getLedgerCount(receiverWalletId)).toBe(0);
  });
});

describe('8. Concurrent transfers — no overdraft, no double-spend', () => {
  it('firing 10 simultaneous ₦2000 transfers from a ₦10000 wallet results in exactly ₦10000 transferred total', async () => {
    const sender = await createUser('Adaeze Obi');
    const receiver = await createUser('Ikechukwu Eze');

    await deposit(sender.apiKey, sender.userId, 10000);

    // Fire 10 concurrent transfer requests, each for ₦2000
    // Total demand (₦20000) exceeds balance (₦10000), so only 5 can succeed.
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        transfer(sender.apiKey, sender.userId, receiver.userId, 2000)
      )
    );

    const successes = results.filter((r) => r.status === 201);
    const failures = results.filter((r) => r.status === 422);

    // Exactly 5 should succeed (5 × ₦2000 = ₦10000)
    expect(successes.length).toBe(5);
    expect(failures.length).toBe(5);

    const senderBalance = await getBalance(sender.apiKey, sender.userId);
    const receiverBalance = await getBalance(receiver.apiKey, receiver.userId);

    // Sender must not be negative
    expect(senderBalance).toBeGreaterThanOrEqual(0);

    // Conservation: all money is accounted for
    expect(senderBalance + receiverBalance).toBe(10000);
  });

  it('100 concurrent ₦100 deposits all land correctly', async () => {
    const { userId, apiKey } = await createUser('Chiamaka Okonkwo');

    await Promise.all(
      Array.from({ length: 100 }, () => deposit(apiKey, userId, 100))
    );

    const balance = await getBalance(apiKey, userId);
    expect(balance).toBe(10000); // 100 × ₦100
  });
});

describe('9. Deadlock safety — opposite-direction concurrent transfers', () => {
  it('A→B and B→A firing simultaneously both complete without deadlock', async () => {
    const userA = await createUser('Rotimi Adesanya');
    const userB = await createUser('Toyin Fasanya');

    await deposit(userA.apiKey, userA.userId, 5000);
    await deposit(userB.apiKey, userB.userId, 5000);

    // Fire both directions simultaneously
    const [resAB, resBA] = await Promise.all([
      transfer(userA.apiKey, userA.userId, userB.userId, 1000),
      transfer(userB.apiKey, userB.userId, userA.userId, 1000),
    ]);

    // Both must complete (no timeout / deadlock)
    expect([201, 422]).toContain(resAB.status);
    expect([201, 422]).toContain(resBA.status);

    const balanceA = await getBalance(userA.apiKey, userA.userId);
    const balanceB = await getBalance(userB.apiKey, userB.userId);

    // Total is always conserved
    expect(balanceA + balanceB).toBe(10000);
    expect(balanceA).toBeGreaterThanOrEqual(0);
    expect(balanceB).toBeGreaterThanOrEqual(0);
  });
});

describe('10. Sequential transfers drain balance to exactly zero', () => {
  it('balance reaches exactly zero after exhausting all funds across multiple transfers', async () => {
    const sender = await createUser('Musa Aliyu');
    const receiver = await createUser('Fatima Sule');

    await deposit(sender.apiKey, sender.userId, 9000);

    // Three transfers that sum to exactly ₦9000
    await transfer(sender.apiKey, sender.userId, receiver.userId, 4000);
    await transfer(sender.apiKey, sender.userId, receiver.userId, 3000);
    await transfer(sender.apiKey, sender.userId, receiver.userId, 2000);

    const senderBalance = await getBalance(sender.apiKey, sender.userId);
    const receiverBalance = await getBalance(receiver.apiKey, receiver.userId);

    expect(senderBalance).toBe(0);
    expect(receiverBalance).toBe(9000);

    // One more transfer must be rejected
    const res = await transfer(sender.apiKey, sender.userId, receiver.userId, 1);
    expect(res.status).toBe(422);

    // Still zero — not negative
    expect(await getBalance(sender.apiKey, sender.userId)).toBe(0);
  });
});
