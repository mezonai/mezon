/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import PanelChannel from './index';

type Thread = { id: string; parent_id: string; creator_id: string; active: number };
type State = { channel: Thread; memberChannels: Record<string, { ids: string[]; cache?: object }> };
let mockState: State;
let mockLeaveResult: unknown;
type Modal = () => { props: { title?: string; handleConfirm?: () => void } };
let mockModals: Modal[] = [];
const mockRemoveMember = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		toMembersPage: () => '',
		useAppNavigation: () => ({ toChannelPage: () => '' }),
		useMarkAsRead: () => ({ handleMarkAsReadChannel: () => undefined, statusMarkAsReadChannel: 'idle' }),
		usePermissionChecker: () => [false, false, false, false, false],
		useReference: () => ({ setOpenThreadMessageState: () => undefined })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => {
		const known: Record<string, unknown> = {
			__esModule: true,
			channelMembersActions: { remove: (payload: unknown) => mockRemoveMember(payload) },
			clansActions: {},
			getChannelMembersState: (state: State) => state,
			selectAllChannelsFavorite: () => [],
			selectChannelById: (state: State) => state.channel,
			selectCurrentUserId: () => 'me',
			selectMemberIdsByChannelId: (state: State, id: string) => state.memberChannels[id]?.ids,
			stickerSettingActions: { closeModalInChild: () => undefined },
			threadsActions: { leaveThread: () => Promise.resolve({ payload: mockLeaveResult }) },
			useAppDispatch: () => (action: unknown) => action,
			useAppSelector: (selector: (state: State) => unknown) => selector(mockState)
		};
		return new Proxy(known, { get: (target, key: string) => (key in target ? target[key] : () => undefined) });
	},
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ Menu: ({ children }: { children: ReactNode }) => <div>{children}</div> }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		EMuteState: {},
		ENotificationTypes: {},
		EOverriddenPermission: {},
		EPermission: {},
		ThreadStatus: { archived: 0, joined: 1, other: 2 },
		copyChannelLink: () => undefined
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelType: {}, NotificationType: {} }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-modal-hook', () => ({
	useModal: (modal: Modal) => {
		mockModals.push(modal);
		return [() => undefined, () => undefined];
	}
}));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: State) => unknown) => selector(mockState) }));
jest.mock('react-router-dom', () => ({ useNavigate: () => () => undefined }));
jest.mock('../ModalConfirm', () => () => null);
jest.mock('./GroupPanels', () => ({ children }: { children: ReactNode }) => <div>{children}</div>);
jest.mock('./ItemPanel', () => ({ children }: { children: ReactNode }) => <div>{children}</div>);
jest.mock('./usePanelPosition', () => ({ usePanelPosition: () => ({ current: null }) }));

const showsLeave = (thread: Partial<Thread>, members?: { ids: string[]; cache?: object }) => {
	mockState = {
		channel: { id: 't1', parent_id: 'c1', creator_id: 'owner', active: 1, ...thread },
		memberChannels: members ? { t1: members } : {}
	};
	const { container } = render(
		<PanelChannel
			coords={{ mouseX: 0, mouseY: 0, distanceToBottom: 0 }}
			channel={mockState.channel as never}
			onDeleteChannel={() => undefined}
			openSetting={() => undefined}
			setIsShowPanelChannel={() => undefined}
		/>
	);
	return container.textContent?.includes('menu.manageThreadMenu.leaveThread');
};

const confirmLeave = async () => {
	const props = mockModals.map((modal) => modal().props).find(({ title }) => title === 'modalConFirmLeaveThread.title');
	props?.handleConfirm?.();
	await new Promise((resolve) => setTimeout(resolve));
	return props;
};

afterEach(() => {
	cleanup();
	mockModals = [];
	mockRemoveMember.mockClear();
});

describe('Leave Thread in the thread menu', () => {
	it('trusts the loaded member list: after a reload the server sends active 1 to people who have not joined too', () => {
		expect(showsLeave({ active: 1 }, { ids: ['owner'], cache: {} })).toBe(false);
		expect(showsLeave({ active: 1 }, { ids: ['owner', 'me'], cache: {} })).toBe(true);
	});

	it('uses the thread status while the list is missing or only holds newly added members', () => {
		expect(showsLeave({ active: 1 })).toBe(true);
		expect(showsLeave({ active: 1 }, { ids: ['new'] })).toBe(true);
		expect(showsLeave({ active: 2 })).toBe(false);
	});

	it('shows it right after joining: the join drops the cache mark and the thread keeps the status it had in the thread list', () => {
		expect(showsLeave({ active: 2 }, { ids: ['owner', 'me'] })).toBe(true);
	});

	it('takes me out of the cached member list after leaving, so the button is gone when the thread is opened again', async () => {
		mockLeaveResult = 't1';
		showsLeave({ active: 1 }, { ids: ['owner', 'me'], cache: {} });
		await confirmLeave();
		expect(mockRemoveMember).toHaveBeenCalledWith({ channelId: 't1', userId: 'me' });
	});

	it('keeps me in the list when leaving fails', async () => {
		mockLeaveResult = new Error('denied');
		showsLeave({ active: 1 }, { ids: ['owner', 'me'], cache: {} });
		expect(await confirmLeave()).toBeDefined();
		expect(mockRemoveMember).not.toHaveBeenCalled();
	});

	it('never shows it to the creator', () => {
		expect(showsLeave({ creator_id: 'me' }, { ids: ['me'], cache: {} })).toBe(false);
	});
});
