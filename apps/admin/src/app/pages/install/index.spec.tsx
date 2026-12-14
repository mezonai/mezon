import { configureStore } from '@reduxjs/toolkit';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';

type TestRenderer = { unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (callback: () => Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockApplicationId = '123';

jest.mock('@mezon/assets', () => ({}), { virtual: true });
jest.mock(
	'react-router-dom',
	() => ({
		useParams: () => ({ applicationId: mockApplicationId, modalType: 'bot' }),
		useLoaderData: () => ({ isLogin: true })
	}),
	{ virtual: true }
);

const openedLink = async (applicationId: string): Promise<string> => {
	mockApplicationId = applicationId;
	Object.defineProperty(window, 'location', { value: { origin: 'https://mezon.ai', href: '' }, configurable: true });
	Object.defineProperty(window, 'matchMedia', {
		value: () => ({ matches: false, addEventListener: jest.fn(), addListener: jest.fn() }),
		configurable: true
	});
	Object.defineProperty(window.navigator, 'userAgent', { value: 'Android 14', configurable: true });
	const { TextDecoder, TextEncoder } = jest.requireActual('node:util');
	Object.assign(globalThis, { TextDecoder, TextEncoder });

	const { adminApplicationReducer, authReducer } = await import('@mezon/store');
	const { AppearanceProvider } = await import('../../context/AppearanceContext');
	const { default: Install } = await import('./index');
	const store = configureStore({ reducer: { auth: authReducer, adminApplication: adminApplicationReducer } });

	let renderer!: TestRenderer;
	await act(async () => {
		renderer = create(
			<Provider store={store}>
				<AppearanceProvider>
					<Install />
				</AppearanceProvider>
			</Provider>
		);
	});
	const { href } = window.location;
	await act(async () => renderer.unmount());
	return href;
};

describe('Install', () => {
	jest.setTimeout(60000);

	it('opens the app with a numeric application id unchanged', async () => {
		expect(await openedLink('123')).toBe('mezon.ai://bot/install/123');
	});

	it('keeps reserved characters inside the application id', async () => {
		expect(await openedLink('1/../login/2?x#y')).toBe('mezon.ai://bot/install/1%2F..%2Flogin%2F2%3Fx%23y');
	});
});
