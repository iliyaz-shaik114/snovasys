import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import argon2 from 'argon2';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') });

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes('sslmode=require')
    ? { rejectUnauthorized: false }
    : undefined,
});

async function seedUser(name, email, password, role) {
  const existing = await pool.query(
    'SELECT id, email, role FROM users WHERE email = $1',
    [email]
  );
  if (existing.rowCount && existing.rowCount > 0) {
    return existing.rows[0];
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  const inserted = await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4::user_role)
     RETURNING id, email, role`,
    [name, email, passwordHash, role]
  );
  return inserted.rows[0];
}

async function main() {
  console.log('Seeding TrustVault development accounts...');
  const admin = await seedUser(
    'TrustVault Security Admin',
    'admin@trustvault.local',
    'AdminVault#2026!',
    'ADMIN'
  );
  const alice = await seedUser(
    'Alice Mercer',
    'alice@trustvault.local',
    'AliceVault#2026!',
    'USER'
  );
  const bob = await seedUser(
    'Bob Vance',
    'bob@trustvault.local',
    'BobVault#2026!',
    'USER'
  );

  console.log('Seeded users:', {
    admin: admin.email,
    alice: alice.email,
    bob: bob.email,
  });
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
