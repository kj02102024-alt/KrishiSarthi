import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createTestContext, resetCollections } from './helpers/setup.js';
import { OtpRecord, generateOtp, hashOtp, verifyOtp } from '../services/otpService.js';
import User from '../models/User.js';

let context;
let app;

before(async () => {
  context = await createTestContext();
  app = context.app;
});

after(async () => {
  if (context) await context.cleanup();
});
beforeEach(async () => resetCollections());

test('demo auth issues a signed HTTP-only session, restores it, and logs out', async () => {
  const agent = request.agent(app);
  const login = await agent.post('/api/auth/demo').send({
    name: 'Asha Farmer',
    phone: '9876543210',
    role: 'Farmer',
  });

  assert.equal(login.status, 200);
  assert.equal(login.body.success, true);
  assert.equal(login.body.authenticated, true);
  assert.equal(login.body.mode, 'demo');
  assert.equal(login.body.user.name, 'Asha Farmer');
  assert.equal(login.body.user.role, 'Farmer');
  assert.ok(login.body.user.id);
  const cookie = login.headers['set-cookie']?.[0] || '';
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);

  const restored = await agent.get('/api/auth/session');
  assert.equal(restored.status, 200);
  assert.equal(restored.body.authenticated, true);
  assert.equal(restored.body.user.id, login.body.user.id);
  assert.equal(restored.body.user.phone, '9876543210');

  const logout = await agent.post('/api/auth/logout');
  assert.equal(logout.status, 200);
  assert.equal(logout.body.success, true);
  const signedOut = await agent.get('/api/auth/session');
  assert.equal(signedOut.body.authenticated, false);
  assert.equal(signedOut.body.user, null);
});

