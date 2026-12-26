# 更新日誌 (Changelog)

本專案遵循語義化與日期版本規範，記錄 **888 2FA** 的所有重要功能更新、安全性改進與錯誤修復。

---

## [v2026.12.26] - 2026-12-26

### 修復 (Fixed)

- **完整修復全域與各頁面的 IME（中文輸入法）組字防護**：
  - 於 `src/ui/scripts/utils.js` 新增共用 IME 防護工具（`createImeGuard`、`isImeComposing`、`isImeComposingEvent`、`isSingleLineFormInput`、`guardFormImeSubmit` 與 `getImeGuardCode`），同步防護 `event.isComposing`、`event.keyCode === 229`、`compositionstart`/`compositionend` 狀態追蹤，以及 Safari `compositionend` 後 100ms 內緊接派發 `Enter`/`Escape` 的單次消費視窗，並對 `<form>` 內單行 `<input>` 阻擋組字期間按 `Enter` 觸發原生表單提交。
  - 修復 `showConfirmDialog`（`utils.js`）、`handleCardArrowKey` 與全域快捷鍵/`Escape` 關窗（`core.js`）、FAB 選單 `Escape`（`ui.js`）、排序下拉選單 `Escape`（`search.js`）與 `⊞ 888` 套件切換器 `Escape`（`page.js`），組字期間按 `Esc` 不再誤關視窗或選單。
  - 為 `#searchInput`（`page.js`、`search.js`）、`#importText`（`page.js`、`import/ui.js`、`moduleLoader.js`）及數值偏好設定 `#settingsJwtExpiryDays` / `#settingsMaxBackups`（`page.js`、`settings.js`）加上 `compositionstart`/`compositionend` 追蹤，組字中暫停觸發過濾、自動預覽與自動儲存，並於組字完成後觸發更新。
  - 為 `#secretForm`（`core.js`）、`#loginForm`（`auth.js`）、`#setupForm`（`setupPage.js`）與 `#otpEntryForm`（`quickOtp.js`）統一套用共用表單 IME 提交防護，並新增 `tests/ui/ime-guard.test.js` 完整測試覆蓋。

## [v2026.12.25] - 2026-12-25

### 變更 (Changed)

- **移除提示與警告卡片左側色條邊框**：移除 `workspace.js`、`setup.js`、`components.js`、`backupDocument.js`、`responsive.js` 與 `modals.js` 中警告橫幅、還原說明、登入警示、進階提示與匯入預覽項目的左側粗色條（`border-left`），改為一致的四週細框線呈現。

## [v2026.12.24] - 2026-12-24

### 變更 (Changed)

- **升級左下角 `⊞ 888` 套件切換器為完整 18 站點分組版本**：於 `src/ui/page.js` 將選單分為「888 生產力套件（7 件套）」與「其他線上服務（11 項：2MD、888news、StockBot、StockQuant、Store Pulse、Font Workbench、WebTalk 333、888a2a-lite、Daily Podcast、奇門遁甲、888ip）」，補上捲動容器、`aria-expanded` 狀態與 `Esc` 關閉支援，維持 2FA 憑證與工作階段完全隔離。

## [v2026.12.23] - 2026-12-23

### 新增功能 (Added)

