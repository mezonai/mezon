import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import { App } from './app';
import { clearLegacyAppTokens, consumeCreatedAppToken, storeCreatedAppToken } from './utils/appTokenBridge';

type TestRenderer = {
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock(
	'@mezon/store',
	() => ({
		initAdminStore: () => ({
			store: {
				dispatch: jest.fn(),
				getState: jest.fn(),
				subscribe: jest.fn(),
				replaceReducer: jest.fn()
			},
			persistor: {}
		})
	}),
	{ virtual: true }
);
jest.mock('@mezon/translations', () => ({}), { virtual: true });
jest.mock(
	'@mezon/transport',
	() => ({
		MezonAdminContextProvider: ({ children }: { children: ReactNode }) => children,
		useAdminMezon: () => ({})
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({
	I18nextProvider: ({ children }: { children: ReactNode }) => children
}));
jest.mock('react-redux', () => ({
	Provider: ({ children }: { children: ReactNode }) => children
}));
jest.mock(
	'redux-persist/integration/react',
	() => ({
		PersistGate: ({ children }: { children: ReactNode }) => children
	}),
	{ virtual: true }
);
jest.mock('react-toastify/dist/ReactToastify.css', () => ({}), { virtual: true });
jest.mock('./app.module.scss', () => ({}), { virtual: true });
jest.mock(
	'./context/AdminGate',
	() =>
		({ children }: { children: ReactNode }) =>
			children
);
jest.mock('./routes', () => ({
	Routes: () => null
}));

let localStore: Map<string, string>;

function installLocalStorage() {
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		writable: true,
		value: {
			getItem: (key: string) => localStore.get(key) ?? null,
			setItem: (key: string, value: string) => localStore.set(key, value),
			removeItem: (key: string) => localStore.delete(key),
			clear: () => localStore.clear(),
			key: (index: number) => Array.from(localStore.keys())[index] ?? null,
			get length() {
				return localStore.size;
			}
		}
	});
}

beforeEach(() => {
	jest.clearAllMocks();
	localStore = new Map();
	installLocalStorage();
});

describe('App developer portal entry', () => {
	it('removes legacy app_token_* keys from localStorage while preserving unrelated keys', () => {
		localStore.set('app_token_app-a', 'legacy-secret-a');
		localStore.set('app_token_app-b', 'legacy-secret-b');
		localStore.set('persist:auth', '{"isLogin":"true"}');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<App />);
		});

		expect(localStore.has('app_token_app-a')).toBe(false);
		expect(localStore.has('app_token_app-b')).toBe(false);
		expect(localStore.get('persist:auth')).toBe('{"isLogin":"true"}');
		act(() => {
			renderer.unmount();
		});
	});

	it('does not throw when accessing localStorage throws', () => {
		Object.defineProperty(globalThis, 'localStorage', {
			configurable: true,
			get() {
				throw new Error('denied');
			}
		});

		let renderer!: TestRenderer;
		expect(() => {
			act(() => {
				renderer = create(<App />);
			});
		}).not.toThrow();
		act(() => {
			renderer.unmount();
		});
	});

	it('keeps created tokens in memory only and cleans multiple legacy keys via clearLegacyAppTokens', () => {
		localStore.set('app_token_one', 's1');
		localStore.set('app_token_two', 's2');
		localStore.set('other_key', 'keep');

		clearLegacyAppTokens();
		expect(localStore.has('app_token_one')).toBe(false);
		expect(localStore.has('app_token_two')).toBe(false);
		expect(localStore.get('other_key')).toBe('keep');

		storeCreatedAppToken('app-mem', 'secret-mem');
		expect(localStore.has('app_token_app-mem')).toBe(false);
		expect(consumeCreatedAppToken('app-mem')).toBe('secret-mem');
		expect(consumeCreatedAppToken('app-mem')).toBeNull();
	});
});