test('demo auth is unavailable in production and rejects invalid roles', async () => {
  const { createApp } = await import('../app.js');
  const production = request(createApp({
    env: { ...process.env, NODE_ENV: 'production', DEMO_AUTH_ENABLED: 'true' },
  }));
  const disabled = await production.post('/api/auth/demo').send({
    name: 'Production Demo', phone: '9876543210', role: 'Farmer',
  });
  assert.equal(disabled.status, 404);

  const invalid = await request(app).post('/api/auth/demo').send({
    name: 'Bad Role', phone: '9876543210', role: 'Administrator',
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.success, false);
});

test('a tampered session cookie cannot restore an identity', async () => {
  const login = await request(app).post('/api/auth/demo').send({
    name: 'Cookie User', phone: '9876543211', role: 'Consumer',
  });
  const rawCookie = login.headers['set-cookie'][0].split(';')[0];
  const response = await request(app)
    .get('/api/auth/session')
    .set('Cookie', `${rawCookie}tampered`);
  assert.equal(response.status, 200);
  assert.equal(response.body.authenticated, false);
});

test('OTP crypto helpers use constant-time compare and safely reject malformed hashes', () => {
  const otp = generateOtp(6);
  assert.match(otp, /^\d{6}$/);
  const hashed = hashOtp(otp, 'testsalt123', process.env);
  assert.equal(verifyOtp(otp, hashed, 'testsalt123', process.env), true);
  assert.equal(verifyOtp('000000' === otp ? '111111' : '000000', hashed, 'testsalt123', process.env), false);
  assert.equal(verifyOtp(otp, 'not-a-valid-hex-hash', 'testsalt123', process.env), false);
  assert.equal(verifyOtp(null, hashed, 'testsalt123', process.env), false);
  assert.equal(verifyOtp(otp, hashed, 'wrong-salt', process.env), false);
});

test('OTP send fails honestly when no external provider is configured', async () => {
  const { createApp } = await import('../app.js');
  const unconfiguredApp = createApp({
    env: {
      NODE_ENV: 'test',
      SESSION_SECRET: 'test-session-secret-that-is-at-least-32-chars',
    },
  });
  const res = await request(unconfiguredApp).post('/api/auth/otp/send').send({ phone: '9876543299' });
  assert.equal(res.status, 503);
  assert.equal(res.body.success, false);
  assert.equal(res.body.sent, false);
  assert.equal(res.body.delivered, false);
  assert.equal(res.body.code, 'OTP_PROVIDER_NOT_CONFIGURED');
  assert.equal('otp' in res.body, false);
});

test('OTP lifecycle enforces hashing, cooldown, expiry, max attempts, single-use, and role protection', async () => {
  const { createApp } = await import('../app.js');
  const sent = [];
  const otpApp = createApp({
    env: {
      ...process.env,
      OTP_EXPIRY_MINUTES: '5',
      OTP_MAX_ATTEMPTS: '3',
      OTP_RESEND_COOLDOWN_SECONDS: '30',
    },
    otpSender: async (phone, otp) => {
      sent.push({ phone, otp });
      return { provider: 'mock_test_provider', status: 'accepted', accepted: true, messageId: `msg-${sent.length}` };
    },
  });

  const agent = request.agent(otpApp);

  // 1. Send OTP
  const sendRes = await agent.post('/api/auth/otp/send').send({ phone: '+91 98765 43220' });
  assert.equal(sendRes.status, 200);
  assert.equal(sendRes.body.accepted, true);
  assert.equal(sendRes.body.delivered, false);
  assert.equal('otp' in sendRes.body, false);
  assert.equal(sent.length, 1);

  const stored = await OtpRecord.findOne({ phone: '9876543220' }).lean();
  assert.ok(stored);
  assert.notEqual(stored.otpHash, sent[0].otp);
  assert.ok(stored.salt.length >= 16);

  // 2. Resend immediately is blocked by 30s cooldown
  const cooldownRes = await agent.post('/api/auth/otp/send').send({ phone: '9876543220' });
  assert.equal(cooldownRes.status, 429);
  assert.equal(cooldownRes.body.code, 'OTP_RESEND_COOLDOWN');
  assert.ok(Number(cooldownRes.headers['retry-after']) >= 1);

  // 3. Verify succeeds once, creates verified user, issues session
  const verifyRes = await agent.post('/api/auth/otp/verify').send({
    phone: '9876543220',
    otp: sent[0].otp,
    name: 'Verified OTP Trader',
    role: 'Trader',
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.body.authenticated, true);
  assert.equal(verifyRes.body.mode, 'otp');
  assert.equal(verifyRes.body.user.role, 'Trader');
  assert.equal(verifyRes.body.user.phoneVerified, true);

  // 4. Replay of the same OTP fails (single-use)
  const replayRes = await agent.post('/api/auth/otp/verify').send({
    phone: '9876543220',
    otp: sent[0].otp,
  });
  assert.equal(replayRes.status, 400);
  assert.equal(replayRes.body.code, 'OTP_NOT_FOUND');

  // 5. Existing user cannot escalate/overwrite role via OTP verify
  await OtpRecord.deleteMany({ phone: '9876543220' });
  await agent.post('/api/auth/otp/send').send({ phone: '9876543220' });
  const roleRes = await agent.post('/api/auth/otp/verify').send({
    phone: '9876543220',
    otp: sent[1].otp,
    role: 'Farmer',
  });
  assert.equal(roleRes.status, 200);
  assert.equal(roleRes.body.user.role, 'Trader');
  const dbUser = await User.findOne({ phone: '9876543220' }).lean();
  assert.equal(dbUser.role, 'Trader');

  // 6. Expired OTP fails
  await agent.post('/api/auth/otp/send').send({ phone: '9876543221' });
  await OtpRecord.updateOne({ phone: '9876543221' }, { $set: { expiryAt: new Date(Date.now() - 1000) } });
  const expiredRes = await agent.post('/api/auth/otp/verify').send({ phone: '9876543221', otp: sent[2].otp });
  assert.equal(expiredRes.status, 400);
  assert.equal(expiredRes.body.code, 'OTP_EXPIRED');

  // 7. Max 3 wrong attempts invalidates OTP
  await agent.post('/api/auth/otp/send').send({ phone: '9876543222' });
  const wrongOtp = sent[3].otp === '123456' ? '654321' : '123456';
  const a1 = await agent.post('/api/auth/otp/verify').send({ phone: '9876543222', otp: wrongOtp });
  const a2 = await agent.post('/api/auth/otp/verify').send({ phone: '9876543222', otp: wrongOtp });
  const a3 = await agent.post('/api/auth/otp/verify').send({ phone: '9876543222', otp: wrongOtp });
  assert.equal(a1.status, 400);
  assert.equal(a2.status, 400);
  assert.equal(a3.status, 429);
  assert.equal(a3.body.code, 'OTP_MAX_ATTEMPTS');
  assert.equal(await OtpRecord.countDocuments({ phone: '9876543222' }), 0);

  // 8. Concurrent verify of same OTP succeeds strictly ONCE
  await agent.post('/api/auth/otp/send').send({ phone: '9876543223' });
  const [r1, r2] = await Promise.all([
    request(otpApp).post('/api/auth/otp/verify').send({ phone: '9876543223', otp: sent[4].otp }),
    request(otpApp).post('/api/auth/otp/verify').send({ phone: '9876543223', otp: sent[4].otp }),
  ]);
  assert.equal([r1.status, r2.status].filter((s) => s === 200).length, 1);
});

test('public config exposes honest feature state without leaking credentials', async () => {
  const response = await request(app).get('/api/config/public');
  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.demoAuthEnabled, true);
  assert.equal(typeof response.body.otp.configured, 'boolean');
  assert.equal(response.body.otp.expiryMinutes, 5);
  assert.equal(response.body.otp.maxAttempts, 3);
  assert.equal(response.body.payments.online, false);
  assert.match(response.body.payments.label, /no online payment collected/i);
  assert.equal(JSON.stringify(response.body).includes('PRIVATE_KEY'), false);
  assert.equal(JSON.stringify(response.body).includes('SESSION_SECRET'), false);
});

test('presentation mode issues OTP ONLY for the 3 showcase numbers and never for arbitrary numbers', async () => {
  const { createApp } = await import('../app.js');
  const presApp = createApp({
    env: {
      NODE_ENV: 'production',
      PRESENTATION_MODE: 'true',
      ALLOW_DEMO_AUTH: 'false',
      TRUST_PROXY: 'true',
      SESSION_SECRET: 'test-session-secret-that-is-at-least-32-chars',
      OTP_SECRET: 'test-otp-secret-that-is-at-least-32-chars-long',
    },
  });

  // Public config & presentation status reflect presentation mode without demo auth
  const pubRes = await request(presApp).get('/api/config/public');
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.body.demoAuthAllowed, false);
  assert.equal(pubRes.body.presentation.enabled, true);
  assert.equal(pubRes.body.presentation.showcaseOnly, true);

  const statusRes = await request(presApp).get('/api/auth/presentation/status');
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.presentation.enabled, true);

  // Demo auth remains disabled in production
  const demoRes = await request(presApp).post('/api/auth/demo').send({
    name: 'Demo Farmer', phone: '9000000001', role: 'Farmer',
  });
  assert.equal(demoRes.status, 404);

  // Arbitrary / real user phone MUST NOT receive presentation OTP
  const arbitraryRes = await request(presApp).post('/api/auth/otp/send').send({ phone: '9876543210' });
  assert.equal(arbitraryRes.status, 503);
  assert.equal(arbitraryRes.body.success, false);
  assert.equal(arbitraryRes.body.code, 'OTP_PROVIDER_NOT_CONFIGURED');
  assert.equal('presentationOtp' in arbitraryRes.body, false);
  assert.equal('otp' in arbitraryRes.body, false);

  // Showcase phone numbers (9000000001, 9000000002, 9000000003) log OTP server-side, never in HTTP response
  const showcaseCases = [
    { phone: '9000000001', name: 'Demo Farmer', role: 'Farmer' },
    { phone: '9000000002', name: 'Demo Buyer', role: 'Consumer' },
    { phone: '9000000003', name: 'Demo Trader', role: 'Trader' },
  ];

  const origLog = console.log;
  const capturedLogs = [];
  console.log = (...args) => capturedLogs.push(args.join(' '));
  try {
    for (const sc of showcaseCases) {
      capturedLogs.length = 0;
      const agent = request.agent(presApp);
      const sendRes = await agent.post('/api/auth/otp/send').send({ phone: sc.phone });
      assert.equal(sendRes.status, 200);
      assert.equal(sendRes.body.provider, 'presentation');
      assert.equal('presentationOtp' in sendRes.body, false);
      assert.equal('otp' in sendRes.body, false);

      const logLine = capturedLogs.find((line) => line.includes('[KRISHISARTHI PRESENTATION OTP]') && line.includes(sc.phone));
      assert.ok(logLine, 'Expected server-side presentation OTP log line');
      const otpMatch = logLine.match(/otp=(\d{6})/);
      assert.ok(otpMatch, 'Expected 6-digit OTP in presentation log line');
      const loggedOtp = otpMatch[1];

      // Wrong OTP still increments attempts and fails
      const wrongOtp = loggedOtp === '123456' ? '654321' : '123456';
      const badVerify = await agent.post('/api/auth/otp/verify').send({ phone: sc.phone, otp: wrongOtp });
      assert.equal(badVerify.status, 400);
      assert.equal(badVerify.body.remainingAttempts, 2);

      // Valid OTP from server log verifies, sets session, and is single-use
      const verifyRes = await agent.post('/api/auth/otp/verify').send({
        phone: sc.phone,
        otp: loggedOtp,
        name: sc.name,
        role: sc.role,
      });
      assert.equal(verifyRes.status, 200);
      assert.equal(verifyRes.body.authenticated, true);
      assert.equal(verifyRes.body.user.role, sc.role);

      const replayRes = await agent.post('/api/auth/otp/verify').send({
        phone: sc.phone,
        otp: loggedOtp,
      });
      assert.equal(replayRes.status, 400);
      assert.equal(replayRes.body.code, 'OTP_NOT_FOUND');
    }

    // Resend invalidates previous OTP for the same showcase number
    const resendApp = createApp({
      env: {
        NODE_ENV: 'production',
        PRESENTATION_MODE: 'true',
        ALLOW_DEMO_AUTH: 'false',
        TRUST_PROXY: 'true',
        SESSION_SECRET: 'test-session-secret-that-is-at-least-32-chars',
        OTP_SECRET: 'test-otp-secret-that-is-at-least-32-chars-long',
      },
    });
    capturedLogs.length = 0;
    await OtpRecord.deleteMany({ phone: '9000000001' });
    await request(resendApp).post('/api/auth/otp/send').send({ phone: '9000000001' });
    const firstOtp = capturedLogs.find((l) => l.includes('9000000001')).match(/otp=(\d{6})/)[1];

    // Simulate cooldown elapsed so resend succeeds
    await OtpRecord.updateOne({ phone: '9000000001' }, { $set: { lastSentAt: new Date(Date.now() - 35000) } });
    capturedLogs.length = 0;
    await request(resendApp).post('/api/auth/otp/send').send({ phone: '9000000001' });
    const secondOtp = capturedLogs.find((l) => l.includes('9000000001')).match(/otp=(\d{6})/)[1];
    if (firstOtp !== secondOtp) {
      const oldVerify = await request(resendApp).post('/api/auth/otp/verify').send({ phone: '9000000001', otp: firstOtp });
      assert.equal(oldVerify.status, 400);
    }
    const newVerify = await request(resendApp).post('/api/auth/otp/verify').send({ phone: '9000000001', otp: secondOtp });
    assert.equal(newVerify.status, 200);
  } finally {
    console.log = origLog;
  }
});

test('PRESENTATION_MODE=false never exposes or logs presentationOtp even for showcase phones', async () => {
  const { createApp } = await import('../app.js');
  const prodApp = createApp({
    env: {
      NODE_ENV: 'production',
      PRESENTATION_MODE: 'false',
      ALLOW_DEMO_AUTH: 'false',
      SESSION_SECRET: 'test-session-secret-that-is-at-least-32-chars',
    },
  });
  const origLog = console.log;
  const capturedLogs = [];
  console.log = (...args) => capturedLogs.push(args.join(' '));
  try {
    const res = await request(prodApp).post('/api/auth/otp/send').send({ phone: '9000000001' });
    assert.equal(res.status, 503);
    assert.equal('presentationOtp' in res.body, false);
    assert.equal(capturedLogs.some((l) => l.includes('[KRISHISARTHI PRESENTATION OTP]')), false);
  } finally {
    console.log = origLog;
  }
});
