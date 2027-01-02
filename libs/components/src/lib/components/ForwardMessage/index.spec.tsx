/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ForwardMessageModal from './index';

let mockModeResponsive = 1;
let mockCurrentClanId = 'clan-1';
let mockClanEntities: Record<string, unknown> = {};
let mockRemoteUsers: Array<Record<string, unknown>> = [];
let mockAttachments: Array<{ filetype: string; url: string; thumbnail?: string }> = [];
let mockSignaturePending = false;
let mockPresignFinish: string[] | undefined;
const mockImgproxyUrl = jest.fn<(url: string, options?: object) => string>();
const mockUseRemoteClanMembers = jest.fn();
const mockUseEnsureVisibleClanMembers = jest.fn();
const mockListSearchForward = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		...jest.requireActual<object>('../../../../../core/src/lib/chat/hooks/useCdnSignature'),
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
		cdnSignatureActions: { fetchCdnSignature: jest.fn() },
		selectCdnSignatureEntry: (_state: unknown, channelId: string) =>
			mockSignaturePending ? undefined : { signature: `sig=${channelId}`, cache: { expiresAt: Infinity } },
		selectIsCdnSignaturePending: () => mockSignaturePending,
		channelsActions: { openCreateNewModalChannel: jest.fn() },
		getIsFowardAll: () => false,
		getSelectedMessage: () => ({
			id: 'm-1',
			channel_id: '101',
			content: { t: 'hello', presign_finish: mockPresignFinish },
			attachments: mockAttachments
		}),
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
	() => {
		const { isMezonCdnUrl } = jest.requireActual<{ isMezonCdnUrl: (url?: string) => boolean }>(
			'../../../../../utils/src/lib/utils/urlSanitization'
		);
		return {
			...jest.requireActual<object>('../../../../../utils/src/lib/constant'),
			...jest.requireActual<object>('../../../../../utils/src/lib/utils/cdnSignature'),
			...jest.requireActual<object>('../../../../../utils/src/lib/utils/presignFinish'),
			MAX_FORWARD_MESSAGE_LENGTH: 2000,
			ModeResponsive: { MODE_CLAN: 1, MODE_DM: 2 },
			TypeSearch: { Dm_Type: 1, Channel_Type: 2 },
			addAttributesSearchList: (data: Array<Record<string, unknown>>) =>
				data.map((item) => ({ ...item, prioritizeName: item.clanNick || item.displayName || item.name })),
			createImgproxyUrl: (url: string, options?: object) => {
				mockImgproxyUrl(url, options);
				return url && isMezonCdnUrl(url) ? `proxy:${url}` : url;
			},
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
			isRealClanId: (id?: string) => Boolean(id && id !== '0'),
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
		};
	},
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
	useRemoteClanMembers: (q: string) => {
		mockUseRemoteClanMembers(q);
		return { users: q ? mockRemoteUsers : [], pending: false, saveSelectedUsers: jest.fn() };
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

describe('ForwardMessageModal attachment previews', () => {
	const cdnOrigin = process.env.NX_MEZON_CDN_URL || 'https://cdn.mezon.ai';

	afterEach(() => {
		cleanup();
		mockAttachments = [];
		mockSignaturePending = false;
		mockPresignFinish = undefined;
		mockImgproxyUrl.mockClear();
	});

	it('waits for the CDN signature before proxying a web image preview (including .heic)', () => {
		const url = `${cdnOrigin}/legacy/photo.heic`;
		mockAttachments = [{ filetype: 'image', url }];
		mockSignaturePending = true;
		const { container, rerender } = render(<ForwardMessageModal />);
		expect(container.querySelector('img, video')).toBeNull();
		expect(mockImgproxyUrl).not.toHaveBeenCalled();

		mockSignaturePending = false;
		rerender(<ForwardMessageModal />);
		expect(container.querySelector('img')?.getAttribute('src')).toBe(`proxy:${url}?sig=101`);
		expect(mockImgproxyUrl).toHaveBeenCalledWith(`${url}?sig=101`, { width: 160, height: 160, resizeType: 'fill' });
		expect(mockAttachments[0].url).toBe(url);
	});

	it('previews a video via its signed and proxied thumbnail rather than the original video URL', () => {
		const url = `${cdnOrigin}/000000000000002a/2120_clip.mp4`;
		const thumbnail = `${cdnOrigin}/000000000000002a/2121_clip_thumb.jpg`;
		mockAttachments = [{ filetype: 'video', url, thumbnail }];
		mockPresignFinish = ['2120_clip'];
		mockSignaturePending = true;
		const { container, rerender } = render(<ForwardMessageModal />);
		expect(container.querySelector('img, video')).toBeNull();

		mockSignaturePending = false;
		rerender(<ForwardMessageModal />);
		expect(container.querySelector('video')).toBeNull();
		expect(container.querySelector('img')?.getAttribute('src')).toBe(`proxy:${thumbnail}?sig=42`);
		expect(mockImgproxyUrl).toHaveBeenCalledWith(`${thumbnail}?sig=42`, { width: 160, height: 160, resizeType: 'fill' });
	});

	it('keeps image and video previews hidden while the upload is pending even with a cached signature', () => {
		mockAttachments = [
			{
				filetype: 'video',
				url: `${cdnOrigin}/000000000000002a/2120_clip.mp4`,
				thumbnail: `${cdnOrigin}/000000000000002a/2121_clip_thumb.jpg`
			}
		];
		mockPresignFinish = [];
		const { container } = render(<ForwardMessageModal />);
		expect(container.querySelector('img, video')).toBeNull();
		expect(mockImgproxyUrl).not.toHaveBeenCalled();
	});

	it('does not request the original video URL when a video has no thumbnail', () => {
		mockAttachments = [{ filetype: 'video/mp4', url: `${cdnOrigin}/000000000000002a/clip.mp4` }];
		const { container } = render(<ForwardMessageModal />);
		expect(container.querySelector('img, video')).toBeNull();
	});

	it('leaves a public video thumbnail URL unchanged', () => {
		const thumbnail = 'https://example.org/poster.jpg';
		mockAttachments = [{ filetype: 'video/mp4', url: 'https://example.org/clip.mp4', thumbnail }];
		const { container } = render(<ForwardMessageModal />);
		expect(container.querySelector('video')).toBeNull();
		expect(container.querySelector('img')?.getAttribute('src')).toBe(thumbnail);
	});
});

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
		expect(mockUseRemoteClanMembers).toHaveBeenLastCalledWith('Remote Clan Nick');
		expect(mockUseEnsureVisibleClanMembers).toHaveBeenLastCalledWith('clan-1', []);
		expect(screen.queryByTestId('row-u-outsider')).toBeNull();

		fireEvent.change(input, { target: { value: 'Friend Clan Nick' } });
		expect(mockUseRemoteClanMembers).toHaveBeenLastCalledWith('Friend Clan Nick');

		fireEvent.change(input, { target: { value: '#general' } });
		expect(mockUseRemoteClanMembers).toHaveBeenLastCalledWith('');

		cleanup();
		mockModeResponsive = 2;
		mockCurrentClanId = '0';
		mockUseRemoteClanMembers.mockClear();
		mockUseEnsureVisibleClanMembers.mockClear();

		render(<ForwardMessageModal />);
		expect(mockUseEnsureVisibleClanMembers).toHaveBeenLastCalledWith('', []);
		expect(mockUseRemoteClanMembers).toHaveBeenLastCalledWith('');
	});
});
