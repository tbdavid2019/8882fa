/**
 * Email OTP 一次性驗證碼認證模組
 * 透過 Resend API 發送 6 位數一次性驗證碼（含 Email 白名單、SHA-256 雜湊儲存、5 次錯誤上限與限流保護）
 */

import { getJwtExpiryDays, generateJWT, createSetCookieHeader } from '../utils/auth.js';
import { createErrorResponse, createJsonResponse } from '../utils/response.js';
import { getSecurityHeaders } from '../utils/security.js';
import { getClientIdentifier, checkRateLimit, createRateLimitResponse, RATE_LIMIT_PRESETS } from '../utils/rateLimit.js';
import { getLogger } from '../utils/logger.js';
import { verifyTurnstileAccess, createTurnstileClearanceCookie } from '../utils/turnstile.js';

const EMAIL_OTP_PREFIX = 'EMAIL_OTP_';
const EMAIL_OTP_TTL_SECONDS = 600; // 10 分鐘有效
const EMAIL_OTP_MAX_ATTEMPTS = 5;
const RESEND_ENDPOINT = 'https://api.resend.com/emails';

/**
 * 解析允許登入的 Email 白名單（支援 AUTH_ALLOWED_EMAILS 或 ALLOWED_EMAILS）
 */
export function parseAllowedEmails(env) {
	const raw = String(env?.AUTH_ALLOWED_EMAILS || env?.ALLOWED_EMAILS || '').trim();
	if (!raw) {
		return [];
	}
	return raw
		.split(/[\s,;]+/)
		.map((item) => item.trim().toLowerCase())
		.filter((item) => item.includes('@'));
}

export function isEmailOtpConfigured(env) {
	return Boolean(String(env?.RESEND_API_KEY || '').trim() && parseAllowedEmails(env).length > 0);
}

