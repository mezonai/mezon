/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import PanelChannel from './index';

type Thread = { id: string; parent_id: string; creator_id: string; active: number };
type State = { channel: Thread; memberChannels: Record<string, { ids: string[]; cache?: object }> };
let mockState: State;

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
			getChannelMembersState: (state: State) => state,
			selectAllChannelsFavorite: () => [],
			selectChannelById: (state: State) => state.channel,
			selectCurrentUserId: () => 'me',
			selectMemberIdsByChannelId: (state: State, id: string) => state.memberChannels[id]?.ids,
			useAppDispatch: () => () => undefined,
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
jest.mock('react-modal-hook', () => ({ useModal: () => [() => undefined, () => undefined] }));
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

afterEach(cleanup);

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

	it('never shows it to the creator', () => {
		expect(showsLeave({ creator_id: 'me' }, { ids: ['me'], cache: {} })).toBe(false);
	});
});
