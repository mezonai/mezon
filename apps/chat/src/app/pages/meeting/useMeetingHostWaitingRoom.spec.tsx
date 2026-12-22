import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { useMeetingHostWaitingRoom } from './useMeetingHostWaitingRoom';

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => { update: (element: ReactElement) => void; unmount: () => void };
}>('react-test-renderer');

const mockPlaySound = jest.fn();
const mockDispatch = jest.fn();
const mockReconnectSocket = jest.fn<() => Promise<unknown>>();
const mockListeners = new Set<(status: string) => void>();
const mockSocketState = {
	isConnected: true,
	subscribe: (listener: (status: string) => void) => {
		mockListeners.add(listener);
		return () => mockListeners.delete(listener);
	}
};
const previousWaiting = jest.fn();
const mockClient: Record<string, unknown> = {};
const mockMezon = {
	clientRef: { current: mockClient },
	sessionRef: { current: {} },
	reconnectSocket: () => mockReconnectSocket(),
	askHealthyEndpoint: jest.fn(async () => 'skipped')
};
let mockWaitingUsers: { user_id: string }[] = [];

jest.mock('@mezon/core', () => ({ playVoiceJoinRequestSound: () => mockPlaySound() }), { virtual: true });
jest.mock(
	'@mezon/transport',
	() => ({
		get socketState() {
			return mockSocketState;
		},
		useMezon: () => mockMezon
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		selectVoiceWaitingUsersByChannelId: () => mockWaitingUsers,
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		voiceActions: {
			fetchVoiceJoinWaiting: (payload: unknown) => ({ type: 'fetch', payload }),
			receiveVoiceJoinReviewedEvent: (payload: unknown) => ({ type: 'reviewed', payload }),
			receiveVoiceJoinWaitingEvent: (payload: unknown) => ({ type: 'waiting', payload }),
			setVoiceWaitingUsers: (payload: unknown) => ({ type: 'set', payload })
		}
	}),
	{ virtual: true }
);

const Host = ({ meetingId }: { meetingId?: string }) => {
	useMeetingHostWaitingRoom(meetingId);
	return null;
};

const mount = (meetingId?: string) => {
	let renderer!: ReturnType<typeof create>;
	act(() => {
		renderer = create(<Host meetingId={meetingId} />);
	});
	return renderer;
};

describe('useMeetingHostWaitingRoom', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true, writable: true });
		jest.clearAllMocks();
		mockListeners.clear();
		mockSocketState.isConnected = true;
		mockWaitingUsers = [];
		mockClient.onvoicejoinwaiting = previousWaiting;
		mockClient.onvoicejoinreviewed = previousWaiting;
	});

	afterEach(() => {
		jest.useRealTimers();
		Reflect.deleteProperty(globalThis, 'window');
	});

	it('does nothing for a guest', () => {
		mount(undefined);
		expect(mockClient.onvoicejoinwaiting).toBe(previousWaiting);
		expect(mockDispatch).not.toHaveBeenCalled();
	});

	it('loads the list, takes only events of this meeting and restores the handlers on leave', () => {
		const renderer = mount('42');
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'fetch', payload: { channelId: '42' } });

		const onWaiting = mockClient.onvoicejoinwaiting as (event: unknown) => void;
		mockDispatch.mockClear();
		onWaiting({ channel_id: '7', user_id: '1' });
		expect(mockDispatch).not.toHaveBeenCalled();
		onWaiting({ channel_id: '42', user_id: '1' });
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'waiting', payload: { channel_id: '42', user_id: '1' } });

		act(() => renderer.unmount());
		expect(mockClient.onvoicejoinwaiting).toBe(previousWaiting);
		expect(mockListeners.size).toBe(0);
		expect(mockDispatch).toHaveBeenLastCalledWith({ type: 'set', payload: { channelId: '42', users: [] } });
	});

	it('rings once for each new guest', () => {
		const renderer = mount('42');
		expect(mockPlaySound).not.toHaveBeenCalled();
		mockWaitingUsers = [{ user_id: '1' }];
		act(() => renderer.update(<Host meetingId="42" />));
		expect(mockPlaySound).toHaveBeenCalledTimes(1);
		mockWaitingUsers = [];
		act(() => renderer.update(<Host meetingId="42" />));
		expect(mockPlaySound).toHaveBeenCalledTimes(1);
		act(() => renderer.unmount());
	});

	it('reconnects a dropped socket with backoff and reloads the list', async () => {
		const renderer = mount('42');
		mockDispatch.mockClear();
		mockReconnectSocket.mockRejectedValueOnce(new Error('down')).mockImplementationOnce(async () => {
			mockSocketState.isConnected = true;
			mockListeners.forEach((listener) => listener('connected'));
		});
		mockSocketState.isConnected = false;
		mockListeners.forEach((listener) => listener('disconnected'));

		await act(async () => {
			await jest.advanceTimersByTimeAsync(2_000);
		});
		expect(mockReconnectSocket).toHaveBeenCalledTimes(1);
		await act(async () => {
			await jest.advanceTimersByTimeAsync(4_000);
		});
		expect(mockReconnectSocket).toHaveBeenCalledTimes(2);
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'fetch', payload: { channelId: '42' } });

		await act(async () => {
			await jest.advanceTimersByTimeAsync(60_000);
		});
		expect(mockReconnectSocket).toHaveBeenCalledTimes(2);

		mockReconnectSocket.mockImplementationOnce(async () => {
			mockSocketState.isConnected = true;
		});
		mockSocketState.isConnected = false;
		mockListeners.forEach((listener) => listener('disconnected'));
		await act(async () => {
			await jest.advanceTimersByTimeAsync(2_000);
		});
		expect(mockReconnectSocket).toHaveBeenCalledTimes(3);
		act(() => renderer.unmount());
	});
});