- **888 生產力套件九宮格切換器（App Switcher）**：於頁面左下角新增極簡 `⊞ 888` 快捷切換器，方便於 `888wiki`、`888keep`、`888CloudSSH`、`888tools`、`8882fa`、`888PassWD`、`888box` 間一鍵跳轉，同時維持 2FA 憑證與工作階段完全隔離。
- **驗證碼倒數環與登入頁即時時鐘**：主工作區多卡片採用純 GPU 60fps SVG 圓環倒數，快速驗證碼頁（`/otp/:secret`）保留 `number-flow` 數字滾動動效；登入彈窗新增即時日期時間與 30 秒倒數環顯示。
- **Email OTP 一次性驗證碼與登入驗證層級重構**：
  - 後端新增 `GET /api/email-otp/status`、`POST /api/email-otp/send`、`POST /api/email-otp/verify`，透過 Resend API 發送 6 位數一次性驗證碼，支援 Email 白名單（`AUTH_ALLOWED_EMAILS`）、加鹽 SHA-256 KV 雜湊（10 分鐘過期、5 次錯誤上限）、常數時間比對、限流與 Turnstile 保護，驗證成功簽發標準 HttpOnly JWT Cookie。
  - 登入彈窗改採安全分級：① **Touch ID / Passkey（首選）** → ② **Email OTP（次選）** → ③ **備用密碼（預設折疊於 `<details>` 內，僅於最後防線展開使用）**。

## [v2026.10.28] - 2026-10-28

### 安全性 (Security)

- **整合 Cloudflare Turnstile 零打擾防護與站點驗證機制**：
  - 針對管理員登入 (`POST /api/login`)、首次設定 (`POST /api/setup`) 與 Passkey 登入 (`POST /api/webauthn/login`) 啟用 Turnstile 機器人防禦。
  - **零打擾通關快路徑（Clearance Fast-Path）**：驗證成功後簽發 HMAC-SHA256 簽署之 `2fa_turnstile_cleared` Cookie 與 `sessionStorage` 標記，有效期限 2 小時內免重複呼叫驗證，達成 0 延遲無感通行。
  - **優雅降階容錯（Fail-Open Fallback）**：服務端支援 5 秒 Upstream Timeout 與 `TURNSTILE_FAIL_OPEN` 開關。當 Cloudflare 站點驗證異常或超時時，自動放行不阻斷合法用戶存取。
  - **浮動卡片無痕互動**：前端採用 `#cf-turnstile-global` 全域浮動卡片，平時無感知，僅於高風險強制互動挑戰時在右下角以極簡懸浮卡片展示，絕不破壞原表單排版。
  - **內容安全策略 (CSP) 更新**：放行 `https://challenges.cloudflare.com` 於 `script-src`、`frame-src` 與 `connect-src`。
- 更新 npm 相依套件至已修補版本，清除 Dependabot 公告的弱點，涵蓋 Wrangler、Vitest、Vite、Sharp、undici 與其傳遞依賴。
- 升級 `@cloudflare/workers-types` 至 5.x，以符合新版 Wrangler 的 peer dependency 要求。

---

## [v2026.10.09] - 2026-10-09

### 變更 (Changed)

- **品牌圖示全面重構為極簡素色 Cyber Orange（888 / 2FA）**：
  - 延續 888 家族一致的極簡設計語彙，捨棄指紋盾牌、剪貼畫與複雜裝飾圖形，回歸純粹俐落的高科技美學。
  - 採用純素色活力 Cyber Orange 圓角磚（`#F95700`，Squircle），搭配居中對齊、高對比的純白粗體字型（上方 `888`、下方 `2FA`）。
  - 自動更新向量 SVG (`/favicon.svg`)、32x32 及 16x16 圖示、Apple Touch Icon (180x180)、PWA Icon (192x192 / 512x512) 以及社群 Open Graph 分享封面 (`/og-image.jpg`)。
  - 同步更新 PWA Manifest (`src/ui/manifest.js`) 與首頁 HTML (`src/ui/page.js`) 之 `theme-color` 與 `TileColor` 為 `#F95700`。

---

## [v2026.09.23] - 2026-09-23

### 新增 (Added)

- **WebAuthn / Passkey / Touch ID 生物辨識與通行金鑰登入**：
  - 依照 FIDO2 標準，在 Cloudflare Workers 邊緣執行時使用純 Web Crypto API 實作零依賴 Passkey 認證模組。
  - 後端支援挑戰碼防重放攻擊（One-time Challenge with TTL）、ASN.1 DER 轉 64 位元 IEEE P1363 簽名轉換、P-256 (ES256) 密碼學邊緣驗證。
  - 登入視窗新增「使用 Touch ID / 通行金鑰登入」按鈕，支援 Apple Touch ID / Face ID、Windows Hello、Android 生物辨識與實體 FIDO2 安全金鑰。
  - 系統設定「安全性」面板新增「通行金鑰與 Touch ID」管理專區，支援一對多憑證命名、註冊繫結與隨時刪除。
