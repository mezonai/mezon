import {
	clearServerIssuedToken,
	getSessionUserId,
	isDifferentSessionAccount,
	isSameSessionAccount,
	isServerIssuedTokenFresh,
	noteServerIssuedToken,
	withSessionRecoveryLock
} from './sessionRecovery';

const token = (payload: string, signature = 'signature') => `header.${Buffer.from(payload).toString('base64url')}.${signature}`;

describe('session account identity', () => {
	it.each(['42', '1767478432163199777', '9223372036854775807'])('reads numeric uid %s without losing precision', (uid) => {
		expect(getSessionUserId({ token: token(`{"uid":${uid}}`) })).toBe(uid);
		expect(isSameSessionAccount({ token: token(`{"uid":${uid}}`) }, { token: token(JSON.stringify({ uid })) })).toBe(true);
	});

	it('accepts rotated tokens for the same numeric account', () => {
		const uid = '1767478432163199777';
		expect(isSameSessionAccount({ token: token(`{"uid":${uid},"exp":2}`) }, { token: token(`{"uid":${uid},"exp":1}`) })).toBe(true);
	});

	it('does not confuse adjacent int64 user IDs that round to the same JavaScript number', () => {
		expect(isSameSessionAccount({ token: token('{"uid":1767478432163199777}') }, { token: token('{"uid":1767478432163199778}') })).toBe(false);
	});

	it('reads the top-level uid without confusing nested claims, escaped keys or text with numeric IDs', () => {
		const payload = '{"nested":{"uid":1767478432163199778},"u\\u0069d":1767478432163199777,"text":"uid: 123", "exp":1e3}';
		expect(getSessionUserId({ token: token(payload) })).toBe('1767478432163199777');
	});

	it('preserves string IDs and falls back to the refresh token when the access token is unreadable', () => {
		expect(getSessionUserId({ token: token('{"uid":"user-1"}') })).toBe('user-1');
		expect(getSessionUserId({ token: 'invalid', refresh_token: token('{"uid":1767478432163199777}') })).toBe('1767478432163199777');
	});

	it.each(['{}', '{"uid":null}', '{"uid":true}', '{"uid":[]}', '{"uid":{}}', '{"uid":" "}', '{"uid":1.5}', '{"uid":01}', '{"uid":1e309}'])(
		'rejects an invalid or missing identity in %s',
		(payload) => {
			expect(getSessionUserId({ token: token(payload) })).toBeNull();
		}
	);

	it('matches unreadable legacy credentials only when both tokens are unchanged', () => {
		const legacy = { token: 'access', refresh_token: 'refresh' };
		expect(isSameSessionAccount({ ...legacy }, legacy)).toBe(true);
		expect(isSameSessionAccount({ ...legacy, refresh_token: 'rotated' }, legacy)).toBe(false);
		expect(isSameSessionAccount(null, legacy)).toBe(false);
		expect(isSameSessionAccount({}, {})).toBe(false);
	});

	it('reports different accounts only when both credentials carry an identity', () => {
		const userA = { token: token('{"uid":"user-a"}'), refresh_token: token('{"uid":"user-a"}') };
		const userB = { token: token('{"uid":"user-b"}'), refresh_token: token('{"uid":"user-b"}') };
		expect(isDifferentSessionAccount(userA, userB)).toBe(true);
		expect(isDifferentSessionAccount(userA, { ...userA, token: token('{"uid":"user-a","exp":2}') })).toBe(false);
		expect(isDifferentSessionAccount(null, userB)).toBe(false);
		expect(isDifferentSessionAccount({ token: 'legacy', refresh_token: 'legacy-r' }, { token: 'other', refresh_token: 'other-r' })).toBe(false);
	});

	it('falls back to sub claim or explicit session user_id when uid claim is absent', () => {
		expect(getSessionUserId({ token: token('{"sub":"sub-user-1"}') })).toBe('sub-user-1');
		expect(getSessionUserId({ token: token('{}'), user_id: 'explicit-user-1' })).toBe('explicit-user-1');
		expect(
			isSameSessionAccount(
				{ token: 'rotated-opaque-access', refresh_token: 'rotated-opaque-refresh', user_id: 'explicit-user-1' },
				{ token: 'old-opaque-access', refresh_token: 'old-opaque-refresh', user_id: 'explicit-user-1' }
			)
		).toBe(true);
	});

	it('serializes concurrent recovery callbacks via in-memory queue when navigator.locks is unavailable', async () => {
		const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
		delete (globalThis as { navigator?: unknown }).navigator;
		try {
			const order: string[] = [];
			let releaseFirst!: () => void;
			const firstGate = new Promise<void>((resolve) => {
				releaseFirst = resolve;
			});

			const p1 = withSessionRecoveryLock(async () => {
				order.push('start-1');
				await firstGate;
				order.push('end-1');
				return 1;
			});
			const p2 = withSessionRecoveryLock(async () => {
				order.push('start-2');
				order.push('end-2');
				return 2;
			});

			await Promise.resolve();
			expect(order).toEqual(['start-1']);
			releaseFirst();
			await expect(Promise.all([p1, p2])).resolves.toEqual([1, 2]);
			expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
		} finally {
			if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
		}
	});

	it('shares server-issued token trust window across tabs through localStorage and clears it on rejection', () => {
		const store = new Map<string, string>();
		Object.defineProperty(globalThis, 'localStorage', {
			value: {
				getItem: (k: string) => store.get(k) ?? null,
				setItem: (k: string, v: string) => store.set(k, v),
				removeItem: (k: string) => store.delete(k)
			},
			configurable: true
		});
		try {
			noteServerIssuedToken('jwt-abc', 1000);
			expect(isServerIssuedTokenFresh('jwt-abc', 5000, 3500)).toBe(true);
			expect(isServerIssuedTokenFresh('jwt-abc', 5000, 6500)).toBe(false);
			clearServerIssuedToken('jwt-abc');
			expect(isServerIssuedTokenFresh('jwt-abc', 5000, 2000)).toBe(false);
		} finally {
			delete (globalThis as { localStorage?: unknown }).localStorage;
		}
	});
});
