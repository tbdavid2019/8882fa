import { createContext, runInContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMainPage } from '../../src/ui/page.js';
import { createOtpEntryPage } from '../../src/ui/quickOtp.js';
import { createSetupPage } from '../../src/ui/setupPage.js';
import { getAuthCode } from '../../src/ui/scripts/auth.js';
import { getCoreCode } from '../../src/ui/scripts/core.js';
import { getImportCode } from '../../src/ui/scripts/import/index.js';
import { getSearchCode } from '../../src/ui/scripts/search.js';
import { getSettingsCode } from '../../src/ui/scripts/settings.js';
import { getUICode } from '../../src/ui/scripts/ui.js';
import {
	IME_COMPOSITION_END_GRACE_MS,
	createImeGuard,
	getImeGuardCode,
	getUtilsCode,
	guardFormImeSubmit,
	isImeComposingEvent,
	isSingleLineFormInput,
} from '../../src/ui/scripts/utils.js';

function createEventBus() {
	const listeners = new Map();
	return {
		addEventListener(type, listener, capture = false) {
			if (!listeners.has(type)) {
				listeners.set(type, []);
			}
			listeners.get(type).push({ listener, capture: Boolean(capture) });
		},
		removeEventListener(type, listener) {
			if (!listeners.has(type)) {
				return;
			}
			listeners.set(
				type,
				listeners.get(type).filter((entry) => entry.listener !== listener),
			);
		},
		dispatch(type, event = {}) {
			const evt = { type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...event };
			const entries = listeners.get(type) || [];
			const ordered = [...entries.filter((e) => e.capture), ...entries.filter((e) => !e.capture)];
			for (const entry of ordered) {
				entry.listener(evt);
			}
			return evt;
		},
	};
}

