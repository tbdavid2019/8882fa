import { dialogIcon } from './dialogIcons.js';
import { getStandaloneHead } from './standalone.js';
import { getQuickOtpScript } from './scripts/quickOtp.js';
import { getQuickOtpStyles } from './styles/quickOtp.js';
import { getImeGuardCode } from './scripts/utils.js';

/** Public entry form; API clients still receive the plain-text usage response. */
export function createOtpEntryPage() {
	return new Response(
		`<!DOCTYPE html>
<html lang="zh-TW">
<head>${getStandaloneHead('OTP 生成 - 888 2FA', getQuickOtpStyles())}</head>
<body>
  <main class="otp-shell" aria-labelledby="otpEntryTitle">
    <a class="otp-brand" href="/">${dialogIcon('key')}<span>888 2FA</span></a>
    <section class="standalone-card otp-card otp-entry" aria-label="輸入驗證器金鑰">
      <header class="otp-header">
        <div class="otp-header-icon">${dialogIcon('lock')}</div>
        <div>
          <h1 class="page-title" id="otpEntryTitle">生成驗證碼</h1>
          <p class="otp-subtitle">查看目前與下一期驗證碼</p>
        </div>
      </header>
      <form id="otpEntryForm">
        <label class="page-label" for="s">Base32 金鑰</label>
        <input class="page-input" id="s" name="secret" aria-describedby="otpEntryHint" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="貼上或輸入驗證器金鑰" required>
        <p class="otp-entry-hint" id="otpEntryHint">支援貼上帶空格的金鑰</p>
        <button class="page-button" type="submit">生成驗證碼</button>
      </form>
    </section>
    <nav class="otp-footer" aria-label="頁面導覽">
      <a class="page-link" href="/">返回首頁</a>
    </nav>
  </main>
  <script>
    ${getImeGuardCode()}
    const otpEntryForm = document.getElementById('otpEntryForm');
    if (typeof guardFormImeSubmit === 'function') {
      guardFormImeSubmit(otpEntryForm, { guardSubmit: false });
    }
    otpEntryForm.addEventListener('submit', function (event) {
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      if (typeof isImeComposing === 'function' && isImeComposing(event)) {
        return;
      }
      const secret = document.getElementById('s').value.trim().replace(/\\s+/g, '');
      if (secret) location.href = '/otp/' + encodeURIComponent(secret);
    });
  </script>
</body>
</html>`,
		{
			status: 200,
			headers: {
				'Content-Type': 'text/html; charset=utf-8',
				'Cache-Control': 'public, max-age=300',
				Vary: 'Accept',
				'X-Content-Type-Options': 'nosniff',
			},
		},
	);
}

/** Render current/next TOTP codes or a fixed-counter HOTP code. */
export function createQuickOtpPage(otp, options = {}) {
	const {
		period = 30,
		remainingTime = 30,
		type = 'TOTP',
		counter = 0,
		nextToken = '',
		followingToken = '',
		validUntil = 0,
		serverTime,
	} = options;
	const isHOTP = String(type).toUpperCase() === 'HOTP';
	const safeCode = (value) => (/^([0-9]{6}|[0-9]{8})$/.test(String(value)) ? String(value) : '');
	const current = safeCode(otp);
	const next = safeCode(nextToken);
	const totalTime = [30, 60, 120].includes(period) ? period : 30;
	const remaining =
		Number.isFinite(serverTime) && Number.isFinite(validUntil) && validUntil > 0
			? (validUntil - serverTime) / 1000
			: Number.isFinite(remainingTime)
				? remainingTime
				: totalTime;
	const counterLabel = Number.isSafeInteger(counter) && counter >= 0 ? counter : 0;
	const copyIcon =
		'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>';
	const htmlContent = `<!DOCTYPE html>
<html lang="zh-TW">
<head>${getStandaloneHead('驗證碼 - 888 2FA', getQuickOtpStyles())}${isHOTP ? '' : '<script type="module" src="/assets/number-flow.mjs" async></script>'}</head>
<body>
  <main class="otp-shell" aria-labelledby="otpTitle">
    <a class="otp-brand" href="/">${dialogIcon('key')}<span>888 2FA</span></a>
    <section class="standalone-card otp-card" aria-label="驗證碼">
      ${isHOTP ? '' : `<div class="progress-container"><div class="progress-bar" id="progress" role="progressbar" aria-label="驗證碼剩餘有效時間" aria-valuemin="0" aria-valuemax="100"></div></div>`}
      <header class="otp-header">
        <div class="otp-header-icon">${dialogIcon(isHOTP ? 'key' : 'clock')}</div>
        <div>
          <h1 class="page-title" id="otpTitle">兩步驟驗證碼</h1>
          <p class="otp-subtitle">${isHOTP ? '基於計數器 · HOTP' : '每 ' + totalTime + ' 秒自動更新'}</p>
        </div>
      </header>
      <div class="otp-current-label">
        <span>目前驗證碼</span>
        ${isHOTP ? '' : '<p class="countdown" id="countdown"></p>'}
      </div>
      <button class="token-button token" id="token" type="button" aria-label="複製目前驗證碼" title="複製目前驗證碼">
        <span class="token-value" id="tokenValue">${current || '------'}</span>
        ${copyIcon}
      </button>
      ${
				isHOTP
					? `<p class="page-notice">計數器：${counterLabel}。此連結的驗證碼不會隨時間變化，複製不會增加計數器。</p>`
					: `<div class="otp-next">
        <span class="otp-next-label">下一個驗證碼</span>
        <button class="token-button next-token" id="nextToken" type="button" aria-label="複製下一個驗證碼" title="複製下一個驗證碼">
          <span class="next-token-value" id="nextTokenValue">${next}</span>
          ${copyIcon}
        </button>
      </div>`
			}
      <p class="copied-message" id="copied" role="status" aria-live="polite">點擊驗證碼即可複製</p>
      ${
				isHOTP
					? ''
					: `<div class="refresh-status">
        <p id="refreshMessage" role="status" aria-live="polite"></p>
        <button class="retry-button" id="retry" type="button" hidden>重試更新</button>
      </div>`
			}
    </section>
    <nav class="otp-footer" aria-label="頁面導覽">
      <a class="page-link" href="/otp">輸入其他金鑰</a>
      <a class="page-link" href="/">返回首頁</a>
    </nav>
  </main>
  <script>${getQuickOtpScript({
		isHOTP,
		period: totalTime,
		remainingTime: remaining,
		validUntil: Number.isFinite(validUntil) ? validUntil : 0,
		followingToken: safeCode(followingToken),
	})}</script>
</body>
</html>`;

	return new Response(htmlContent, {
		headers: {
			'Content-Type': 'text/html; charset=utf-8',
			'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
			Pragma: 'no-cache',
			Expires: '0',
			'Access-Control-Allow-Origin': '*',
			'Access-Control-Allow-Methods': 'GET, OPTIONS',
			'Referrer-Policy': 'no-referrer',
		},
	});
}

/** Use the generated code's period, even if generation crossed its expiry. */
export function calculateRemainingTime(period = 30, generatedAt = Math.floor(Date.now() / 1000)) {
	const currentCounter = Math.floor(generatedAt / period);
	const expirationTime = (currentCounter + 1) * period * 1000;
	return Math.max(0, (expirationTime - Date.now()) / 1000);
}
