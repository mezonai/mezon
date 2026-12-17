const APP_TOKEN_STORAGE_PREFIX = 'app_token_';

const pendingCreatedAppTokens = new Map<string, string>();

export function clearLegacyAppTokens(): void {
	try {
		if (typeof localStorage === 'undefined') return;
		const keys: string[] = [];
		for (let index = 0; index < localStorage.length; index += 1) {
			const key = localStorage.key(index);
			if (key?.startsWith(APP_TOKEN_STORAGE_PREFIX)) {
				keys.push(key);
			}
		}
		for (const key of keys) {
			localStorage.removeItem(key);
		}
	} catch {
		return;
	}
}

export function storeCreatedAppToken(appId: string, token: string): void {
	pendingCreatedAppTokens.set(appId, token);
}

export function consumeCreatedAppToken(appId: string): string | null {
	const token = pendingCreatedAppTokens.get(appId) ?? null;
	pendingCreatedAppTokens.delete(appId);
	return token;
}
