import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { OAUTH_STATE_STORAGE_KEY, consumeAndVerifyOAuthState, createOAuthState, generateOAuthState, generateSecureRandomString } from './oauthState';

describe('oauthState', () => {
	let sessionStore: Map<string, string>;

	beforeEach(() => {
		sessionStore = new Map();
		Object.defineProperty(globalThis, 'sessionStorage', {
			value: {
				getItem: (key: string) => sessionStore.get(key) ?? null,
				setItem: (key: string, value: string) => sessionStore.set(key, value),
				removeItem: (key: string) => sessionStore.delete(key)
			},
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('generates OAuth state with crypto.getRandomValues and never calls Math.random', () => {
		const mathRandomSpy = jest.spyOn(Math, 'random');
		const getRandomValuesSpy = jest.spyOn(globalThis.crypto, 'getRandomValues');

		const first = createOAuthState();
		const second = generateOAuthState();

		expect(first).toMatch(/^[0-9a-f]{48}$/);
		expect(second).toMatch(/^[0-9a-f]{48}$/);
		expect(first).not.toBe(second);
		expect(sessionStore.get(OAUTH_STATE_STORAGE_KEY)).toBe(first);
		expect(getRandomValuesSpy).toHaveBeenCalledTimes(2);
		expect(mathRandomSpy).not.toHaveBeenCalled();
	});

	it('verifies matching state once and rejects replays', () => {
		const state = createOAuthState();

		expect(consumeAndVerifyOAuthState(state)).toBe(true);
		expect(sessionStore.has(OAUTH_STATE_STORAGE_KEY)).toBe(false);
		expect(consumeAndVerifyOAuthState(state)).toBe(false);
	});

	it('rejects missing, mismatched, or unstored state and clears stored value', () => {
		const state = createOAuthState();
		expect(consumeAndVerifyOAuthState(null)).toBe(false);
		expect(sessionStore.has(OAUTH_STATE_STORAGE_KEY)).toBe(false);

		const nextState = createOAuthState();
		expect(consumeAndVerifyOAuthState(`${nextState.slice(0, -1)}${nextState.endsWith('0') ? '1' : '0'}`)).toBe(false);
		expect(sessionStore.has(OAUTH_STATE_STORAGE_KEY)).toBe(false);

		expect(consumeAndVerifyOAuthState(state)).toBe(false);
	});

	it('generates unbiased secure random strings with rejection sampling', () => {
		const mathRandomSpy = jest.spyOn(Math, 'random');
		const alphabet = 'ABC';
		jest.spyOn(globalThis.crypto, 'getRandomValues').mockImplementationOnce((arr) => {
			const view = arr as Uint8Array;
			view.set([255, 0, 1, 2]);
			return arr;
		});

		expect(generateSecureRandomString(3, alphabet)).toBe('ABC');
		expect(mathRandomSpy).not.toHaveBeenCalled();
		expect(() => generateSecureRandomString(0, 'AB')).toThrow();
		expect(() => generateSecureRandomString(4, 'A')).toThrow();
	});

	it('falls back safely when sessionStorage getter throws', () => {
		Object.defineProperty(globalThis, 'sessionStorage', {
			configurable: true,
			get() {
				throw new DOMException('Blocked', 'SecurityError');
			}
		});

		const state = createOAuthState();
		expect(state).toMatch(/^[0-9a-f]{48}$/);
		expect(consumeAndVerifyOAuthState(state)).toBe(false);
	});
});
