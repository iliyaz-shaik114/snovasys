import request from 'supertest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/config/db.js';
import { generateSecureToken } from '../../src/utils/crypto.js';

export const app = createApp();

export interface TestActor {
  agent: ReturnType<typeof request.agent>;
  user: {
    id: string;
    name: string;
    email: string;
    role: 'USER' | 'ADMIN';
  };
  csrfToken: string;
  ip: string;
}

export async function registerTestActor(
  label: string,
  ip = '10.10.0.1',
  role: 'USER' | 'ADMIN' = 'USER'
): Promise<TestActor> {
  const unique = `${label}-${Date.now()}-${generateSecureToken(4)}`;
  const email = `${unique}@test.trustvault.local`;
  const password = 'VaultTest#2026!Secure';
  const agent = request.agent(app);

  const res = await agent
    .post('/api/auth/register')
    .set('X-Forwarded-For', ip)
    .send({
      name: `Test ${label}`,
      email,
      password,
    });

  if (res.status !== 201) {
    throw new Error(
      `Failed to register test actor ${label}: ${res.status} ${JSON.stringify(res.body)}`
    );
  }

  let user = res.body.user;
  if (role === 'ADMIN') {
    await pool.query("UPDATE users SET role = 'ADMIN'::user_role WHERE id = $1", [
      user.id,
    ]);
    user = { ...user, role: 'ADMIN' };
  }

  return {
    agent,
    user,
    csrfToken: res.body.csrfToken,
    ip,
  };
}

export function minimalPdfBuffer(text = 'TrustVault Confidential PDF'): Buffer {
  const safe = text.replace(/[()\\]/g, '');
  const content = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R >>
endobj
4 0 obj
<< /Length ${safe.length + 32} >>
stream
BT /F1 12 Tf 20 100 Td (${safe}) Tj ET
endstream
endobj
xref
0 5
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000199 00000 n 
trailer
<< /Size 5 /Root 1 0 R >>
startxref
290
%%EOF`;
  return Buffer.from(content, 'utf8');
}
