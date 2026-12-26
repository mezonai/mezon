import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import ModalSendToken from './ModalSendToken';

type TestInstance = { type: unknown; props: Record<string, unknown> };
type TestRenderer = {
	root: {
		findAllByType: (type: unknown) => TestInstance[];
		findByType: (type: unknown) => TestInstance;
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockScaleAmountToDecimals = jest.fn((amount: number) => (BigInt(amount) * 1000000n).toString());
let mockBalance = '5000000';
let mockFriends: unknown[] = [];
let mockSearch: unknown[] = [];

jest.mock(
	'@mezon/store',
	() => ({
		selectAllCtrlK: () => mockSearch,
		selectAllFriends: () => mockFriends,
		selectWalletDetail: () => ({ balance: mockBalance }),
		useAppDispatch: () => () => undefined,
		userChannelsActions: { fetchSearchCtrlK: () => ({ type: 'ctrlK/search' }) }
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ useMezon: () => ({ mmnRef: { current: { scaleAmountToDecimals: mockScaleAmountToDecimals } } }) }), {
	virtual: true
});
jest.mock(
	'@mezon/ui',
	() => ({
		ButtonLoading: function ButtonLoading() {
			return null;
		},
		Input: () => null,
		MezonIcon: () => null,
		MzIcons20: {}
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		compareBigInt: (a: string, b: string) => (BigInt(a || '0') < BigInt(b || '0') ? -1 : BigInt(a || '0') > BigInt(b || '0') ? 1 : 0),
		createImgproxyUrl: (url: string) => url,
		formatNumber: (amount: number) => String(amount),
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);
jest.mock('rc-dropdown', () => ({ __esModule: true, default: ({ overlay }: { overlay: ReactElement }) => overlay }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('use-debounce', () => ({ useDebouncedCallback: (callback: unknown) => callback }));
jest.mock('../../../components', () => ({
	AvatarImage: () => null,
	ModalLayout: ({ children }: { children: ReactElement }) => children
}));
jest.mock('../../ProfileBadges', () => ({ ProNameBadge: () => null, UserAvatarFrame: () => null }));

const { ButtonLoading } = jest.requireMock<{ ButtonLoading: () => null }>('@mezon/ui');

const renderModal = (token: number) => {
	const handleSaveSendToken = jest.fn();
	let renderer: TestRenderer | undefined;
	act(() => {
		renderer = create(
			<ModalSendToken
				onClose={jest.fn()}
				token={token}
				setToken={jest.fn()}
				setSelectedUserId={jest.fn()}
				handleSaveSendToken={handleSaveSendToken}
				setNote={jest.fn()}
				error={null}
				userSearchError={null}
				userId="sender-1"
				selectedUserId="receiver-1"
				note=""
				sendTokenInputsState={{ isSendTokenInputDisabled: false, isUserSelectionDisabled: false }}
				infoSendToken={null}
				isButtonDisabled={false}
			/>
		);
	});
	const view = renderer as TestRenderer;
	const sendButton = view.root.findByType(ButtonLoading);
	const hasBalanceError = view.root.findAllByType('p').some((p) => p.props.children === 'errors.exceedWalletBalance');
	const clickSend = () => (sendButton.props.onClick as () => void)();
	return { view, sendButton, hasBalanceError, clickSend, handleSaveSendToken };
};

describe('ModalSendToken balance and amount checks', () => {
	beforeEach(() => {
		mockBalance = '5000000';
		mockScaleAmountToDecimals.mockClear();
	});

	it('compares the amount scaled to wallet units against the balance', () => {
		const withinBalance = renderModal(5);
		expect(withinBalance.hasBalanceError).toBe(false);
		expect(withinBalance.sendButton.props.disabled).toBe(false);
		withinBalance.clickSend();
		expect(withinBalance.handleSaveSendToken).toHaveBeenCalledTimes(1);
		withinBalance.view.unmount();

		const overBalance = renderModal(6);
		expect(overBalance.hasBalanceError).toBe(true);
		expect(overBalance.sendButton.props.disabled).toBe(true);
		overBalance.clickSend();
		expect(overBalance.handleSaveSendToken).not.toHaveBeenCalled();
		overBalance.view.unmount();
	});

	it('keeps precision for balances above Number.MAX_SAFE_INTEGER', () => {
		mockBalance = '9007199254739999999';

		const modal = renderModal(9007199254740);

		expect(modal.hasBalanceError).toBe(true);
		expect(modal.sendButton.props.disabled).toBe(true);
		modal.view.unmount();
	});

	it.each([NaN, 1.5, 0, -1, Number.MAX_SAFE_INTEGER + 2])('disables sending without scaling an invalid amount %p', (token) => {
		const modal = renderModal(token);

		expect(mockScaleAmountToDecimals).not.toHaveBeenCalled();
		expect(modal.hasBalanceError).toBe(false);
		expect(modal.sendButton.props.disabled).toBe(true);
		modal.clickSend();
		expect(modal.handleSaveSendToken).not.toHaveBeenCalled();
		modal.view.unmount();
	});
});

it('names a person who is hidden in the friend list the way the search does', () => {
	mockFriends = [{ id: 'bob-id', state: 1, user: { id: 'bob-id', username: '', display_name: 'Hidden user' } }];
	mockSearch = [{ idDM: 'bob-id', subText: 'bob.tran', displayName: 'Bob Tran' }];
	const { view } = renderModal(5);

	expect(view.root.findAllByType('span').map((span) => span.props.children)).toContain('bob.tran');
	view.unmount();
	mockFriends = [];
	mockSearch = [];
});
