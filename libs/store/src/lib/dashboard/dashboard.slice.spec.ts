import { fetchSessionRefresh, isJwtExpired, publishSessionUpdate } from '@mezon/transport';
import { configureStore } from '@reduxjs/toolkit';
import type { ISession } from '../auth/auth.slice';
import {
	dashboardReducer,
	exportChannelsCsv,
	exportClansCsv,
	exportUsersCsv,
	fetchAllClansMetrics,
	fetchChannelUsers,
	fetchClanChannels,
	fetchClanMetrics,
	fetchClansList,
	fetchRoomParticipantsByRoomId,
	fetchRoomStatisticsByRoomId,
	fetchRoomSummaryByRoomId,
	fetchRooms
} from './dashboard.slice';

jest.mock(
	'@mezon/transport',
	() => ({
		...jest.requireActual('../../../../transport/src/lib/sessionRecovery'),
		fetchSessionRefresh: jest.fn(),
		isJwtExpired: jest.fn(),
		isRefreshRefused: (status: number) => [400, 401, 403].includes(status),
		publishSessionUpdate: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('../auth/auth.slice', () => ({
	authActions: {
		updateSession: (session: ISession) => ({ type: 'auth/updateSession', payload: session }),
		resetSession: () => ({ type: 'auth/resetSession' })
	}
}));

const token = (version: string, uid = '1767478432163199777') =>
	`header.${Buffer.from(`{"uid":${uid},"jti":"${version}"}`).toString('base64url')}.signature`;

const baseSession: ISession = {
	token: token('stale-access'),
	refresh_token: token('valid-refresh'),
	created: true,
	created_at: 1000,
	user_id: 'user-1',
	session_id: 'sid-1',
	api_url: 'https://api.mezon.ai',
	is_remember: true
};

const jsonResponse = (status: number, body: unknown) =>
	({
		status,
		ok: status >= 200 && status < 300,
		statusText: status === 401 ? 'Unauthorized' : 'Error',
		json: async () => body,
		text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
	}) as Response;

const makeStore = (initialSession: ISession | null = { ...baseSession }) =>
	configureStore({
		reducer: {
			auth: (state = { session: initialSession, isLogin: Boolean(initialSession) }, action: { type: string; payload?: ISession }) => {
				if (action.type === 'auth/updateSession' && action.payload) return { ...state, session: action.payload };
				if (action.type === 'auth/resetSession') return { session: null, isLogin: false };
				return state;
			},
			dashboard: dashboardReducer
		},
		middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false })
	});

describe('dashboard.slice 401/403 token refresh recovery', () => {
	const originalFetch = globalThis.fetch;
	const originalEnv = { ...process.env };
	const fetchMock = jest.fn();
	const storage = new Map<string, string>();

	beforeEach(() => {
		jest.clearAllMocks();
		storage.clear();
		storage.set('persist:auth', JSON.stringify({ session: JSON.stringify(baseSession), isLogin: 'true' }));
		Object.defineProperty(globalThis, 'localStorage', {
			value: {
				getItem: (key: string) => storage.get(key) ?? null,
				setItem: (key: string, value: string) => storage.set(key, value),
				removeItem: (key: string) => storage.delete(key)
			},
			configurable: true
		});
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		jest.mocked(isJwtExpired).mockReturnValue(false);
		jest.mocked(fetchSessionRefresh).mockResolvedValue({
			status: 200,
			tokens: { token: token('fresh-access'), refresh_token: token('fresh-refresh') }
		});
		process.env.NX_CHAT_APP_API_HOST = 'api.mezon.ai';
		process.env.NX_CHAT_APP_API_PORT = '443';
		process.env.NX_CHAT_APP_API_SECURE = 'true';
		process.env.NX_CHAT_APP_API_KEY = 'key';
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		process.env = { ...originalEnv };
		delete (globalThis as { localStorage?: unknown }).localStorage;
	});

	it('refreshes and replays GET dashboard requests when server rejects token with HTTP 401', async () => {
		const store = makeStore();
		fetchMock.mockResolvedValueOnce(jsonResponse(401, 'invalid token')).mockResolvedValueOnce(
			jsonResponse(200, {
				success: true,
				data: { labels: ['2026-12-28'], active_users: ['10'], active_channels: ['4'], total_messages: ['99'] }
			})
		);

		const action = await store.dispatch(fetchAllClansMetrics({ start: '2026-12-21', end: '2026-12-28', rangeType: 'daily' }));

		expect(fetchAllClansMetrics.fulfilled.match(action)).toBe(true);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${token('stale-access')}`);
		expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(`Bearer ${token('fresh-access')}`);
		expect(store.getState().auth.session?.token).toBe(token('fresh-access'));
		expect(publishSessionUpdate).toHaveBeenCalledTimes(1);
	});

	it('does not renew the shared session when dashboard returns HTTP 403 permission denial', async () => {
		const store = makeStore();
		fetchMock.mockResolvedValueOnce(jsonResponse(403, 'forbidden: insufficient dashboard permission'));

		const action = await store.dispatch(fetchAllClansMetrics({ start: '2026-12-21', end: '2026-12-28', rangeType: 'daily' }));

		expect(fetchAllClansMetrics.rejected.match(action)).toBe(true);
		expect(fetchSessionRefresh).not.toHaveBeenCalled();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(store.getState().auth.isLogin).toBe(true);
		expect(store.getState().auth.session?.token).toBe(token('stale-access'));
		expect(store.getState().dashboard.error).toBe('forbidden: insufficient dashboard permission');
		expect(publishSessionUpdate).not.toHaveBeenCalled();
	});

	it('preserves POST JSON headers and body when replaying CSV export after 401 invalid token', async () => {
		const store = makeStore();
		fetchMock
			.mockResolvedValueOnce(jsonResponse(401, 'invalid token'))
			.mockResolvedValueOnce(jsonResponse(200, { csv_data: 'Y2xhbg==', filename: 'report.csv' }));

		const action = await store.dispatch(exportClansCsv({ start: '2026-12-21', end: '2026-12-28', rangeType: 'daily', columns: ['clan_name'] }));

		expect(exportClansCsv.fulfilled.match(action)).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[1][1]).toMatchObject({
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${token('fresh-access')}`
			}
		});
	});

	it('deduplicates concurrent 401 responses across parallel Dashboard page-load requests into a single refresh', async () => {
		const store = makeStore();
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			const auth = (init?.headers as Record<string, string>)?.Authorization;
			if (auth === `Bearer ${token('stale-access')}`) {
				return jsonResponse(401, 'invalid token');
			}
			if (url.includes('/dashboard/rooms')) {
				return jsonResponse(200, { status: 'ok', total: 0, limit: 10, page: 1, rooms: [] });
			}
			if (url.includes('/dashboard/list-all-clans')) {
				return jsonResponse(200, { success: true, data: { clans: [], pagination: { total: 0, totalPages: 0, page: 1 } } });
			}
			return jsonResponse(200, { success: true, data: { labels: [], active_users: [], active_channels: [], total_messages: [] } });
		});

		const [metrics, clans, rooms] = await Promise.all([
			store.dispatch(fetchAllClansMetrics({ start: '2026-12-21', end: '2026-12-28' })),
			store.dispatch(fetchClansList({ start: '2026-12-21', end: '2026-12-28', page: 1, limit: 10 })),
			store.dispatch(fetchRooms({ page: 1, limit: 10 }))
		]);

		expect(fetchAllClansMetrics.fulfilled.match(metrics)).toBe(true);
		expect(fetchClansList.fulfilled.match(clans)).toBe(true);
		expect(fetchRooms.fulfilled.match(rooms)).toBe(true);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledTimes(6);
	});

	it('keeps the renewed session and surfaces the dashboard error when replay after a successful renewal still returns 401', async () => {
		const store = makeStore();
		fetchMock.mockResolvedValue(jsonResponse(401, 'dashboard unauthorized'));

		const action = await store.dispatch(fetchRooms({ page: 1, limit: 10 }));

		expect(fetchRooms.rejected.match(action)).toBe(true);
		expect(action.payload).toBe('dashboard unauthorized');
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(store.getState().auth.isLogin).toBe(true);
		expect(store.getState().auth.session?.token).toBe(token('fresh-access'));
		expect(store.getState().dashboard.error).toBe('dashboard unauthorized');
	});

	it('expires and clears the Redux session for AdminGate redirect when dashboard returns 401 and SessionRefresh refuses the refresh token', async () => {
		jest.useFakeTimers();
		try {
			const store = makeStore();
			fetchMock.mockResolvedValueOnce(jsonResponse(401, 'invalid token'));
			jest.mocked(fetchSessionRefresh).mockResolvedValue({ status: 401, tokens: null });

			const dispatchPromise = store.dispatch(fetchRooms({ page: 1, limit: 10 }));
			await jest.advanceTimersByTimeAsync(1100);
			const action = await dispatchPromise;

			expect(fetchRooms.rejected.match(action)).toBe(true);
			expect((action.payload as Error)?.name).toBe('AdminSessionExpiredError');
			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(store.getState().auth.session).toBeNull();
			expect(store.getState().auth.isLogin).toBe(false);
		} finally {
			jest.useRealTimers();
		}
	});

	it('refreshes and replays across all remaining clan/channel/user/CSV/transcript room detail endpoints on 401', async () => {
		const store = makeStore({
			...baseSession,
			token: `  ${token('stale-access')}  `
		});

		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			const auth = (init?.headers as Record<string, string>)?.Authorization;
			// Ensure whitespace was trimmed before sending Authorization header!
			expect(auth).not.toMatch(/Bearer\s{2,}|\s+$/);
			if (auth === `Bearer ${token('stale-access')}`) {
				return jsonResponse(401, 'invalid token');
			}
			expect(auth).toBe(`Bearer ${token('fresh-access')}`);
			if (url.includes('/room/room-404/summary')) {
				return jsonResponse(404, 'not found');
			}
			if (url.includes('/statistics')) {
				return jsonResponse(200, { status: 'ok', statistics: { room_id: 'r1', total_tracks: 3 } });
			}
			if (url.includes('/participants')) {
				return jsonResponse(200, { status: 'ok', participants: [{ participant_identity: 'u1', user_name: 'alice' }] });
			}
			if (url.includes('export-csv')) {
				return jsonResponse(200, { csv_data: 'Y2xhbg==', filename: 'out.csv' });
			}
			return jsonResponse(200, { success: true, data: { labels: [], channels: [], users: [] } });
		});

		const actions = await Promise.all([
			store.dispatch(fetchClanMetrics({ clanId: 'c1', start: '2026-12-20', end: '2026-12-28' })),
			store.dispatch(fetchClanChannels({ clanId: 'c1', start: '2026-12-20', end: '2026-12-28', page: 1, limit: 10 })),
			store.dispatch(fetchChannelUsers({ clanId: 'c1', channelId: 'ch1', start: '2026-12-20', end: '2026-12-28' })),
			store.dispatch(
				exportChannelsCsv({ clanId: 'c1', start: '2026-12-20', end: '2026-12-28', rangeType: 'daily', columns: ['channel_name'] })
			),
			store.dispatch(exportUsersCsv({ clanId: 'c1', start: '2026-12-20', end: '2026-12-28', rangeType: 'daily', columns: ['user_name'] })),
			store.dispatch(fetchRoomStatisticsByRoomId({ roomId: 'r1' })),
			store.dispatch(fetchRoomSummaryByRoomId({ roomId: 'room-404' })),
			store.dispatch(fetchRoomParticipantsByRoomId({ roomId: 'r1' }))
		]);

		for (const action of actions) {
			expect(action.meta.requestStatus).toBe('fulfilled');
		}
		// 404 on summary after 401 token refresh resolves cleanly to null summary.
		expect(actions[6].payload).toEqual({ roomId: 'room-404', summary: null });
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
	});
});
