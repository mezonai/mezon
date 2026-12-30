import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { SfuVoiceContextMenu } from './SfuVoiceContextMenu';

type TestInstance = { props: Record<string, unknown> };
type TestRenderer = {
	root: { findByProps: (props: Record<string, unknown>) => TestInstance };
	unmount: () => void;
};
type Action = { type: string; payload?: unknown };

const { act, create } = jest.requireActual<{
	act: (callback: () => Promise<void> | void) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn<(action: Action) => unknown>();
const mockSendTokenUnwrap = jest.fn<() => Promise<unknown>>();
const mockFetchClanUserUnwrap = jest.fn<() => Promise<{ member?: unknown } | undefined>>();
const mockCreateDirectMessage = jest.fn<(...args: unknown[]) => Promise<{ channel_id?: string } | undefined>>();
const mockSendInviteMessage = jest.fn<(...args: unknown[]) => Promise<void>>();
let mockBalance = '100000000000';
let mockMember: { id: string; user: { id: string; username: string; display_name: string; avatar_url: string } } | undefined;

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userId: 'sender-1', userProfile: { user: { username: 'alice' } } }),
		useDirect: () => ({ createDirectMessageWithUser: mockCreateDirectMessage }),
		useEnsureClanMember: () => mockMember,
		useOnClickOutside: () => undefined,
		usePermissionChecker: () => [false],
		useSendInviteMessage: () => ({ sendInviteMessage: mockSendInviteMessage })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		appActions: { setVoiceUserVolume: (payload: unknown) => ({ type: 'app/setVoiceUserVolume', payload }) },
		getStore: () => ({ getState: () => ({}) }),
		giveCoffeeActions: { sendToken: (payload: unknown) => ({ type: 'token/sendToken', payload }) },
		selectCurrentClanId: () => 'clan-1',
		selectMemberByIdAndClanId: () => mockMember ?? null,
		selectMemberClanByUserId: () => mockMember,
		selectVoiceContextMenu: () => ({ openedParticipantId: 'receiver-1', position: { x: 0, y: 0 } }),
		selectVoiceInfo: () => ({ clanId: 'clan-1' }),
		selectVoiceUserVolume: () => 100,
		selectWalletDetail: () => ({ balance: mockBalance }),
		toastActions: { addToast: (payload: unknown) => ({ type: 'toast/add', payload }) },
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		usersClanActions: {
			fetchClanUserById: (payload: unknown) => ({ type: 'usersClan/fetchClanUserById', payload })
		},
		voiceActions: {
			closeVoiceContextMenu: () => ({ type: 'voice/closeVoiceContextMenu' }),
			giveFlowers: (payload: unknown) => ({ type: 'meet/giveFlowers', payload })
		}
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/transport',
	() => ({
		useMezon: () => ({ mmnRef: { current: { scaleAmountToDecimals: (amount: number) => (BigInt(amount) * 1000000n).toString() } } })
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		EPermission: { manageChannel: 'manageChannel' },
		TypeMessage: { SendToken: 9 },
		compareBigInt: (a: string, b: string) => (BigInt(a || '0') < BigInt(b || '0') ? -1 : BigInt(a || '0') > BigInt(b || '0') ? 1 : 0),
		generateE2eId: (id: string) => id,
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0')
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelStreamMode: { STREAM_MODE_DM: 4 } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('../../../ButtonSwitchCustom/CopyButtonComponent', () => ({ __esModule: true, default: () => null }));
jest.mock('../Media/audioVolume', () => ({ USER_VOLUME_MAX: 200 }));

const dispatchedTypes = () => mockDispatch.mock.calls.map(([action]) => action.type);

const clickGiveFlowers = async () => {
	let renderer: TestRenderer | undefined;
	await act(async () => {
		renderer = create(<SfuVoiceContextMenu channelId="voice-1" onParticipantAction={async () => undefined} />);
	});
	const button = renderer?.root.findByProps({ 'data-e2e': 'clan_page.screen.voice_room.button.send_flower' });
	await act(async () => {
		await (button?.props.onClick as () => Promise<void>)();
	});
	renderer?.unmount();
};

describe('SfuVoiceContextMenu give flowers', () => {
	let consoleErrorSpy: ReturnType<typeof jest.spyOn>;

	beforeEach(() => {
		mockBalance = '100000000000';
		mockMember = { id: 'receiver-1', user: { id: 'receiver-1', username: 'bob', display_name: 'Bob', avatar_url: '' } };
		mockDispatch.mockReset();
		mockDispatch.mockImplementation((action: Action) => {
			if (action.type === 'token/sendToken') return { unwrap: mockSendTokenUnwrap };
			if (action.type === 'meet/giveFlowers') return { unwrap: () => Promise.resolve({}) };
			if (action.type === 'usersClan/fetchClanUserById') return { unwrap: mockFetchClanUserUnwrap };
			return action;
		});
		mockSendTokenUnwrap.mockReset();
		mockFetchClanUserUnwrap.mockReset();
		mockFetchClanUserUnwrap.mockResolvedValue(undefined);
		mockCreateDirectMessage.mockReset();
		mockCreateDirectMessage.mockResolvedValue({ channel_id: 'dm-1' });
		mockSendInviteMessage.mockReset();
		mockSendInviteMessage.mockResolvedValue(undefined);
		consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
	});

	afterEach(() => {
		consoleErrorSpy.mockRestore();
	});

	it('stops before the flower effect and the funds DM when the transfer fails', async () => {
		mockSendTokenUnwrap.mockRejectedValue(new Error('tx rejected'));

		await clickGiveFlowers();

		expect(dispatchedTypes()).toContain('token/sendToken');
		expect(dispatchedTypes()).not.toContain('meet/giveFlowers');
		expect(mockCreateDirectMessage).not.toHaveBeenCalled();
		expect(mockSendInviteMessage).not.toHaveBeenCalled();
		expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to send flower:', expect.any(Error));
	});

	it('sends the flower effect and the funds DM after the transfer succeeds', async () => {
		mockSendTokenUnwrap.mockResolvedValue({ ok: true });

		await clickGiveFlowers();

		expect(mockDispatch).toHaveBeenCalledWith({ type: 'meet/giveFlowers', payload: { receiver_id: 'receiver-1' } });
		expect(mockCreateDirectMessage).toHaveBeenCalledWith('receiver-1', 'Bob', 'bob', '');
		expect(mockSendInviteMessage).toHaveBeenCalledWith('Funds Transferred: 50000₫ | giveFlowers', 'dm-1', 4, 9);
	});

	it('does not transfer when the scaled amount exceeds the balance', async () => {
		mockBalance = '49999999999';

		await clickGiveFlowers();

		expect(dispatchedTypes()).not.toContain('token/sendToken');
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'toast/add', payload: { message: 'token:toast.error.exceedWallet', type: 'error' } });
	});

	it('catches and logs when sending the funds DM fails after the transfer', async () => {
		mockSendTokenUnwrap.mockResolvedValue({ ok: true });
		mockSendInviteMessage.mockRejectedValue(new Error('invite failed'));

		await clickGiveFlowers();

		expect(mockSendInviteMessage).toHaveBeenCalledWith('Funds Transferred: 50000₫ | giveFlowers', 'dm-1', 4, 9);
		expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to send flower:', expect.any(Error));
	});

	it('fetches missing receiver via fetchClanUserById before sending flowers when absent from local store', async () => {
		mockMember = undefined;
		mockSendTokenUnwrap.mockResolvedValue({ ok: true });
		mockFetchClanUserUnwrap.mockResolvedValue({
			member: { id: 'receiver-1', user: { id: 'receiver-1', username: 'remote_bob', display_name: 'Remote Bob', avatar_url: 'avt.png' } }
		});

		await clickGiveFlowers();

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchClanUserById',
			payload: { clanId: 'clan-1', userId: 'receiver-1' }
		});
		expect(mockCreateDirectMessage).toHaveBeenCalledWith('receiver-1', 'Remote Bob', 'remote_bob', 'avt.png');
		expect(mockSendInviteMessage).toHaveBeenCalledWith('Funds Transferred: 50000₫ | giveFlowers', 'dm-1', 4, 9);
	});
});
