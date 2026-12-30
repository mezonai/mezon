import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import FooterProfile from './index';

type TestRenderer = { unmount: () => void };
type Action = { type: string; payload?: unknown };
type SendTokenModalProps = {
	token: number;
	error: string | null;
	handleSaveSendToken: (id?: string, username?: string, avatar?: string, display_name?: string) => Promise<void>;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => Promise<void> | void) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn<(action: Action) => unknown>();
const mockSendTokenUnwrap = jest.fn<() => Promise<unknown>>();
const mockCreateDirectMessage = jest.fn<(...args: unknown[]) => Promise<{ channel_id?: string } | undefined>>();
const mockSendInviteMessage = jest.fn<(...args: unknown[]) => Promise<void>>();
const mockScaleAmountToDecimals = jest.fn((amount: number) => (BigInt(amount) * 1000000n).toString());
const mockModalRenders: Array<() => ReactElement> = [];

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userId: 'sender-1', userProfile: { user: { username: 'alice' } } }),
		useDirect: () => ({ createDirectMessageWithUser: mockCreateDirectMessage }),
		useSendInviteMessage: () => ({ sendInviteMessage: mockSendInviteMessage }),
		useSettingFooter: () => ({ setIsShowSettingFooterStatus: () => undefined, setIsUserProfile: () => undefined })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		TOKEN_FAILED_STATUS: 'FAILED',
		TOKEN_SUCCESS_STATUS: 'SUCCESS',
		authActions: { checkFormatSession: () => ({ type: 'auth/checkFormatSession' }) },
		giveCoffeeActions: {
			sendToken: (payload: unknown) => ({ type: 'token/sendToken', payload }),
			setInfoSendToken: (payload: unknown) => ({ type: 'giveCoffee/setInfoSendToken', payload }),
			setSendTokenEvent: (payload: unknown) => ({ type: 'giveCoffee/setSendTokenEvent', payload }),
			setShowModalSendToken: (payload: unknown) => ({ type: 'giveCoffee/setShowModalSendToken', payload })
		},
		selectAccountCustomStatus: () => undefined,
		selectInfoSendToken: () => null,
		selectIsInCall: () => false,
		selectIsJoin: () => false,
		selectIsLiveActive: () => false,
		selectIsProUser: () => false,
		selectNameBadge: () => '',
		selectMemberCustomStatusById: () => undefined,
		selectShowModalCustomStatus: () => false,
		selectShowModalSendToken: () => false,
		selectStatusMenu: () => true,
		selectUserDecorationFrame: () => undefined,
		selectVoiceJoined: () => false,
		selectWalletDetail: () => ({ balance: '5000000000' }),
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		userClanProfileActions: { setShowModalCustomStatus: (payload: unknown) => ({ type: 'clanProfile/setShowModalCustomStatus', payload }) }
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ useMezon: () => ({ mmnRef: { current: { scaleAmountToDecimals: mockScaleAmountToDecimals } } }) }), {
	virtual: true
});
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		CURRENCY: { SYMBOL: 'đồng' },
		ESummaryInfo: { CALL: 'call', STREAM: 'stream' },
		EUserStatus: { ONLINE: 'online', IDLE: 'idle', DO_NOT_DISTURB: 'dnd', INVISIBLE: 'invisible' },
		ONE_MINUTE_MS: 60000,
		TypeMessage: { SendToken: 9 },
		compareBigInt: (a: string, b: string) => (BigInt(a || '0') < BigInt(b || '0') ? -1 : BigInt(a || '0') > BigInt(b || '0') ? 1 : 0),
		createImgproxyUrl: (url: string) => url,
		formatBalanceToString: (balance?: string) => balance ?? '0',
		formatMoney: (amount: number) => String(amount),
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelStreamMode: { STREAM_MODE_DM: 4 } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-modal-hook', () => ({
	useModal: (render: () => ReactElement) => {
		mockModalRenders.push(render);
		return [() => undefined, () => undefined];
	}
}));
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../MemberProfile', () => ({ UserStatusIconDM: () => null }));
jest.mock('../MezonSfuVoiceChannel', () => ({ SfuVoiceInfo: () => null }));
jest.mock('../MezonSfuVoiceChannel/NoiseSuppressionStatus', () => ({ NoiseSuppressionStatus: () => null }));
jest.mock('../ModalUserProfile/StatusProfile/ModalCustomStatus', () => ({ __esModule: true, default: () => null }));
jest.mock('../ModalUserProfile/StatusProfile/ModalSendToken', () => ({
	__esModule: true,
	default: function ModalSendToken() {
		return null;
	}
}));
jest.mock('../StreamInfo', () => ({ __esModule: true, default: () => null }));
jest.mock('../StreamPlayer', () => ({ LiveInfo: () => null }));
jest.mock('../TransactionHistory', () => ({ __esModule: true, default: () => null }));
jest.mock('./ModalFooterProfile', () => ({ __esModule: true, default: () => null }));

