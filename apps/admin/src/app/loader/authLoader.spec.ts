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
const rejectedFetch = createAsyncThunk('test/fetchApplications', async (_, { rejectWithValue }) => rejectWithValue('HTTP 401'));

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

	it('unwraps rejectWithValue instead of treating the rejected action as a successful login', async () => {
		const store = configureStore({ reducer: (state = {}) => state });
		mockFetch.mockImplementation(() => rejectedFetch());
		await expect(authLoader({ dispatch: store.dispatch } as never)).resolves.toEqual({ isLogin: false, redirect: '' });
	});

	it('also handles a thrown thunk error', async () => {
		const store = configureStore({ reducer: (state = {}) => state });
		const thrownFetch = createAsyncThunk('test/fetchApplications', async () => {
			throw new Error('Failed to fetch');
		});
		mockFetch.mockImplementation(() => thrownFetch());
		await expect(authLoader({ dispatch: store.dispatch } as never)).resolves.toEqual({ isLogin: false, redirect: '' });
	});

	it('preserves the explicit post-login redirect on failure', async () => {
		const store = configureStore({ reducer: (state = {}) => state });
		mockFetch.mockImplementation(() => rejectedFetch());
		window.location.search = '?redirect=%2Fdevelopers%2Fapplications';
		await expect(authLoader({ dispatch: store.dispatch, initialPath: 'fallback' } as never)).resolves.toEqual({
			isLogin: false,
			redirect: '/login?redirect=/developers/applications'
		});
	});

	it('uses the existing initial-path fallback when no redirect query is present', async () => {
		const store = configureStore({ reducer: (state = {}) => state });
		mockFetch.mockImplementation(() => rejectedFetch());
		await expect(authLoader({ dispatch: store.dispatch, initialPath: 'https://mezon.ai/developers/install/app-1' } as never)).resolves.toEqual({
			isLogin: false,
			redirect: '/login?redirect=https://mezon.ai/developers/install/app-1'
		});
	});
});
