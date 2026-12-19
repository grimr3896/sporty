import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateShotConversion, formatKES } from '../shared/constants/index.ts';
import { createSaleSchema, productSchema, waiterSettlementSchema, loginSchema } from '../shared/schemas/index.ts';
import { hashPassword, verifyPassword, generateSessionToken, hashToken } from '../server/utils/crypto.ts';

test('calculateShotConversion handles 750ml bottle with 30ml shots and zero wastage', () => {
  const result = calculateShotConversion(750, 30, 0, 1500);
  assert.equal(result.theoreticalShots, 25);
  assert.equal(result.saleableShots, 25);
  assert.equal(result.bottlesPerShot, 0.04);
  assert.equal(result.costPerShot, 60);
});

test('calculateShotConversion accounts for wastage percentage accurately', () => {
  const result = calculateShotConversion(750, 30, 8, 1380);
  assert.equal(result.theoreticalShots, 25);
  assert.equal(result.saleableShots, 23);
  assert.ok(Math.abs(result.bottlesPerShot * 23 - 1) < 0.0001);
  assert.equal(result.costPerShot, 60);
});

test('calculateShotConversion rejects invalid volumes and extreme wastage', () => {
  assert.throws(() => calculateShotConversion(0, 30, 0, 1000));
  assert.throws(() => calculateShotConversion(750, 0, 0, 1000));
  assert.throws(() => calculateShotConversion(750, 30, 60, 1000));
});

test('formatKES formats currency consistently', () => {
  assert.equal(formatKES(2500), 'KES 2,500.00');
  assert.equal(formatKES(0), 'KES 0.00');
});

test('scrypt password hashing verifies matching password and rejects wrong password', async () => {
  const hash = await hashPassword('StrongPass!2026');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(await verifyPassword('StrongPass!2026', hash), true);
  assert.equal(await verifyPassword('WrongPass!2026', hash), false);
});

test('session token hashing is deterministic and opaque', () => {
  const token = generateSessionToken();
  assert.ok(token.length >= 32);
  const h1 = hashToken(token);
  const h2 = hashToken(token);
  assert.equal(h1, h2);
  assert.notEqual(h1, token);
});

test('productSchema requires shot config when allowShotSales is true', () => {
  const invalid = productSchema.safeParse({
    name: 'Test Gin',
    purchasePrice: 1200,
    sellingPrice: 2200,
    allowShotSales: true,
  });
  assert.equal(invalid.success, false);

  const valid = productSchema.safeParse({
    name: 'Test Gin',
    purchasePrice: 1200,
    sellingPrice: 2200,
    allowShotSales: true,
    bottleVolumeMl: 750,
    shotVolumeMl: 30,
    shotSellingPrice: 150,
    wastagePercent: 5,
  });
  assert.equal(valid.success, true);
});

test('createSaleSchema validates idempotency key and non-empty items', () => {
  assert.equal(createSaleSchema.safeParse({ idempotencyKey: 'short', items: [] }).success, false);
  assert.equal(
    createSaleSchema.safeParse({
      idempotencyKey: 'sale-1234567890',
      saleType: 'direct',
      items: [{ productId: '550e8400-e29b-41d4-a716-446655440000', sellingUnit: 'shot', quantity: 2 }],
      payments: [{ paymentMethod: 'mpesa', amount: 300, referenceCode: 'QWERTY123' }],
    }).success,
    true,
  );
});

test('waiterSettlementSchema rejects zero or negative settlements', () => {
  assert.equal(
    waiterSettlementSchema.safeParse({
      tabId: '550e8400-e29b-41d4-a716-446655440000',
      amount: 0,
      paymentMethod: 'cash',
    }).success,
    false,
  );
});

test('loginSchema rejects blank credentials', () => {
  assert.equal(loginSchema.safeParse({ identifier: '', password: '123' }).success, false);
});

test('claimAdminSchema enforces password confirmation matching', async () => {
  const { claimAdminSchema } = await import('../shared/schemas/index.ts');
  assert.equal(
    claimAdminSchema.safeParse({
      fullName: 'Galaxy Inn Admin',
      email: 'admin@galaxyinn.co.ke',
      username: 'admin',
      password: 'Password123!',
      confirmPassword: 'DifferentPassword!',
    }).success,
    false,
  );
  assert.equal(
    claimAdminSchema.safeParse({
      fullName: 'Galaxy Inn Admin',
      email: 'admin@galaxyinn.co.ke',
      username: 'admin',
      password: 'Password123!',
      confirmPassword: 'Password123!',
    }).success,
    true,
  );
});