describe('共用 IME（中文輸入法）組字防護工具', () => {
	it('同時防護 isComposing、keyCode 229、Process 與 compositionstart/end 狀態', () => {
		let nowMs = 1000;
		const guard = createImeGuard({ now: () => nowMs });

		expect(guard.isImeComposing({ key: 'Enter' })).toBe(false);
		expect(guard.isImeComposing({ key: 'Enter', isComposing: true })).toBe(true);
		expect(guard.isImeComposing({ key: 'Enter', keyCode: 229 })).toBe(true);
		expect(guard.isImeComposing({ key: 'Escape', which: 229 })).toBe(true);
		expect(guard.isImeComposing({ key: 'Process' })).toBe(true);

		guard.handleCompositionStart();
		expect(guard.isComposingNow()).toBe(true);
		expect(guard.isImeComposing({ key: 'Enter', isComposing: false })).toBe(true);
		expect(guard.isImeComposing({ key: 'Escape', isComposing: false })).toBe(true);

		guard.handleCompositionEnd();
		expect(guard.isComposingNow()).toBe(false);
		nowMs += IME_COMPOSITION_END_GRACE_MS + 1;
		expect(guard.isImeComposing({ key: 'Enter', isComposing: false })).toBe(false);
	});

	it('支援 Safari compositionend 後短時間窗單次消費防護，且同事件多監聽器皆受防護但不誤擋下一次按鍵', () => {
		let nowMs = 5000;
		const guard = createImeGuard({ now: () => nowMs, graceMs: 100 });

		guard.handleCompositionStart();
		guard.handleCompositionEnd();
		nowMs += 20;

		// Safari 在 compositionend 後緊接派發的 Enter：同一個事件物件被多個監聽器檢查都應返回 true
		const safariEnter = { key: 'Enter', keyCode: 13, isComposing: false };
		expect(guard.isImeComposing(safariEnter)).toBe(true);
		expect(guard.isImeComposing(safariEnter)).toBe(true);

		// 消費後已重置時間窗，即使還在 100ms 內，使用者下一次手動 Enter 也不可誤擋
		nowMs += 20;
		const manualEnter = { key: 'Enter', keyCode: 13, isComposing: false };
		expect(guard.isImeComposing(manualEnter)).toBe(false);

		// Escape 同理
		guard.handleCompositionStart();
		guard.handleCompositionEnd();
		nowMs += 50;
		const safariEscape = { key: 'Escape', keyCode: 27, isComposing: false };
		expect(guard.isImeComposing(safariEscape)).toBe(true);
		expect(guard.isImeComposing(safariEscape)).toBe(true);

		nowMs += 10;
		const manualEscape = { key: 'Escape', keyCode: 27, isComposing: false };
		expect(guard.isImeComposing(manualEscape)).toBe(false);
	});

	it('在 compositionend 後若輸入一般字元則清除時間窗，純修飾鍵不清除', () => {
		let nowMs = 1000;
		const guard = createImeGuard({ now: () => nowMs, graceMs: 100 });

		guard.handleCompositionStart();
		guard.handleCompositionEnd();
		nowMs += 10;
		guard.handleDocumentKeydown({ key: 'Shift', isComposing: false });
		nowMs += 10;
		expect(guard.isImeComposing({ key: 'Escape', isComposing: false })).toBe(true);

		guard.handleCompositionStart();
		guard.handleCompositionEnd();
		nowMs += 10;
		guard.handleDocumentKeydown({ key: 'a', isComposing: false });
		nowMs += 10;
		expect(guard.isImeComposing({ key: 'Enter', isComposing: false })).toBe(false);
	});

	it('isSingleLineFormInput 正確區分單行輸入框與按鈕/多行欄位', () => {
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: 'text' })).toBe(true);
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: 'password' })).toBe(true);
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: 'email' })).toBe(true);
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: 'search' })).toBe(true);
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: 'number' })).toBe(true);
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: '' })).toBe(true);
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: 'submit' })).toBe(false);
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: 'button' })).toBe(false);
		expect(isSingleLineFormInput({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
		expect(isSingleLineFormInput({ tagName: 'TEXTAREA', type: 'textarea' })).toBe(false);
		expect(isImeComposingEvent({ keyCode: 229 })).toBe(true);
	});

	it('guardFormImeSubmit 阻止表單內單行輸入框於組字期間或 Safari compositionend 後按 Enter 觸發原生 submit', () => {
		let nowMs = 2000;
		const guard = createImeGuard({ now: () => nowMs, graceMs: 100 });
		const form = createEventBus();
		const inputTarget = { tagName: 'INPUT', type: 'text' };

		expect(guardFormImeSubmit(form, { guard })).toBe(true);
		expect(guardFormImeSubmit(form, { guard })).toBe(false);

		const composingEnter = form.dispatch('keydown', { key: 'Enter', isComposing: true, target: inputTarget });
		expect(composingEnter.defaultPrevented).toBe(true);

		const key229Enter = form.dispatch('keydown', { key: 'Enter', keyCode: 229, target: inputTarget });
		expect(key229Enter.defaultPrevented).toBe(true);

		guard.handleCompositionStart();
		guard.handleCompositionEnd();
		nowMs += 30;
		const safariEnter = form.dispatch('keydown', { key: 'Enter', isComposing: false, target: inputTarget });
		expect(safariEnter.defaultPrevented).toBe(true);

		nowMs += 10;
		const manualEnter = form.dispatch('keydown', { key: 'Enter', isComposing: false, target: inputTarget });
		expect(manualEnter.defaultPrevented).toBe(false);

		guard.handleCompositionStart();
		const submitDuringComposition = form.dispatch('submit', { stopImmediatePropagation: vi.fn() });
		expect(submitDuringComposition.defaultPrevented).toBe(true);
	});
});

