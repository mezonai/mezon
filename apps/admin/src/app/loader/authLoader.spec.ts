import { configureStore, createAsyncThunk } from '@reduxjs/toolkit';
import { authLoader } from './authLoader';

const mockFetch = jest.fn();
jest.mock(
	'@mezon/store',
	() => ({
		fetchApplications: (...args: unknown[]) => mockFetch(...args)
	}),
	{ virtual: true }
);

const fetchApplications = createAsyncThunk('test/fetchApplications', async () => ['app-1']);
const installUrl = 'https://mezon.ai/developers/bot/install/app-1';
const failingDispatch = () => {
	throw new Error('Dispatch failed');
};

beforeEach(() => {
	jest.clearAllMocks();
	Object.defineProperty(globalThis, 'window', { value: { location: { search: '' } }, configurable: true });
});

describe('admin authLoader', () => {
	it('returns logged in after a fulfilled fetch', async () => {
		const store = configureStore({ reducer: (state = {}) => state });
		mockFetch.mockImplementation(() => fetchApplications());
		await expect(authLoader({ dispatch: store.dispatch } as never)).resolves.toEqual({ isLogin: true });
		expect(mockFetch).toHaveBeenCalledWith({});
	});

	it('keeps the bot install link open when ListApps returns a server error', async () => {
		const store = configureStore({ reducer: (state = {}) => state });
		const rejectedFetch = createAsyncThunk('test/fetchApplications', async (_, { rejectWithValue }) => rejectWithValue('HTTP 503'));
		mockFetch.mockImplementation(() => rejectedFetch());
		await expect(authLoader({ dispatch: store.dispatch, initialPath: installUrl } as never)).resolves.toEqual({ isLogin: true });
	});

	it('keeps the bot install link open when ListApps encounters a network error', async () => {
		const store = configureStore({ reducer: (state = {}) => state });
		const thrownFetch = createAsyncThunk('test/fetchApplications', async () => {
			throw new TypeError('Failed to fetch');
		});
		mockFetch.mockImplementation(() => thrownFetch());
		await expect(authLoader({ dispatch: store.dispatch, initialPath: installUrl } as never)).resolves.toEqual({ isLogin: true });
	});

	it('preserves the explicit post-login redirect when dispatch itself throws', async () => {
		window.location.search = '?redirect=%2Fdevelopers%2Fapplications';
		await expect(authLoader({ dispatch: failingDispatch, initialPath: 'fallback' } as never)).resolves.toEqual({
			isLogin: false,
			redirect: '/login?redirect=/developers/applications'
		});
	});

	it('uses the existing initial-path fallback when no redirect query is present', async () => {
		await expect(authLoader({ dispatch: failingDispatch, initialPath: installUrl } as never)).resolves.toEqual({
			isLogin: false,
			redirect: `/login?redirect=${installUrl}`
		});
	});
});
