import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	handleEmailOtpSend,
	handleEmailOtpStatus,
	handleEmailOtpVerify,
	isEmailOtpConfigured,
	parseAllowedEmails,
} from '../../src/api/emailOtp.js';

function createMemoryKV() {
	const store = new Map();
	return {
		store,
		get: vi.fn(async (key) => (store.has(key) ? store.get(key) : null)),
		put: vi.fn(async (key, value) => {
			store.set(key, value);
		}),
		delete: vi.fn(async (key) => {
			store.delete(key);
		}),
	};
}

function createJsonRequest(url, body) {
	return new Request(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'CF-Connecting-IP': '203.0.113.10',
		},
		body: JSON.stringify(body),
	});
}

describe('Email OTP backend API', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		globalThis.fetch = vi.fn();
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		vi.restoreAllMocks();
	});

	it('parses allowed email allowlists and checks configuration state', () => {
		expect(parseAllowedEmails({})).toEqual([]);
		expect(parseAllowedEmails({ AUTH_ALLOWED_EMAILS: ' Admin@David888.com, backup@david888.com; invalid ' })).toEqual([
			'admin@david888.com',
			'backup@david888.com',
		]);
		expect(isEmailOtpConfigured({ RESEND_API_KEY: 're_test_key' })).toBe(false);
		expect(isEmailOtpConfigured({ RESEND_API_KEY: 're_test_key', AUTH_ALLOWED_EMAILS: 'admin@david888.com' })).toBe(true);
	});

	it('reports enabled status without leaking allowlist emails', async () => {
		const req = new Request('https://2fa.david888.com/api/email-otp/status');
		const disabledRes = await handleEmailOtpStatus(req, {});
		expect(disabledRes.status).toBe(200);
		expect(await disabledRes.json()).toEqual({ enabled: false });

		const enabledRes = await handleEmailOtpStatus(req, {
			RESEND_API_KEY: 're_test_key',
			AUTH_ALLOWED_EMAILS: 'admin@david888.com',
		});
		expect(enabledRes.status).toBe(200);
		expect(await enabledRes.json()).toEqual({ enabled: true });
	});

	it('rejects send requests when unconfigured, malformed, or not allowlisted', async () => {
		const kv = createMemoryKV();
		const baseEnv = { SECRETS_KV: kv, RESEND_API_KEY: 're_test_key', AUTH_ALLOWED_EMAILS: 'admin@david888.com' };

		const unconfiguredRes = await handleEmailOtpSend(
			createJsonRequest('https://2fa.david888.com/api/email-otp/send', { email: 'admin@david888.com' }),
			{ SECRETS_KV: kv },
		);
		expect(unconfiguredRes.status).toBe(503);

		const invalidRes = await handleEmailOtpSend(
			createJsonRequest('https://2fa.david888.com/api/email-otp/send', { email: 'not-an-email' }),
			baseEnv,
		);
		expect(invalidRes.status).toBe(400);

		const forbiddenRes = await handleEmailOtpSend(
			createJsonRequest('https://2fa.david888.com/api/email-otp/send', { email: 'stranger@example.com' }),
			baseEnv,
		);
		expect(forbiddenRes.status).toBe(403);
		expect(globalThis.fetch).not.toHaveBeenCalled();
	});

	it('sends a 6-digit code via Resend, rejects wrong code, and issues session cookie on valid code', async () => {
		const kv = createMemoryKV();
		const env = {
			SECRETS_KV: kv,
			RESEND_API_KEY: 're_live_123',
			AUTH_ALLOWED_EMAILS: 'admin@david888.com',
			ENCRYPTION_SECRET: 'test-encryption-secret-32-bytes-minimum-value',
		};

		let sentCode = '';
		globalThis.fetch.mockImplementation(async (url, init) => {
			expect(url).toBe('https://api.resend.com/emails');
			const payload = JSON.parse(init.body);
			const match = payload.subject.match(/(\d{6})/);
			expect(match).not.toBeNull();
			sentCode = match[1];
			return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
		});

		const sendRes = await handleEmailOtpSend(
			createJsonRequest('https://2fa.david888.com/api/email-otp/send', { email: 'Admin@David888.com' }),
			env,
		);
		expect(sendRes.status).toBe(200);
		expect(sentCode).toMatch(/^\d{6}$/);

		const wrongCode = sentCode === '000000' ? '111111' : '000000';
		const wrongRes = await handleEmailOtpVerify(
			createJsonRequest('https://2fa.david888.com/api/email-otp/verify', { email: 'admin@david888.com', code: wrongCode }),
			env,
		);
		expect(wrongRes.status).toBe(401);

		const okRes = await handleEmailOtpVerify(
			createJsonRequest('https://2fa.david888.com/api/email-otp/verify', { email: 'admin@david888.com', code: sentCode }),
			env,
		);
		expect(okRes.status).toBe(200);
		const setCookie = okRes.headers.get('Set-Cookie');
		expect(setCookie).toContain('auth_token=');
		expect(setCookie).toContain('HttpOnly');
		const okBody = await okRes.json();
		expect(okBody.success).toBe(true);
		expect(kv.delete).toHaveBeenCalled();
	});
});
