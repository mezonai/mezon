import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { consumeCreatedAppToken } from '../../../utils/appTokenBridge';
import CreateAppPopup from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: Array<TestInstance | string>;
	findByProps: (props: Record<string, unknown>) => TestInstance;
	findAllByProps: (props: Record<string, unknown>) => TestInstance[];
	findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
};

type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockNavigate = jest.fn();
const mockDispatch = jest.fn(async () => ({ payload: { id: 'new-app', token: 'new-app-secret' } }));
const mockTogglePopup = jest.fn();

jest.mock('@mezon/core', () => ({ useAuth: () => ({ userProfile: { user: { id: 'creator' } } }) }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		createApplication: (args: unknown) => args,
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons24: { mzBot: 'bot' } }), { virtual: true });
jest.mock('@mezon/utils', () => ({ isHttpOrHttpsUrl: () => true }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }));

let localStore: Map<string, string>;

beforeEach(() => {
	jest.clearAllMocks();
	mockDispatch.mockResolvedValue({ payload: { id: 'new-app', token: 'new-app-secret' } });
	localStore = new Map();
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
});

describe('CreateAppPopup token handling', () => {
	it('keeps the created token in memory and out of localStorage', async () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<CreateAppPopup togglePopup={mockTogglePopup} />);
		});

		act(() => {
			const nameInput = renderer.root.findByProps({ name: 'name' });
			(nameInput.props.onChange as (event: { target: { name: string; value: string } }) => void)({
				target: { name: 'name', value: 'New App' }
			});
		});
		act(() => {
			const urlInput = renderer.root.findByProps({ name: 'url' });
			(urlInput.props.onChange as (event: { target: { name: string; value: string } }) => void)({
				target: { name: 'url', value: 'https://example.com' }
			});
		});
		act(() => {
			const policyCheckbox = renderer.root.findAllByProps({ type: 'checkbox' })[0];
			(policyCheckbox.props.onChange as () => void)();
		});

		const form = renderer.root.findAll((node) => node.type === 'form')[0];
		expect(form).toBeTruthy();
		await act(async () => {
			(form.props.onSubmit as (event: { preventDefault: () => void }) => Promise<void>)({
				preventDefault: jest.fn()
			});
			await Promise.resolve();
		});

		expect(mockNavigate).toHaveBeenCalledWith('/developers/applications/new-app/information');
		expect(Array.from(localStore.keys())).toHaveLength(0);
		expect(consumeCreatedAppToken('new-app')).toBe('new-app-secret');
		expect(consumeCreatedAppToken('new-app')).toBeNull();
		act(() => {
			renderer.unmount();
		});
	});
});
