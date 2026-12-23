/** @jest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ApiSession } from 'mezon-js';
import { StrictMode } from 'react';
import type { Persistor } from 'redux-persist';
import { BootstrapGate } from './BootstrapGate';

const mockCreateClient = jest.fn();
const mockConnectSocket = jest.fn();
const mockAskHealthyEndpoint = jest.fn();
const mockProbeNetwork = jest.fn();
const mockDispatch = jest.fn();
const mockSessionRef = { current: null as ApiSession | null };

jest.mock(
	'@mezon/transport',
	() => ({
		useMezon: () => ({
			createClient: mockCreateClient,
			connectSocket: mockConnectSocket,
			askHealthyEndpoint: mockAskHealthyEndpoint,
			sessionRef: mockSessionRef
		}),
		probeNetworkReachability: (options: unknown) => mockProbeNetwork(options),
		RECONNECT_NETWORK_PROBE_TIMEOUT_MS: 4000
	}),
	{ virtual: true }
);
jest.mock('./store', () => ({ useAppDispatch: () => mockDispatch }));
jest.mock('./auth/auth.slice', () => ({ authActions: { logOut: () => ({ type: 'auth/logOut' }) } }));
jest.mock('./topicDiscussion/topicDiscussions.slice', () => ({
	topicsActions: { addTopicMeta: (event: unknown) => ({ type: 'topics/addTopicMeta', payload: event }) }
}));

const session = { session_id: 'session-1', token: 'access-1' };
const makePersistor = () => ({ getState: () => ({ bootstrapped: true }), subscribe: jest.fn() }) as unknown as Persistor;
const advance = async (ms: number) => {
	await act(async () => {
		await jest.advanceTimersByTimeAsync(ms);
	});
};
const renderGate = async (persistor = makePersistor()) => {
	let view!: ReturnType<typeof render>;
	await act(async () => {
		view = render(
			<BootstrapGate persistor={persistor}>
				<main>Chat</main>
			</BootstrapGate>
		);
	});
	return view;
};
const disconnect = () => {
	mockConnectSocket.mockRejectedValue(new Error('offline'));
	mockAskHealthyEndpoint.mockResolvedValue('unreachable');
};

beforeEach(() => {
	jest.useFakeTimers();
	jest.resetAllMocks();
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
	jest.spyOn(Math, 'random').mockReturnValue(0);
	localStorage.setItem('persist:auth', JSON.stringify({ session: JSON.stringify(session) }));
	mockSessionRef.current = null;
	mockCreateClient.mockResolvedValue({});
	mockConnectSocket.mockResolvedValue(session);
	mockProbeNetwork.mockResolvedValue(true);
});

afterEach(() => {
	cleanup();
	localStorage.clear();
	jest.restoreAllMocks();
	jest.useRealTimers();
});

describe('BootstrapGate recovery', () => {
	it('recovers from a brief outage after backoff without showing the network error or logging out', async () => {
		mockConnectSocket.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
		mockAskHealthyEndpoint.mockResolvedValue('unreachable');
		await renderGate();

		expect(screen.queryByText('Lost Internet Connection')).toBeNull();
		expect(mockConnectSocket).toHaveBeenCalledTimes(2);
		await advance(1999);
		expect(mockConnectSocket).toHaveBeenCalledTimes(2);
		await advance(1);

		expect(screen.getByText('Chat')).toBeTruthy();
		expect(mockConnectSocket).toHaveBeenCalledTimes(3);
		expect(mockProbeNetwork).toHaveBeenCalledWith({ timeoutMs: 4000 });
		expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'auth/logOut' });
	});

	it('exhausts all four retries with increasing delays before showing Retry', async () => {
		disconnect();
		await renderGate();
		for (const [index, delay] of [2000, 4000, 8000, 16000].entries()) {
			await advance(delay - 1);
			expect(screen.queryByText('Lost Internet Connection')).toBeNull();
			expect(mockConnectSocket).toHaveBeenCalledTimes((index + 1) * 2);
			await advance(1);
		}

		expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
		expect(mockConnectSocket).toHaveBeenCalledTimes(10);
		expect(mockAskHealthyEndpoint).toHaveBeenCalledTimes(5);
		expect(mockProbeNetwork).toHaveBeenCalledTimes(4);
		expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'auth/logOut' });
	});

	it('backs off and exhausts retries even when every network probe fails', async () => {
		disconnect();
		mockProbeNetwork.mockResolvedValue(false);
		await renderGate();
		await advance(29999);
		expect(screen.queryByText('Lost Internet Connection')).toBeNull();
		await advance(1);
		expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
		expect(mockProbeNetwork).toHaveBeenCalledTimes(4);
		expect(mockConnectSocket).toHaveBeenCalledTimes(2);
	});

	it.each(['manual', 'online'])('starts a fresh bootstrap on %s recovery without reloading the page', async (trigger) => {
		disconnect();
		await renderGate();
		await advance(30000);
		mockConnectSocket.mockResolvedValue(session);
		await act(async () => {
			if (trigger === 'manual') fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
			else window.dispatchEvent(new Event('online'));
		});

		expect(screen.getByText('Chat')).toBeTruthy();
		expect(screen.queryByText('Lost Internet Connection')).toBeNull();
		expect(mockCreateClient).toHaveBeenCalledTimes(2);
		expect(mockSessionRef.current).toEqual(session);
	});

	it('does not run overlapping recoveries or restart after successful bootstrap', async () => {
		disconnect();
		await renderGate();
		await advance(30000);
		let finish!: (value: object) => void;
		mockCreateClient.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
		mockConnectSocket.mockResolvedValue(session);
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
			window.dispatchEvent(new Event('online'));
			window.dispatchEvent(new Event('online'));
		});
		expect(mockCreateClient).toHaveBeenCalledTimes(2);
		await act(async () => finish({}));
		await act(async () => {
			window.dispatchEvent(new Event('online'));
		});
		expect(mockCreateClient).toHaveBeenCalledTimes(2);
		expect(mockConnectSocket).toHaveBeenCalledTimes(11);
		expect(screen.getByText('Chat')).toBeTruthy();
	});

	it('keeps retrying if the browser reports online while a bootstrap is already running', async () => {
		disconnect();
		await renderGate();
		mockConnectSocket.mockResolvedValue(session);
		await act(async () => {
			window.dispatchEvent(new Event('online'));
		});
		await advance(2000);
		expect(mockCreateClient).toHaveBeenCalledTimes(1);
		expect(screen.getByText('Chat')).toBeTruthy();
	});

	it('cleans up the online listener, backoff timer and persistence subscription on unmount', async () => {
		disconnect();
		const unsubscribe = jest.fn();
		const persistor = { getState: () => ({ bootstrapped: false }), subscribe: jest.fn(() => unsubscribe) } as unknown as Persistor;
		const addListener = jest.spyOn(window, 'addEventListener');
		const removeListener = jest.spyOn(window, 'removeEventListener');
		const view = await renderGate(persistor);
		const onlineHandler = addListener.mock.calls.find(([event]) => event === 'online')?.[1];
		view.unmount();
		await advance(60000);
		window.dispatchEvent(new Event('online'));

		expect(removeListener).toHaveBeenCalledWith('online', onlineHandler);
		expect(unsubscribe).toHaveBeenCalledTimes(1);
		expect(jest.getTimerCount()).toBe(0);
		expect(mockCreateClient).toHaveBeenCalledTimes(1);
		expect(mockConnectSocket).toHaveBeenCalledTimes(2);
		expect(mockProbeNetwork).not.toHaveBeenCalled();
	});

	it('does not continue with token fallback after an in-flight connection fails on an unmounted gate', async () => {
		let reject!: (error: Error) => void;
		mockConnectSocket.mockImplementationOnce(() => new Promise((_resolve, fail) => (reject = fail)));
		const view = await renderGate();
		view.unmount();
		await act(async () => reject(new Error('offline')));
		expect(mockConnectSocket).toHaveBeenCalledTimes(1);
		expect(mockAskHealthyEndpoint).not.toHaveBeenCalled();
	});

	it('cancels the stale StrictMode initialization before connecting', async () => {
		await act(async () => {
			render(
				<StrictMode>
					<BootstrapGate persistor={makePersistor()}>
						<main>Chat</main>
					</BootstrapGate>
				</StrictMode>
			);
		});
		expect(mockCreateClient).toHaveBeenCalledTimes(2);
		expect(mockConnectSocket).toHaveBeenCalledTimes(1);
		expect(screen.getByText('Chat')).toBeTruthy();
	});

	it('waits for persistence before rendering the app', async () => {
		let bootstrapped = false;
		let onChange!: () => void;
		const unsubscribe = jest.fn();
		const persistor = {
			getState: () => ({ bootstrapped }),
			subscribe: (listener: () => void) => {
				onChange = listener;
				return unsubscribe;
			}
		} as unknown as Persistor;
		await renderGate(persistor);
		expect(screen.queryByText('Chat')).toBeNull();
		await act(async () => {
			bootstrapped = true;
			onChange();
		});
		expect(screen.getByText('Chat')).toBeTruthy();
		expect(unsubscribe).toHaveBeenCalledTimes(1);
	});

	it('allows login when no persisted session exists', async () => {
		localStorage.clear();
		await renderGate();
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'auth/logOut' });
		expect(mockConnectSocket).not.toHaveBeenCalled();
		expect(screen.getByText('Chat')).toBeTruthy();
	});

	it('signs out a session without a session id only after persistence is restored', async () => {
		localStorage.setItem('persist:auth', JSON.stringify({ session: JSON.stringify({ token: 'access-1' }) }));
		let bootstrapped = false;
		let onChange!: () => void;
		const persistor = {
			getState: () => ({ bootstrapped }),
			subscribe: (listener: () => void) => {
				onChange = listener;
				return jest.fn();
			}
		} as unknown as Persistor;
		await renderGate(persistor);
		expect(mockDispatch).not.toHaveBeenCalled();
		expect(screen.queryByText('Chat')).toBeNull();
		await act(async () => {
			bootstrapped = true;
			onChange();
		});
		expect(mockDispatch.mock.calls).toEqual([[{ type: 'auth/logOut' }]]);
		expect(screen.getByText('Chat')).toBeTruthy();
		expect(mockConnectSocket).not.toHaveBeenCalled();
	});

	it('does not sign out when unmounted while waiting for persistence', async () => {
		localStorage.clear();
		const persistor = { getState: () => ({ bootstrapped: false }), subscribe: () => jest.fn() } as unknown as Persistor;
		const view = await renderGate(persistor);
		await act(async () => view.unmount());
		expect(mockDispatch).not.toHaveBeenCalled();
	});

	it('accepts the token fallback without asking the gateway', async () => {
		mockConnectSocket.mockRejectedValueOnce(new Error('session ID refused'));
		await renderGate();
		expect(mockConnectSocket).toHaveBeenNthCalledWith(2, { useToken: true });
		expect(mockAskHealthyEndpoint).not.toHaveBeenCalled();
		expect(screen.getByText('Chat')).toBeTruthy();
	});

	it('logs out on a confirmed session rejection instead of retrying the network', async () => {
		disconnect();
		mockAskHealthyEndpoint.mockResolvedValue('rejected');
		await renderGate();
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'auth/logOut' });
		expect(mockProbeNetwork).not.toHaveBeenCalled();
		expect(screen.getByText('Chat')).toBeTruthy();
	});

	it.each(['changed', 'renewed'])('retries immediately when the gateway returns %s', async (verdict) => {
		mockConnectSocket.mockRejectedValueOnce(new Error('disconnected')).mockRejectedValueOnce(new Error('disconnected'));
		mockAskHealthyEndpoint.mockResolvedValue(verdict);
		await renderGate();
		expect(mockConnectSocket).toHaveBeenCalledTimes(3);
		expect(screen.getByText('Chat')).toBeTruthy();
	});

	it.each(['skipped', 'same', 'failed'])('preserves access to server settings when the gateway returns %s', async (verdict) => {
		disconnect();
		mockAskHealthyEndpoint.mockResolvedValue(verdict);
		await renderGate();
		expect(screen.getByText('Chat')).toBeTruthy();
		expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'auth/logOut' });
	});

	it('offers recovery after an unexpected bootstrap exception', async () => {
		mockCreateClient.mockRejectedValueOnce(new Error('initialization failed'));
		await renderGate();
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
		});
		expect(screen.getByText('Chat')).toBeTruthy();
	});
});
