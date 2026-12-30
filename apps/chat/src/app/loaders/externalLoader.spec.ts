import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { externalLoader } from './externalLoader';

const mockGetUserProfile = jest.fn(() => ({ type: 'account/user' }));
let mockInMemorySession: { session_id?: string; token?: string } | null = null;
let mockIsSocketConnected = false;

jest.mock(
	'@mezon/store',
	() => ({
		accountActions: {
			getUserProfile: () => mockGetUserProfile()
		},
		getStore: () => ({
			getState: () => ({ auth: { session: mockInMemorySession } })
		}),
		selectSession: (state: { auth?: { session?: { session_id?: string; token?: string } | null } }) => state.auth?.session ?? null
	}),
	{ virtual: true }
);

const mockReadStoredSession = jest.fn(() => null);

jest.mock(
	'@mezon/transport',
	() => ({
		readStoredSession: () => mockReadStoredSession(),
		socketState: {
			get isConnected() {
				return mockIsSocketConnected;
			}
		}
	}),
	{ virtual: true }
);

describe('externalLoader', () => {
	beforeEach(() => {
		mockGetUserProfile.mockClear();
		mockReadStoredSession.mockClear();
		mockInMemorySession = null;
		mockIsSocketConnected = false;
	});

	it('skips getUserProfile for unauthenticated guests on public /meeting/:code links', async () => {
		const dispatch = jest.fn();
		const result = await externalLoader({
			dispatch: dispatch as never,
			params: { code: 'room-123' },
			request: new Request('https://mezon.ai/meeting/room-123')
		});

		expect(result).toBe(true);
		expect(dispatch).not.toHaveBeenCalled();
		expect(mockGetUserProfile).not.toHaveBeenCalled();
	});

	it('skips getUserProfile when socket is not connected on a cold external meeting tab', async () => {
		mockInMemorySession = { session_id: 'sid-1', token: 'jwt-1' };
		mockIsSocketConnected = false;
		const dispatch = jest.fn();

		const result = await externalLoader({
			dispatch: dispatch as never,
			params: { code: 'room-123' },
			request: new Request('https://mezon.ai/meeting/room-123')
		});

		expect(result).toBe(true);
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('dispatches getUserProfile from in-memory Redux session right after LoginCallback before redux-persist writes localStorage', async () => {
		mockInMemorySession = { token: 'fresh-login-jwt' };
		mockIsSocketConnected = true;
		const dispatch = jest.fn(async () => ({}));

		const result = await externalLoader({
			dispatch: dispatch as never,
			params: { code: 'room-123' },
			request: new Request('https://mezon.ai/meeting/room-123')
		});

		expect(result).toBe(true);
		expect(mockReadStoredSession).not.toHaveBeenCalled();
		expect(mockGetUserProfile).toHaveBeenCalledTimes(1);
		expect(dispatch).toHaveBeenCalledTimes(1);
	});
});