const { default: ModalSendTokenMock } = jest.requireMock<{ default: () => null }>('../ModalUserProfile/StatusProfile/ModalSendToken');
const globalWithWindow = globalThis as unknown as { window?: { location: { search: string } } };

const latestSendTokenModalProps = () => {
	for (let i = mockModalRenders.length - 1; i >= 0; i--) {
		const element = mockModalRenders[i]();
		if (element.type === ModalSendTokenMock) return element.props as SendTokenModalProps;
	}
	throw new Error('ModalSendToken was not rendered');
};

const renderFromUrl = async (search: string) => {
	globalWithWindow.window = { location: { search } };
	let renderer: TestRenderer | undefined;
	await act(async () => {
		renderer = create(<FooterProfile name="Alice" avatar="" userId="sender-1" isDM={false} username="alice" />);
	});
	return renderer as TestRenderer;
};

const saveSendToken = async () => {
	await act(async () => {
		await latestSendTokenModalProps().handleSaveSendToken('receiver-1', 'bob', '', 'Bob');
	});
};

const sendTokenEventStatuses = () =>
	mockDispatch.mock.calls
		.map(([action]) => action)
		.filter((action) => action.type === 'giveCoffee/setSendTokenEvent')
		.map((action) => (action.payload as { status: string }).status);

describe('FooterProfile send token', () => {
	let consoleErrorSpy: ReturnType<typeof jest.spyOn>;

	beforeEach(() => {
		mockModalRenders.length = 0;
		mockDispatch.mockReset();
		mockDispatch.mockImplementation((action: Action) => (action.type === 'token/sendToken' ? { unwrap: mockSendTokenUnwrap } : action));
		mockSendTokenUnwrap.mockReset();
		mockSendTokenUnwrap.mockResolvedValue({ ok: true });
		mockCreateDirectMessage.mockReset();
		mockCreateDirectMessage.mockResolvedValue({ channel_id: 'dm-1' });
		mockSendInviteMessage.mockReset();
		mockSendInviteMessage.mockResolvedValue(undefined);
		mockScaleAmountToDecimals.mockClear();
		consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
	});

	afterEach(() => {
		consoleErrorSpy.mockRestore();
		delete globalWithWindow.window;
	});

	it.each(['NaN', '1.5', '9007199254740993'])('rejects the URL token %p before scaling it', async (token) => {
		const renderer = await renderFromUrl(`?openPopup=true&token=${token}&userId=receiver-1`);

		await saveSendToken();

		expect(mockScaleAmountToDecimals).not.toHaveBeenCalled();
		expect(mockDispatch.mock.calls.map(([action]) => action.type)).not.toContain('token/sendToken');
		expect(latestSendTokenModalProps().error).toBe('token:toast.error.amountMustThanZero');
		renderer.unmount();
	});

	it('keeps the success status when the notification DM fails after the transfer', async () => {
		mockCreateDirectMessage.mockRejectedValue(new Error('dm failed'));
		const renderer = await renderFromUrl('?openPopup=true&token=10&userId=receiver-1');

		await saveSendToken();

		expect(mockScaleAmountToDecimals).toHaveBeenCalledWith(10);
		expect(sendTokenEventStatuses()).toEqual(['SUCCESS']);
		expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to send token notification:', expect.any(Error));
		renderer.unmount();
	});

	it('reports failure and skips the DM when the transfer fails', async () => {
		mockSendTokenUnwrap.mockRejectedValue(new Error('tx rejected'));
		const renderer = await renderFromUrl('?openPopup=true&token=10&userId=receiver-1');

		await saveSendToken();

		expect(sendTokenEventStatuses()).toEqual(['FAILED']);
		expect(mockCreateDirectMessage).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('sends the funds DM after a successful transfer', async () => {
		const renderer = await renderFromUrl('?openPopup=true&token=10&userId=receiver-1');

		await saveSendToken();

		expect(sendTokenEventStatuses()).toEqual(['SUCCESS']);
		expect(mockCreateDirectMessage).toHaveBeenCalledWith('receiver-1', 'Bob', 'bob', '');
		expect(mockSendInviteMessage).toHaveBeenCalledWith('Funds Transferred: 10₫ | Transfer funds', 'dm-1', 4, 9);
		renderer.unmount();
	});
});