describe('showConfirmDialog 的 IME 防護', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('組字期間與 Safari compositionend 後緊接的 Enter / Escape 不可觸發確認或關閉', async () => {
		const docBus = createEventBus();
		const makeNode = (id = '') => {
			const nodeBus = createEventBus();
			const classes = new Set();
			return {
				id,
				tagName: 'DIV',
				style: {},
				textContent: '',
				innerHTML: '',
				children: [],
				classList: {
					add: (c) => classes.add(c),
					remove: (c) => classes.delete(c),
					contains: (c) => classes.has(c),
					toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)),
				},
				setAttribute: vi.fn(),
				appendChild: vi.fn(),
				focus: vi.fn(),
				querySelector(sel) {
					return nodes.get(sel.replace(/^#/, '')) || null;
				},
				...nodeBus,
			};
		};
		const nodes = new Map([
			['confirmDialogTitle', makeNode('confirmDialogTitle')],
			['confirmDialogMessage', makeNode('confirmDialogMessage')],
			['confirmDialogIcon', makeNode('confirmDialogIcon')],
			['confirmDialogCancel', { ...makeNode('confirmDialogCancel'), tagName: 'BUTTON' }],
			['confirmDialogConfirm', { ...makeNode('confirmDialogConfirm'), tagName: 'BUTTON' }],
		]);
		const modal = makeNode('confirmDialogModal');
		nodes.set('confirmDialogModal', modal);

		const document = {
			activeElement: null,
			body: { style: {}, appendChild: vi.fn() },
			contains: () => true,
			createElement: () => makeNode(),
			createTextNode: (t) => ({ textContent: t }),
			getElementById: (id) => (id === 'confirmDialogModal' ? modal : nodes.get(id) || null),
			...docBus,
		};
		const context = createContext({
			document,
			window: { addEventListener: vi.fn() },
			HTMLElement: function HTMLElement() {},
			console,
			setTimeout,
			clearTimeout,
		});
		runInContext(getUtilsCode(), context);

		let resolved = null;
		const promise = context.showConfirmDialog({ title: 'Test', message: 'Confirm?' }).then((res) => {
			resolved = res;
			return res;
		});
		await vi.advanceTimersByTimeAsync(20);

		const inputTarget = { tagName: 'INPUT', type: 'text' };
		docBus.dispatch('keydown', { key: 'Enter', isComposing: true, target: inputTarget });
		docBus.dispatch('keydown', { key: 'Escape', keyCode: 229, target: inputTarget });
		docBus.dispatch('compositionstart');
		docBus.dispatch('keydown', { key: 'Enter', isComposing: false, target: inputTarget });
		docBus.dispatch('compositionend');
		await vi.advanceTimersByTimeAsync(20);
		docBus.dispatch('keydown', { key: 'Escape', isComposing: false, target: inputTarget });
		await vi.advanceTimersByTimeAsync(250);
		expect(resolved).toBeNull();

		// 下一次手動 Enter 應可正常確認
		docBus.dispatch('keydown', { key: 'Enter', isComposing: false, target: inputTarget });
		await vi.advanceTimersByTimeAsync(250);
		expect(await promise).toBe(true);
	});
});

