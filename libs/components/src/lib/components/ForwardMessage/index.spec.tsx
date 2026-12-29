/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ForwardMessageModal from './index';

let mockModeResponsive = 1;
let mockCurrentClanId = 'clan-1';
let mockClanEntities: Record<string, unknown> = {};
let mockRemoteUsers: Array<Record<string, unknown>> = [];
const mockUseRemoteClanMembers = jest.fn();
const mockUseEnsureVisibleClanMembers = jest.fn();
const mockListSearchForward = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userProfile: { user: { id: 'me' } } }),
		useDirect: () => ({ createDirectMessageWithUser: jest.fn() }),
		useForwardChannelSearch: () => ({ channels: [], pending: false }),
		useSendForwardMessage: () => ({ sendForwardMessage: jest.fn() })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		EStateFriend: { FRIEND: 0, BLOCK: 3 },
		channelsActions: { openCreateNewModalChannel: jest.fn() },
		getIsFowardAll: () => false,
		getSelectedMessage: () => ({ id: 'm-1', channel_id: 'ch-source', content: { t: 'hello' } }),
		getStore: () => ({ getState: () => ({ messages: { channelMessages: {} } }) }),
		selectAllChannelMembers: () => [],
		selectAllChannelsByUser: () => [{ id: 'ch-1', channel_label: 'general', type: 1, clan_id: 'clan-1' }],
		selectAllDirectMessages: () => [
			{ id: 'dm-1', user_ids: ['u-dm'], usernames: ['dm.user'], channel_label: 'DM Display', avatars: ['old-dm.png'], type: 3 },
			{ id: 'dm-2', user_ids: ['u-remote'], usernames: ['remote.user'], channel_label: 'Remote Display', avatars: ['old-r.png'], type: 3 },
			{ id: 'grp-1', channel_id: 'grp-1', channel_label: 'Team Group', type: 2 }
		],
		selectAllFriends: () => [
			{ id: 'u-friend', state: 0, user: { id: 'u-friend', username: 'friend.user', display_name: 'Friend Display', avatar_url: 'old-f.png' } }
		],
		selectAllUserClans: () => [],
		selectClanMemberPointEntities: () => mockClanEntities,
		selectClansEntities: () => ({ 'clan-1': { id: 'clan-1' } }),
		selectCurrentChannel: () => ({ clan_id: mockCurrentClanId }),
		selectCurrentChannelId: () => 'ch-source',
		selectCurrentClanId: () => mockCurrentClanId,
		selectDmGroupCurrentId: () => 'dm-1',
		selectLoadingStatus: () => 'idle',
		selectMessageByMessageId: () => undefined,
		selectModeResponsive: () => mockModeResponsive,
		selectRecentChannels: () => [{ channelId: 'dm-1' }, { channelId: 'grp-1' }, { channelId: 'dm-2' }, { channelId: 'ch-1' }],
		toggleIsShowPopupForwardFalse: jest.fn(),
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {}, MzIcons20: {}, MzIcons32: {}, SpinningIcon: () => null }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		MAX_FORWARD_MESSAGE_LENGTH: 2000,
		ModeResponsive: { MODE_CLAN: 1, MODE_DM: 2 },
		TypeSearch: { Dm_Type: 1, Channel_Type: 2 },
		addAttributesSearchList: (data: Array<Record<string, unknown>>) =>
			data.map((item) => ({ ...item, prioritizeName: item.clanNick || item.displayName || item.name })),
		filterListByName: (list: Array<Record<string, unknown>>, q: string) =>
			!q.trim()
				? list
				: list.filter((i) =>
						[i.prioritizeName, i.name, i.displayName].some((v) =>
							String(v || '')
								.toLowerCase()
								.includes(q.toLowerCase())
						)
					),
		forwardableServerChannels: () => [],
		generateE2eId: (p: string) => p.replace(/\./g, '-'),
		getAvatarForPrioritize: (clanAv?: string, userAv?: string) => clanAv || userAv || '',
		isAttachmentPresignPendingForMessage: () => false,
		isFileAttachment: () => false,
		isImageFileType: () => false,
		isRealClanId: (id?: string) => Boolean(id && id !== '0'),
		isVideoFileType: () => false,
		normalizeString: (s: string) => s,
		pickRecentSuggestions: (
			recent: string[],
			items: Array<Record<string, unknown>>,
			getId: (i: Record<string, unknown>) => string | undefined,
			fallback: Array<Record<string, unknown>>
		) => {
			const out: Array<Record<string, unknown>> = [];
			const seen = new Set<string>();
			for (const id of recent) {
				const found = items.find((i) => getId(i) === id);
				if (found && !seen.has(id)) {
					seen.add(id);
					out.push(found);
				}
			}
			for (const item of fallback) {
				const id = getId(item);
				if (id && !seen.has(id)) {
					seen.add(id);
					out.push(item);
				}
			}
			return out;
		},
		removeDuplicatesById: (list: Array<Record<string, unknown>>) => list
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4, STREAM_MODE_THREAD: 6 },
	ChannelType: { CHANNEL_TYPE_CHANNEL: 1, CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3, CHANNEL_TYPE_THREAD: 7 }
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('../../components', () => ({ ModalLayout: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
jest.mock('../MessageWithUser/MessageContent', () => ({ __esModule: true, default: () => null }));
jest.mock('../../hooks/useEnsureVisibleClanMembers', () => ({
	useEnsureVisibleClanMembers: (...args: unknown[]) => {
		mockUseEnsureVisibleClanMembers(...args);
		return { listRef: { current: null }, onScroll: jest.fn() };
	}
}));
jest.mock('../ChannelSetting/Component/useRemoteClanMembers', () => ({
	clanUserFromMentionUser: (u: Record<string, unknown>) => ({
		id: u.id,
		clan_nick: u.clan_nick,
		clan_avatar: u.clan_avatar,
		user: { id: u.id, username: u.username, display_name: u.display_name, avatar_url: u.avatar_url }
	}),
	useRemoteClanMembers: (q: string, options?: { hasLocalMatch?: boolean }) => {
		mockUseRemoteClanMembers(q, options);
		return { users: q && !options?.hasLocalMatch ? mockRemoteUsers : [], pending: false, saveSelectedUsers: jest.fn() };
	}
}));
jest.mock('./ListSearchForwardMessage', () => ({
	__esModule: true,
	default: (props: { listSearch: Array<Record<string, unknown>>; searchText: string }) => {
		mockListSearchForward(props);
		return (
			<div>
				{props.listSearch.map((item) => (
					<div key={String(item.idDM || item.id)} data-testid={`row-${item.id}`}>
						{String(item.prioritizeName)}|{String(item.avatarUser || '')}
					</div>
				))}
			</div>
		);
	}
}));

describe('ForwardMessageModal member completion and lookups', () => {
	beforeEach(() => {
		mockModeResponsive = 1;
		mockCurrentClanId = 'clan-1';
		mockClanEntities = {
			'u-dm': {
				id: 'u-dm',
				clan_nick: 'DM Clan Nick',
				clan_avatar: 'clan-dm.png',
				user: { id: 'u-dm', username: 'dm.user', display_name: 'DM Display' }
			},
			'u-friend': {
				id: 'u-friend',
				clan_nick: 'Friend Clan Nick',
				clan_avatar: 'clan-friend.png',
				user: { id: 'u-friend', username: 'friend.user', display_name: 'Friend Display' }
			}
		};
		mockRemoteUsers = [
			{ id: 'u-remote', username: 'remote.user', display_name: 'Remote Display', clan_nick: 'Remote Clan Nick', clan_avatar: 'remote-av.png' },
			{ id: 'u-outsider', username: 'outsider', display_name: 'Outsider', clan_nick: 'Outsider Nick' }
		];
		mockUseRemoteClanMembers.mockClear();
		mockUseEnsureVisibleClanMembers.mockClear();
		mockListSearchForward.mockClear();
	});

	afterEach(() => {
		cleanup();
	});

	it('completes DM and friend rows from looked-up clan members, looks up visible ids before typing, skips # and DM mode, and adds no outsider rows', () => {
		const view = render(<ForwardMessageModal />);

		expect(screen.getByTestId('row-u-dm').textContent).toBe('DM Clan Nick|clan-dm.png');
		expect(screen.getByTestId('row-u-friend').textContent).toBe('Friend Clan Nick|clan-friend.png');
		expect(screen.queryByTestId('row-u-outsider')).toBeNull();
		expect(mockUseEnsureVisibleClanMembers).toHaveBeenLastCalledWith('clan-1', ['u-dm', undefined, 'u-remote', undefined, 'u-friend']);

		const initialIds = (mockListSearchForward.mock.calls.at(-1)?.[0] as { listSearch: Array<{ id: string }> }).listSearch.map((i) => i.id);
		mockClanEntities = {
			...mockClanEntities,
			'u-remote': { id: 'u-remote', clan_nick: 'AAA First Alpha', clan_avatar: 'r.png', user: { id: 'u-remote', username: 'remote.user' } }
		};
		view.rerender(<ForwardMessageModal />);
		const afterIds = (mockListSearchForward.mock.calls.at(-1)?.[0] as { listSearch: Array<{ id: string }> }).listSearch.map((i) => i.id);
		expect(afterIds).toEqual(initialIds);

		const input = screen.getByPlaceholderText('modal.searchPlaceholder');
		fireEvent.change(input, { target: { value: 'Remote Clan Nick' } });
		expect(mockUseRemoteClanMembers).toHaveBeenLastCalledWith('Remote Clan Nick', { hasLocalMatch: false });
		expect(mockUseEnsureVisibleClanMembers).toHaveBeenLastCalledWith('clan-1', []);
		expect(screen.queryByTestId('row-u-outsider')).toBeNull();

		fireEvent.change(input, { target: { value: 'Friend Clan Nick' } });
		expect(mockUseRemoteClanMembers).toHaveBeenLastCalledWith('Friend Clan Nick', { hasLocalMatch: true });

		fireEvent.change(input, { target: { value: '#general' } });
		expect(mockUseRemoteClanMembers).toHaveBeenLastCalledWith('', { hasLocalMatch: false });

		cleanup();
		mockModeResponsive = 2;
		mockCurrentClanId = '0';
		mockUseRemoteClanMembers.mockClear();
		mockUseEnsureVisibleClanMembers.mockClear();

		render(<ForwardMessageModal />);
		expect(mockUseEnsureVisibleClanMembers).toHaveBeenLastCalledWith('', []);
		expect(mockUseRemoteClanMembers).toHaveBeenLastCalledWith('', { hasLocalMatch: false });
	});
});