async function sha256Hex(input) {
	const data = new TextEncoder().encode(input);
	const digest = await crypto.subtle.digest('SHA-256', data);
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

function timingSafeEqualStr(a, b) {
	if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
		return false;
	}
	let diff = 0;
	for (let i = 0; i < a.length; i += 1) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

function generateSixDigitCode() {
	const buf = new Uint32Array(1);
	crypto.getRandomValues(buf);
	return String(buf[0] % 1000000).padStart(6, '0');
}

/**
 * 查詢 Email OTP 是否已啟用（公開端點，不洩漏白名單內容）
 */
export async function handleEmailOtpStatus(request, env) {
	return createJsonResponse(
		{
			enabled: isEmailOtpConfigured(env),
		},
		200,
		request,
	);
}

/**
 * 發送 6 位數 Email OTP 驗證碼
 */
export async function handleEmailOtpSend(request, env) {
	const logger = getLogger(env);
	const clientIP = getClientIdentifier(request, 'ip');
	const rateLimitInfo = await checkRateLimit(clientIP, env, RATE_LIMIT_PRESETS.login);
	if (!rateLimitInfo.allowed) {
		return createRateLimitResponse(rateLimitInfo, request);
	}

	if (!isEmailOtpConfigured(env)) {
		return createErrorResponse(
			'Email OTP 未設定',
			'請先於 Cloudflare Workers Secrets 設定 RESEND_API_KEY 與 AUTH_ALLOWED_EMAILS',
			503,
			request,
		);
	}

	let body;
	try {
		body = await request.json();
	} catch {
		return createErrorResponse('Bad Request', '無效的請求格式', 400, request);
	}

	const email = String(body?.email || '')
		.trim()
		.toLowerCase();
	if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
		return createErrorResponse('Bad Request', '請輸入有效的電子郵件地址', 400, request);
	}

	const turnstileResult = await verifyTurnstileAccess({
		request,
		env,
		token: body?.turnstileToken,
		clientIP,
	});
	if (!turnstileResult.ok) {
		logger.warn('Email OTP Turnstile 驗證失敗', { clientIP, error: turnstileResult.error });
		return createErrorResponse('人機驗證失敗', turnstileResult.error || 'Turnstile verification required', 403, request);
	}

	const allowedEmails = parseAllowedEmails(env);
	if (!allowedEmails.includes(email)) {
		logger.warn('Email OTP 拒絕未授權信箱', { clientIP });
		return createErrorResponse('未授權', '此電子郵件未在允許登入名單中', 403, request);
	}

	if (!env.SECRETS_KV || typeof env.SECRETS_KV.put !== 'function') {
		return createErrorResponse('Server Error', '伺服器未配置 KV 儲存空間', 500, request);
	}

	const code = generateSixDigitCode();
	const emailKeyHash = await sha256Hex(email);
	const kvKey = `${EMAIL_OTP_PREFIX}${emailKeyHash}`;
	const saltBytes = new Uint8Array(16);
	crypto.getRandomValues(saltBytes);
	const salt = Array.from(saltBytes)
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
	const codeHash = await sha256Hex(`${email}:${code}:${salt}`);

	await env.SECRETS_KV.put(
		kvKey,
		JSON.stringify({
			codeHash,
			salt,
			attempts: 0,
			createdAt: Date.now(),
		}),
		{ expirationTtl: EMAIL_OTP_TTL_SECONDS },
	);

	const fromAddress = String(env.RESEND_FROM_EMAIL || '888 2FA <noreply@david888.com>').trim();
	try {
		const resendRes = await fetch(RESEND_ENDPOINT, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${env.RESEND_API_KEY}`,
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				from: fromAddress,
				to: [email],
				subject: `888 2FA 登入驗證碼：${code}`,
				html: `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:420px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;">
					<h2 style="margin:0 0 12px;font-size:18px;color:#111827;">888 2FA 登入驗證碼</h2>
					<p style="margin:0 0 16px;font-size:14px;color:#4b5563;">您的 6 位數一次性登入驗證碼如下（10 分鐘內有效）：</p>
					<div style="font-size:32px;font-weight:700;letter-spacing:0.22em;text-align:center;padding:14px;background:#f3f4f6;border-radius:8px;color:#111827;font-family:monospace;">${code}</div>
					<p style="margin:16px 0 0;font-size:12px;color:#6b7280;">若非本人操作，請忽略此郵件。</p>
				</div>`,
			}),
		});

		if (!resendRes.ok) {
			const errText = await resendRes.text().catch(() => '');
			await env.SECRETS_KV.delete(kvKey);
			logger.error('Resend 發信失敗', { status: resendRes.status, errText: errText.slice(0, 200) });
			return createErrorResponse('發信失敗', '無法寄出驗證碼，請稍後再試或檢查 Resend 設定', 502, request);
		}
	} catch (err) {
		await env.SECRETS_KV.delete(kvKey);
		logger.error('Resend 請求異常', { error: err?.message });
		return createErrorResponse('發信失敗', '無法連線至郵件服務，請稍後再試', 502, request);
	}

	const securityHeaders = getSecurityHeaders(request);
	const clearanceCookie =
		turnstileResult.shouldSetClearance && env?.TURNSTILE_SECRET
			? await createTurnstileClearanceCookie({ secretKey: env.TURNSTILE_SECRET })
			: null;
	const responseHeaders = new Headers({
		...securityHeaders,
		'Content-Type': 'application/json',
	});
	if (clearanceCookie) {
		responseHeaders.append('Set-Cookie', clearanceCookie);
	}

	return new Response(
		JSON.stringify({
			success: true,
			message: '驗證碼已寄出，請查看您的電子郵件（10 分鐘內有效）',
			expiresInSeconds: EMAIL_OTP_TTL_SECONDS,
		}),
		{ status: 200, headers: responseHeaders },
	);
}

/**
 * 驗證 6 位數 Email OTP 並簽發標準 JWT HttpOnly Cookie 會話
 */
export async function handleEmailOtpVerify(request, env) {
	const logger = getLogger(env);
	const clientIP = getClientIdentifier(request, 'ip');
	const rateLimitInfo = await checkRateLimit(clientIP, env, RATE_LIMIT_PRESETS.login);
	if (!rateLimitInfo.allowed) {
		return createRateLimitResponse(rateLimitInfo, request);
	}

	if (!isEmailOtpConfigured(env)) {
		return createErrorResponse('Email OTP 未設定', 'Email OTP 尚未啟用', 503, request);
	}

	let body;
	try {
		body = await request.json();
	} catch {
		return createErrorResponse('Bad Request', '無效的請求格式', 400, request);
	}

	const email = String(body?.email || '')
		.trim()
		.toLowerCase();
	const code = String(body?.code || '')
		.trim()
		.replace(/\s+/g, '');

	if (!email || !/^\d{6}$/.test(code)) {
		return createErrorResponse('Bad Request', '請輸入有效的信箱與 6 位數驗證碼', 400, request);
	}

	const allowedEmails = parseAllowedEmails(env);
	if (!allowedEmails.includes(email)) {
		return createErrorResponse('未授權', '此電子郵件未在允許登入名單中', 403, request);
	}

	if (!env.SECRETS_KV || typeof env.SECRETS_KV.get !== 'function') {
		return createErrorResponse('Server Error', '伺服器未配置 KV 儲存空間', 500, request);
	}

	const emailKeyHash = await sha256Hex(email);
	const kvKey = `${EMAIL_OTP_PREFIX}${emailKeyHash}`;
	const rawRecord = await env.SECRETS_KV.get(kvKey);
	if (!rawRecord) {
		return createErrorResponse('驗證碼無效', '驗證碼不存在或已過期，請重新發送', 401, request);
	}

	let record;
	try {
		record = JSON.parse(rawRecord);
	} catch {
		await env.SECRETS_KV.delete(kvKey);
		return createErrorResponse('驗證碼無效', '驗證碼已失效，請重新發送', 401, request);
	}

	const expectedHash = await sha256Hex(`${email}:${code}:${record.salt}`);
	if (!timingSafeEqualStr(expectedHash, record.codeHash)) {
		const nextAttempts = (record.attempts || 0) + 1;
		if (nextAttempts >= EMAIL_OTP_MAX_ATTEMPTS) {
			await env.SECRETS_KV.delete(kvKey);
			return createErrorResponse('驗證失敗', '錯誤次數過多，驗證碼已失效，請重新發送', 401, request);
		}
		await env.SECRETS_KV.put(kvKey, JSON.stringify({ ...record, attempts: nextAttempts }), {
			expirationTtl: EMAIL_OTP_TTL_SECONDS,
		});
		return createErrorResponse('驗證碼錯誤', `驗證碼不正確，尚餘 ${EMAIL_OTP_MAX_ATTEMPTS - nextAttempts} 次機會`, 401, request);
	}

	// 驗證成功，立即銷毀一次性驗證碼
	await env.SECRETS_KV.delete(kvKey);

	const storedPasswordHash = (await env.SECRETS_KV.get('user_password')) || 'email-otp-fallback-secret';
	const jwtExpiryDays = await getJwtExpiryDays(env);
	const jwtToken = await generateJWT(
		{
			auth: true,
			loginAt: new Date().toISOString(),
			authMethod: 'email_otp',
			email,
		},
		storedPasswordHash,
		jwtExpiryDays,
	);

	const expiryDate = new Date(Date.now() + jwtExpiryDays * 24 * 60 * 60 * 1000);
	const securityHeaders = getSecurityHeaders(request);
	const responseHeaders = new Headers({
		...securityHeaders,
		'Content-Type': 'application/json',
	});
	responseHeaders.append('Set-Cookie', createSetCookieHeader(jwtToken, jwtExpiryDays * 24 * 60 * 60));

	logger.info('Email OTP 登入成功', { clientIP });

	return new Response(
		JSON.stringify({
			success: true,
			message: 'Email OTP 登入成功',
			token: jwtToken,
			expiresAt: expiryDate.toISOString(),
			expiresIn: `${jwtExpiryDays}天`,
		}),
		{ status: 200, headers: responseHeaders },
	);
}
