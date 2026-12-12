import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { BootstrapGate } from './BootstrapGate';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
};
type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
	};
	toJSON: () => unknown;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => Promise<void> | void) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockCreateClient = jest.fn<() => Promise<unknown>>();
const mockConnectSocket = jest.fn<() => Promise<void>>();
const mockAskHealthyEndpoint = jest.fn<() => Promise<string>>();
const mockProbeNetworkReachability = jest.fn<() => Promise<boolean>>();

jest.mock(
	'@mezon/transport',
	() => ({
		RECONNECT_NETWORK_PROBE_TIMEOUT_MS: 3000,
		probeNetworkReachability: () => mockProbeNetworkReachability(),
		useMezon: () => ({
			sessionRef: { current: null },
			createClient: () => mockCreateClient(),
			connectSocket: () => mockConnectSocket(),
			askHealthyEndpoint: () => mockAskHealthyEndpoint()
		})
	}),
	{ virtual: true }
);

jest.mock('./auth/auth.slice', () => ({
	authActions: {
		logOut: jest.fn((payload: unknown) => ({ type: 'auth/logOut', payload }))
	}
}));

jest.mock('./store', () => ({
	useAppDispatch: () => mockDispatch
}));

jest.mock('./topicDiscussion/topicDiscussions.slice', () => ({
	topicsActions: {
		addTopicMeta: jest.fn()
	}
}));

const createMockPersistor = () =>
	({
		getState: () => ({ bootstrapped: true }),
		subscribe: () => () => undefined
	}) as never;

const flushMicrotasks = async (cycles = 8) => {
	for (let i = 0; i < cycles; i += 1) {
		await Promise.resolve();
	}
};

describe('BootstrapGate boot splash fallback and offline retry status', () => {
	const originalLocalStorage = globalThis.localStorage;

	beforeEach(() => {
		jest.useFakeTimers();
		mockDispatch.mockReset();
		mockCreateClient.mockReset();
		mockConnectSocket.mockReset();
		mockAskHealthyEndpoint.mockReset();
		mockProbeNetworkReachability.mockReset();

		Object.defineProperty(globalThis, 'localStorage', {
			value: {
				getItem: (key: string) =>
					key === 'persist:auth' ? JSON.stringify({ session: JSON.stringify({ session_id: 'sess-1', token: 'tok-1' }) }) : null
			},
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		jest.useRealTimers();
		Object.defineProperty(globalThis, 'localStorage', {
			value: originalLocalStorage,
			configurable: true,
			writable: true
		});
	});

	it('renders splash fallback without retry notice on initial attempt (retryCount 0)', async () => {
		mockCreateClient.mockResolvedValueOnce({ ontopicinmessage: null });
		mockConnectSocket.mockImplementationOnce(() => new Promise<void>(() => undefined));

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<BootstrapGate persistor={createMockPersistor()} fallback={<div data-splash="mezon">Splash</div>}>
					<div>AppReady</div>
				</BootstrapGate>
			);
			await flushMicrotasks();
		});

		const serialized = JSON.stringify(renderer.toJSON());
		expect(serialized).toContain('Splash');
		expect(serialized).not.toContain('Establishing a connection...');
		expect(serialized).not.toContain('Connection lost');

		await act(async () => {
			renderer.unmount();
		});
	});

	it('shows retrying countdown banner over splash fallback when socket retries after failure', async () => {
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		let resolveDelayedRetry!: () => void;
		mockCreateClient.mockResolvedValueOnce({ ontopicinmessage: null });
		mockConnectSocket.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline-token'));
		mockAskHealthyEndpoint.mockResolvedValueOnce('changed');
		mockProbeNetworkReachability.mockImplementationOnce(
			() =>
				new Promise<boolean>((resolve) => {
					resolveDelayedRetry = () => resolve(false);
				})
		);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<BootstrapGate persistor={createMockPersistor()} fallback={<div data-splash="mezon">Splash</div>}>
					<div>AppReady</div>
				</BootstrapGate>
			);
			await flushMicrotasks(12);
		});

		const serialized = JSON.stringify(renderer.toJSON());
		expect(serialized).toContain('Splash');
		expect(serialized).toContain('Connection lost');
		expect(serialized).toContain('retrying attempt');
		expect(serialized).toContain('"1"');
		expect(serialized).toContain('"2"');
		const statusNodes = renderer.root.findAll((node) => node.type === 'p' && node.props['role'] === 'status');
		expect(statusNodes.length).toBe(1);

		await act(async () => {
			resolveDelayedRetry?.();
			await flushMicrotasks();
			renderer.unmount();
		});
		consoleErrorSpy.mockRestore();
	});
});