describe('搜尋框、匯入框與數值偏好設定 IME 防護', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('#searchInput 組字期間暫停觸發 scheduleSecretFilter，compositionend 後再觸發', async () => {
		const html = await (await createMainPage({ lazyLoad: false })).text();
		expect(html).toContain('oncompositionstart="handleSearchCompositionStart()"');
		expect(html).toContain('oncompositionend="handleSearchCompositionEnd(this.value)"');

		const searchClear = { style: {} };
		const searchStats = { style: {}, textContent: '' };
		const searchInput = { value: '', focus: vi.fn() };
		const sortSelect = { value: 'oldest-first' };
		const docBus = createEventBus();
		const document = {
			getElementById(id) {
				if (id === 'searchClear') {return searchClear;}
				if (id === 'searchStats') {return searchStats;}
				if (id === 'searchInput') {return searchInput;}
				if (id === 'sortSelect') {return sortSelect;}
				return null;
			},
			querySelectorAll: () => [],
			...docBus,
		};
		const context = createContext({
			document,
			window: { addEventListener: vi.fn() },
			localStorage: { getItem: () => null, setItem: vi.fn() },
			console,
			setTimeout,
			clearTimeout,
		});
		runInContext(
			`
      let currentSearchQuery = '';
      let filteredSecrets = [];
      let secrets = [
        { id: 'bank', name: '台灣銀行', account: 'user@example.com' },
        { id: 'github', name: 'GitHub', account: 'dev@example.com' }
      ];
      let renderCount = 0;
      async function renderFilteredSecrets() { renderCount++; }
      function getServiceFamilyMetadata() { return { familyMetadata: new Map(), identityBySecret: new WeakMap() }; }
      function resolveServiceGroupName() { return ''; }
      ${getUtilsCode()}
      ${getSearchCode()}
      this.getRenderCount = () => renderCount;
      this.getFilteredIds = () => filteredSecrets.map(item => item.id);
      `,
			context,
		);

		context.handleSearchCompositionStart();
		context.scheduleSecretFilter('台', { isComposing: true });
		await vi.advanceTimersByTimeAsync(500);
		expect(context.getRenderCount()).toBe(0);

		context.handleSearchCompositionEnd('台灣');
		await vi.advanceTimersByTimeAsync(129);
		expect(context.getRenderCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(context.getRenderCount()).toBe(1);
		expect(context.getFilteredIds()).toEqual(['bank']);
	});

	it('#importText 組字期間暫停觸發 autoPreviewImport，compositionend 後再觸發預覽', async () => {
		const html = await (await createMainPage({ lazyLoad: false })).text();
		expect(html).toContain('oncompositionstart="handleImportCompositionStart()"');
		expect(html).toContain('oncompositionend="handleImportCompositionEnd()"');

		const importText = { value: '' };
		const importPreview = { style: {} };
		const executeImportBtn = { disabled: true };
		const previewImport = vi.fn();
		const context = createContext({
			document: {
				getElementById(id) {
					if (id === 'importText') {return importText;}
					if (id === 'importPreview') {return importPreview;}
					if (id === 'executeImportBtn') {return executeImportBtn;}
					return null;
				},
				addEventListener: vi.fn(),
			},
			window: { addEventListener: vi.fn() },
			previewImport,
			console,
			setTimeout,
			clearTimeout,
		});
		runInContext(`${getUtilsCode()}\n${getImportCode()}`, context);
		context.previewImport = previewImport;

		context.handleImportCompositionStart();
		importText.value = 'otpauth://totp/測試';
		context.autoPreviewImport({ isComposing: true });
		await vi.advanceTimersByTimeAsync(600);
		expect(previewImport).not.toHaveBeenCalled();

		context.handleImportCompositionEnd();
		await vi.advanceTimersByTimeAsync(499);
		expect(previewImport).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(previewImport).toHaveBeenCalledOnce();
	});

	it('#settingsJwtExpiryDays 與 #settingsMaxBackups 在組字中不延遲儲存，Enter 亦不提前儲存', async () => {
		const html = await (await createMainPage({ lazyLoad: false })).text();
		const elements = new Map();
		for (const match of html.matchAll(/<(?:input|select|p)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
			const attributes = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
			elements.set(match[2], {
				attributes,
				value: attributes.value || '',
				textContent: '',
				className: attributes.class || '',
				style: {},
				setAttribute(name, value) {
					this.attributes[name] = value;
				},
			});
		}

		const fetch = vi.fn(async (_url, options) => {
			if (options?.method === 'POST') {
				return { ok: true, json: async () => ({ success: true }) };
			}
			return { ok: true, json: async () => ({ jwtExpiryDays: 30, maxBackups: 100, defaultExportFormat: 'json' }) };
		});
		const context = createContext({
			document: { getElementById: (id) => elements.get(id), querySelectorAll: () => [] },
			localStorage: { getItem: () => null, setItem: vi.fn() },
			authenticatedFetch: fetch,
			getOTPAnimationMode: () => 'none',
			showCenterToast: vi.fn(),
			setTimeout,
			clearTimeout,
		});
		runInContext(getSettingsCode(), context);
		await context.loadPreferences();

		const runAttr = (id, attr) => runInContext(elements.get(id).attributes[attr], context);

		// 組字中輸入不觸發排程儲存
		runAttr('settingsJwtExpiryDays', 'oncompositionstart');
		elements.get('settingsJwtExpiryDays').value = '45';
		context.event = { isComposing: true };
		runAttr('settingsJwtExpiryDays', 'oninput');
		await vi.advanceTimersByTimeAsync(600);
		expect(fetch.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(0);

		// 組字結束才開始倒數儲存，且緊接 Enter（Safari）不立即送出
		runAttr('settingsJwtExpiryDays', 'oncompositionend');
		const safariEnter = { key: 'Enter', isComposing: false, preventDefault: vi.fn() };
		context.event = safariEnter;
		await runAttr('settingsJwtExpiryDays', 'onkeydown');
		expect(safariEnter.preventDefault).toHaveBeenCalledOnce();
		expect(fetch.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(0);

		// 下一次手動 Enter 立即儲存
		const manualEnter = { key: 'Enter', isComposing: false, preventDefault: vi.fn() };
		context.event = manualEnter;
		await runAttr('settingsJwtExpiryDays', 'onkeydown');
		expect(manualEnter.preventDefault).toHaveBeenCalledOnce();
		expect(fetch.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(1);

		// settingsMaxBackups 的 keyCode === 229 Enter 亦不可立即送出
		elements.get('settingsMaxBackups').value = '20';
		runAttr('settingsMaxBackups', 'oninput');
		const key229Enter = { key: 'Enter', keyCode: 229, isComposing: false, preventDefault: vi.fn() };
		context.event = key229Enter;
		await runAttr('settingsMaxBackups', 'onkeydown');
		expect(key229Enter.preventDefault).toHaveBeenCalledOnce();
		expect(fetch.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(1);
	});
});

describe('全域 Escape、快捷鍵與選單、表單原生提交 IME 防護', () => {
	it('Escape 在組字或 Safari compositionend 緊接情境下不關閉 modal、FAB 選單、sortDropdown 與 suite switcher', async () => {
		const docBus = createEventBus();
		const sortDropdown = {
			open: true,
			hasAttribute: (name) => name === 'open' && sortDropdown.open,
			removeAttribute: (name) => {
				if (name === 'open') {sortDropdown.open = false;}
			},
			addEventListener: vi.fn(),
			contains: () => false,
			querySelector: () => ({ focus: vi.fn() }),
		};
		const suiteMenu = { style: { display: 'block' } };
		const suiteTrigger = { addEventListener: vi.fn(), setAttribute: vi.fn() };
		const suiteRoot = { contains: () => false };
		const secretForm = createEventBus();
		const loginForm = createEventBus();
		const elements = new Map([
			['sortDropdown', sortDropdown],
			['suite-switcher-root', suiteRoot],
			['suite-switcher-trigger', suiteTrigger],
			['suite-switcher-menu', suiteMenu],
			['secretForm', secretForm],
			['loginForm', loginForm],
			['mainActionBtn', { classList: { contains: () => true, remove: vi.fn(), add: vi.fn() }, setAttribute: vi.fn() }],
			['actionSubmenu', { classList: { contains: () => true, remove: vi.fn(), add: vi.fn() } }],
			['menuOverlay', { classList: { remove: vi.fn(), add: vi.fn() } }],
		]);

		const document = {
			activeElement: null,
			documentElement: { removeAttribute: vi.fn(), getAttribute: () => 'light' },
			getElementById: (id) => elements.get(id) || null,
			querySelector: () => null,
			querySelectorAll: () => [],
			...docBus,
		};
		const windowObj = {
			addEventListener: vi.fn(),
			matchMedia: () => ({ matches: false, addEventListener: vi.fn() }),
		};

		const hideSecretModal = vi.fn();
		const hideImportModal = vi.fn();
		const hideQRModal = vi.fn();
		const hideQRScanner = vi.fn();
		const toggleDebugMode = vi.fn();
		const context = createContext({
			document,
			window: windowObj,
			localStorage: { getItem: () => null, setItem: vi.fn() },
			console,
			setTimeout,
			clearTimeout,
			setInterval: vi.fn(),
		});

		const html = await (await createMainPage({ lazyLoad: false })).text();
		const suiteScript = html.match(/<script>(\(function\(\)\{var r=document\.getElementById\('suite-switcher-root'\)[\s\S]*?)<\/script>/)?.[1];
		expect(suiteScript).toBeTruthy();

		runInContext(
			`
      ${getUtilsCode()}
      ${getUICode()}
      ${getSearchCode()}
      ${getCoreCode()}
      ${suiteScript}
      window.hideSecretModal = hideSecretModal;
      `,
			context,
		);
		context.initSortDropdownOutsideClose();
		context.hideSecretModal = hideSecretModal;
		context.hideImportModal = hideImportModal;
		context.hideQRModal = hideQRModal;
		context.hideQRScanner = hideQRScanner;
		context.toggleDebugMode = toggleDebugMode;

		// 1. isComposing: true 時 Escape 不關閉
		docBus.dispatch('keydown', { key: 'Escape', isComposing: true });
		// 2. keyCode: 229 時 Escape 不關閉
		docBus.dispatch('keydown', { key: 'Escape', keyCode: 229 });
		// 3. Safari compositionend 後緊接的 Escape（同一個事件跨 ui/search/core/suite-switcher 監聽器）均不可關閉
		docBus.dispatch('compositionstart');
		docBus.dispatch('compositionend');
		docBus.dispatch('keydown', { key: 'Escape', isComposing: false });
		// 4. 組字期間 Ctrl+d 也不應觸發 debug mode
		docBus.dispatch('compositionstart');
		docBus.dispatch('keydown', { key: 'd', ctrlKey: true, isComposing: false });
		docBus.dispatch('compositionend');

		expect(hideSecretModal).not.toHaveBeenCalled();
		expect(hideImportModal).not.toHaveBeenCalled();
		expect(hideQRModal).not.toHaveBeenCalled();
		expect(hideQRScanner).not.toHaveBeenCalled();
		expect(sortDropdown.open).toBe(true);
		expect(suiteMenu.style.display).toBe('block');
		expect(elements.get('mainActionBtn').setAttribute).not.toHaveBeenCalled();
		expect(toggleDebugMode).not.toHaveBeenCalled();

		// 等單次消費或超出寬限後手動按 Escape 即可關閉
		docBus.dispatch('keydown', { key: 'Escape', isComposing: false });
		// 注意上面最後一次 compositionend 在第 4 步剛發生，第一下 Escape 會被單次消費擋掉，第二下才真正手動關閉
		expect(hideSecretModal).not.toHaveBeenCalled();

		docBus.dispatch('keydown', { key: 'Escape', isComposing: false });
		expect(hideSecretModal).toHaveBeenCalledOnce();
		expect(sortDropdown.open).toBe(false);
		expect(suiteMenu.style.display).toBe('none');
		expect(elements.get('mainActionBtn').setAttribute).toHaveBeenCalledWith('aria-expanded', 'false');
	});

	it('card arrow navigation 亦阻擋 keyCode === 229', () => {
		const docBus = createEventBus();
		const context = createContext({
			document: {
				activeElement: null,
				querySelector: () => null,
				querySelectorAll: () => [],
				getElementById: () => null,
				...docBus,
			},
			window: { addEventListener: vi.fn() },
			setInterval: vi.fn(),
			console,
		});
		runInContext(getCoreCode(), context);
		expect(context.handleCardArrowKey({ key: 'ArrowRight', keyCode: 229, preventDefault: vi.fn() })).toBe(false);
	});

	it('#secretForm 與 #loginForm 在組字期間攔截提交與 Enter', async () => {
		const docBus = createEventBus();
		const secretForm = createEventBus();
		const loginForm = createEventBus();
		const fetch = vi.fn();
		const elements = new Map([
			['secretForm', secretForm],
			['loginForm', loginForm],
			['secretName', { value: '測試' }],
			['secretService', { value: 'acc' }],
			['secretKey', { value: 'JBSWY3DPEHPK3PXP' }],
			['loginToken', { value: 'pass' }],
			['loginError', { style: {} }],
		]);
		const context = createContext({
			document: {
				getElementById: (id) => elements.get(id) || null,
				querySelector: () => null,
				querySelectorAll: () => [],
				...docBus,
			},
			window: { addEventListener: vi.fn(), isSecureContext: true },
			localStorage: { getItem: () => null, setItem: vi.fn() },
			fetch,
			authenticatedFetch: fetch,
			showCenterToast: vi.fn(),
			console,
			setTimeout,
			clearTimeout,
			setInterval: vi.fn(),
		});
		runInContext(`${getUtilsCode()}\n${getAuthCode()}\n${getCoreCode()}`, context);

		context.guardFormImeSubmit(secretForm);
		context.guardFormImeSubmit(loginForm);

		const secretInput = { tagName: 'INPUT', type: 'text', closest: (sel) => (sel === 'form' ? secretForm : null) };
		const enter229 = secretForm.dispatch('keydown', { key: 'Enter', keyCode: 229, target: secretInput });
		expect(enter229.defaultPrevented).toBe(true);

		const loginInput = { tagName: 'INPUT', type: 'password', closest: (sel) => (sel === 'form' ? loginForm : null) };
		docBus.dispatch('compositionstart');
		docBus.dispatch('compositionend');
		const safariLoginEnter = loginForm.dispatch('keydown', { key: 'Enter', isComposing: false, target: loginInput });
		expect(safariLoginEnter.defaultPrevented).toBe(true);

		docBus.dispatch('compositionstart');
		await context.handleSubmit({ preventDefault: vi.fn() });
		await context.handleLoginSubmit({ preventDefault: vi.fn() });
		expect(fetch).not.toHaveBeenCalled();
	});

	it('setupPage.js 與 quickOtp.js 內嵌共用 IME 防護並保護 #setupForm 與 #otpEntryForm', async () => {
		expect(getImeGuardCode()).toContain('function guardFormImeSubmit');

		// 測試 setupPage.js
		const setupHtml = await (await createSetupPage()).text();
		const setupForm = createEventBus();
		const setupElements = new Map([
			['setupForm', setupForm],
			['password', { value: 'StrongPass1!' }],
			['confirmPassword', { value: 'StrongPass1!' }],
			['submitButton', { disabled: false, textContent: '' }],
			['errorMessage', { style: {}, textContent: '' }],
			['successMessage', { style: {}, textContent: '' }],
			['insecureWarning', { style: {} }],
			['setupLangSelect', { value: 'en' }],
			['passwordStrengthBar', { className: '' }],
		]);
		const setupDocBus = createEventBus();
		const setupFetch = vi.fn();
		const setupCtx = createContext({
			document: {
				documentElement: { setAttribute: vi.fn(), getAttribute: () => 'light', lang: 'en' },
				getElementById: (id) => setupElements.get(id) || null,
				...setupDocBus,
			},
			window: {
				matchMedia: () => ({ matches: false, addEventListener: vi.fn() }),
				addEventListener: vi.fn(),
				isSecureContext: true,
			},
			navigator: { languages: ['zh-TW'] },
			localStorage: { getItem: () => null, setItem: vi.fn() },
			location: { protocol: 'https:', hostname: 'example.com', href: '' },
			fetch: setupFetch,
			console,
			setTimeout,
			clearTimeout,
		});
		for (const match of setupHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
			runInContext(match[1], setupCtx);
		}
		const passInput = { tagName: 'INPUT', type: 'password', closest: (sel) => (sel === 'form' ? setupForm : null) };
		setupDocBus.dispatch('compositionstart');
		const setupEnter = setupForm.dispatch('keydown', { key: 'Enter', isComposing: false, target: passInput });
		expect(setupEnter.defaultPrevented).toBe(true);
		await setupCtx.handleSetup({ preventDefault: vi.fn() });
		expect(setupFetch).not.toHaveBeenCalled();

		// 測試 quickOtp.js
		const otpHtml = await (await createOtpEntryPage()).text();
		const otpForm = createEventBus();
		const otpElements = new Map([
			['otpEntryForm', otpForm],
			['s', { value: 'JBSWY3DPEHPK3PXP' }],
		]);
		const otpDocBus = createEventBus();
		const otpLocation = { href: 'https://example.com/otp' };
		const otpCtx = createContext({
			document: {
				documentElement: { setAttribute: vi.fn() },
				getElementById: (id) => otpElements.get(id) || null,
				...otpDocBus,
			},
			window: {
				matchMedia: () => ({ matches: false, addEventListener: vi.fn() }),
				addEventListener: vi.fn(),
			},
			localStorage: { getItem: () => 'light' },
			location: otpLocation,
			setTimeout,
			clearTimeout,
		});
		for (const match of otpHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
			runInContext(match[1], otpCtx);
		}
		const otpInput = { tagName: 'INPUT', type: 'text', closest: (sel) => (sel === 'form' ? otpForm : null) };
		otpDocBus.dispatch('compositionstart');
		otpDocBus.dispatch('compositionend');
		const safariOtpEnter = otpForm.dispatch('keydown', { key: 'Enter', isComposing: false, target: otpInput });
		expect(safariOtpEnter.defaultPrevented).toBe(true);

		otpDocBus.dispatch('compositionstart');
		otpForm.dispatch('submit', {});
		expect(otpLocation.href).toBe('https://example.com/otp');

		otpDocBus.dispatch('compositionend');
		otpForm.dispatch('submit', {});
		expect(otpLocation.href).toBe('/otp/JBSWY3DPEHPK3PXP');
	});
});