- **PWA (Progressive Web App) 浮動安裝提示與全離線強化**：
  - 新增現代質感浮動安裝橫幅（`#pwaInstallBanner`），於 Chromium / Android 智慧攔截並提供原生一鍵安裝體驗。
  - 針對 iOS Safari 自動切換為視覺化「分享 ➔ 加入主畫面」圖文引導。
  - 支援 PWA 獨立視窗（Standalone）模式自動偵測隱藏，並具備 7 天關閉防打擾本機記憶機制。
- **SEO & Open Graph 品牌形象升級**：
  - 匯入專屬「888 元素科技鎖頭」高解析圖示與 1200x630 社群分享封面圖（`/og-image.jpg`）。
  - 補齊完整的 `og:image`, `og:url`, `og:site_name`, `og:locale` (`en_US`, `zh_TW`, `zh_CN`) 與 `twitter:card` (`summary_large_image`)。
  - 置入符合作業標準的 Canonical 網址、無障礙 `<h1 class="sr-only">` 以及 Schema.org `WebApplication` JSON-LD 結構化資料。
- **單元測試擴充**：
  - 新增 `tests/api/webauthn.test.js`，全面覆蓋 Base64URL 編解碼、DER 簽名轉換、CBOR 解碼、Attestation 解析及真實 Web Crypto ECDSA 驗證流程（全套 77 個測試檔、1,534 項測試全數綠燈）。

### 變更 (Changed)

- **開源授權協議升級**：
  - 正式將專案授權條款升級為 **GNU Affero General Public License v3.0 (AGPL-3.0)**，保護網路服務開源自由與社群貢獻。
- **檔案規範調整**：
  - 重構 `README.md`，全面採用**繁體中文**與**英文**雙語結構，移除簡體中文版 Readme。
  - 特別感謝原作者 [wuzf](https://github.com/wuzf) 的架構設計與開放原始碼貢獻。
- **手機介面、主題與字型更新**：
  - 手機主畫面改為搜尋欄獨立一列，語系、深淺色與排序控制改用精簡圖示操作。
  - 語系選單與深淺色切換移至主畫面，支援鍵盤及觸控操作。
  - 主題配色採用 Pantone Mocha Mousse／Relaxed Elegance 暖中性色方向。
  - 主介面自託管 Maple Mono 與 Maple Mono CN 字型子集。

---

## [v2026.09.22] - 2026-09-22

### 新增 (Added)

- **多雲端遠端備份同步系統**：
  - 支援 WebDAV（Nextcloud、Synology、堅果雲等）自動增量備份與驗證。
  - 支援 Amazon S3 相容物件儲存（Cloudflare R2、AWS S3、MinIO、Backblaze B2）自動推播。
  - 支援 Microsoft OneDrive 與 Google Drive OAuth 整合備份。
- **極致精確的客戶端時間校準 (`/api/time`)**：
  - 提供輕量無狀態時間同步端點，客戶端自動偵測並補償本機時鐘偏差，解決裝置時鐘不準導致 OTP 驗證碼失效的問題。

### 變更 (Changed)

- **全域語言純淨化與體驗升級**：
  - 系統預設語言設定為 English，繁體中文（`zh-TW`）遵循臺灣在地正體中文用語標準。
  - 登入會話全面採用安全 HttpOnly SameSite=Strict Cookie 儲存 JWT，並具備背景自動靜默續期機制。

### 安全性 (Security)

- 強化 AES-GCM 256 位元資料加密儲存機制。
- 引進防暴力破解滑動視窗速率限制（Rate Limiting）。
