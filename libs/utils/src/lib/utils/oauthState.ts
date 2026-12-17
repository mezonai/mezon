export const OAUTH_STATE_STORAGE_KEY = 'oauth_state';

const OAUTH_STATE_BYTES = 24;

function getCrypto(): Crypto {
	const cryptoApi = globalThis.crypto;
	if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
		throw new Error('Web Crypto API is unavailable');
	}
	return cryptoApi;
}

export function generateSecureRandomString(length: number, alphabet: string): string {
	if (!Number.isInteger(length) || length <= 0) {
		throw new Error('Length must be a positive integer');
	}
	if (alphabet.length < 2 || alphabet.length > 256) {
		throw new Error('Alphabet length must be between 2 and 256');
	}
	const cryptoApi = getCrypto();
	const maxByte = Math.floor(256 / alphabet.length) * alphabet.length;
	const buffer = new Uint8Array(Math.max(length * 2, 32));
	let result = '';

	while (result.length < length) {
		cryptoApi.getRandomValues(buffer);
		for (let i = 0; i < buffer.length && result.length < length; i++) {
			if (buffer[i] < maxByte) {
				result += alphabet[buffer[i] % alphabet.length];
			}
		}
	}

	return result;
}

export function generateOAuthState(): string {
	const bytes = new Uint8Array(OAUTH_STATE_BYTES);
	getCrypto().getRandomValues(bytes);
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createOAuthState(): string {
	const state = generateOAuthState();
	try {
		if (typeof sessionStorage !== 'undefined') {
			sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, state);
		}
	} catch {
		return state;
	}
	return state;
}

export function consumeAndVerifyOAuthState(receivedState: string | null | undefined): boolean {
	let expectedState: string | null = null;
	try {
		if (typeof sessionStorage === 'undefined') {
			return false;
		}
		expectedState = sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY);
		sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
	} catch {
		return false;
	}
	if (!expectedState || !receivedState || expectedState.length !== receivedState.length) {
		return false;
	}
	let diff = 0;
	for (let i = 0; i < expectedState.length; i++) {
		diff |= expectedState.charCodeAt(i) ^ receivedState.charCodeAt(i);
	}
	return diff === 0;
}
