/** @jest-environment jsdom */
import { render } from '@testing-library/react';
import { ChannelType, WebrtcSignalingType } from 'mezon-js';
import { StrictMode } from 'react';
import { ChatContextProvider } from './ChatContext';

const mockDispatch = jest.fn();
const mockStoreDispatch = jest.fn(async (..._args: unknown[]) => undefined);
const mockNavigate = jest.fn();
const mockNotify = jest.fn();
const mockSessionRef = { current: { token: 'session' } };
const mockClientRef: { current: Record<string, (...args: unknown[]) => unknown> } = { current: {} };
let mockUserId: string;
const mockSetOnScreenResolver = jest.fn();
const mockView: Record<string, unknown> = {};
let mockDirectMessages: Array<{ id: string; type: number; user_ids: string[] }> = [];
let mockMembersById: Record<
	string,
	{ id?: string; clan_nick?: string; clan_avatar?: string; user?: { display_name?: string; username?: string; avatar_url?: string } }
> = {};
let mockProfileCacheById: typeof mockMembersById = {};

jest.mock('../../auth/hooks/useAuth', () => ({ useAuth: () => ({ userId: mockUserId }) }));
jest.mock('../hooks/useCustomNavigate', () => ({ useCustomNavigate: () => mockNavigate }));
jest.mock('../hooks/useWebRTCCall', () => ({ readSignalSessionId: jest.fn(), isKnownPeerSession: jest.fn(), rememberPeerSession: jest.fn() }));
jest.mock('../utils/showBrowserNotification', () => ({ showBrowserNotification: (...args: unknown[]) => mockNotify(...args) }));
jest.mock('react-i18next', () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }) };
});
jest.mock('@mezon/logger', () => ({}), { virtual: true });
jest.mock(
	'@mezon/transport',
	() => ({
		useMezon: () => ({ clientRef: mockClientRef, sessionRef: mockSessionRef }),
		WINDOW_EVENTS: {
			mezonReconnectWaveReset: 'mezon:reconnect-wave-reset',
			mezonSocketReconnect: 'mezon:socket-reconnect'
		}
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../../utils/src/lib/utils/clanChannel'),
	useLastCallback: jest.requireActual('../../../../../utils/src/lib/hooks/useLastCallback').default,
	AMOUNT_TOKEN: { TEN_TOKENS: 10 },
	TOKEN_TO_AMOUNT: { ONE_THOUNSAND: 1000 },
	EMuteState: { UN_MUTE: 0 },
	EEventAction: { CREATED: 1, UPDATE: 2, DELETE: 3 },
	ChannelStatusEnum: { isPrivate: 1 },
	notificationService: { setOnScreenResolver: (...args: unknown[]) => mockSetOnScreenResolver(...args) }
}));
jest.mock('@mezon/store', () => mockStoreModule(), { virtual: true });

function mockStoreModule() {
	const store = { getState: () => ({}), dispatch: (...args: unknown[]) => mockStoreDispatch(...args) };
	const actions = (group: string, ...names: string[]) =>
		Object.fromEntries(names.map((name) => [name, (payload: unknown) => ({ type: `${group}/${name}`, payload })]));
	return {
		useAppDispatch: () => mockDispatch,
		getStore: () => store,
		getStoreAsync: async () => store,
		socketState: { status: 'connected', subscribe: () => () => undefined },
		selectCurrentClanId: () => '10',
		selectCurrentChannelId: () => 'thread',
		selectCurrentChannel: () => ({ parent_id: 'parent' }),
		selectChannelById: () => ({ channel_private: 0, type: mockView.type }),
		selectChannelByIdAndClanId: () => ({ channel_private: 0 }),
		selectCategoryEntityStateByClanId: (_state: unknown, clanId: string) =>
			clanId === '20' ? { entities: { '2': { category_name: 'Second' }, '4': { category_name: '' } } } : undefined,
		selectChannelsByClanId: () => [],
		selectClanMemberPointEntities: () => ({ ...mockProfileCacheById, ...mockMembersById }),
		selectEntitesUserClans: () => mockMembersById,
		selectMemberByIdAndClanId: (_state: unknown, _clanId: string, userId: string) =>
			mockMembersById[userId] ?? mockProfileCacheById[userId] ?? null,
		selectAllDirectMessages: () => mockDirectMessages,
		selectDmMetaEntities: () => ({}),
		selectChannelMetaEntities: () => ({}),
		selectDMVoiceEntities: () => ({}),
		selectIsInCall: () => true,
		selectUserCallId: () => 'ongoing-call-peer',
		selectEstablishedCall: () => undefined,
		selectVoiceInfo: () => undefined,
		selectLiveChannelId: () => undefined,
		selectDmGroupCurrentId: () => undefined,
		selectIsLiveActive: () => false,
		selectCurrentStreamInfo: () => undefined,
		buildPeerClanProfileUpdate: (event: unknown) => event,
		friendsActions: actions('friends', 'upsertFriendRequest', 'remove'),
		accountActions: actions('account', 'profileBannerUpdated'),
		directActions: actions('direct', 'upsertOne', 'followReopenedDirectMessage', 'updateMemberDMGroup'),
		listChannelsByUserActions: actions('list', 'remove', 'removeByClanId', 'upsertOne'),
		channelSettingActions: actions('channelSetting', 'updateChannelFromSocket'),
		clanBadgesActions: actions('clanBadges', 'receiveClanBadgesUpdated'),
		decorationsActions: actions('decorations', 'removeClanBadgesForUsers'),
		clansSlice: { actions: actions('clans', 'removeByClanID') },
		channelsSlice: { actions: actions('channels', 'removeByChannelID') },
		directSlice: { actions: actions('direct', 'removeByDirectID') },
		channelMembers: { actions: actions('members', 'remove') },
		channelsActions: actions('channels', 'removePreviousChannel', 'removeByClanId', 'updateChannelSocket', 'updateAppChannel'),
		messagesActions: actions('messages', 'clearChannelMessages', 'updateMessageReactions'),
		emojiRecentActions: actions('emojiRecent', 'addFirstEmojiRecent'),
		mapReactionToEntity: (event: unknown) => event,
		selectIsShowCreateTopic: () => Boolean(mockView.topicId),
		selectCurrentTopicId: () => mockView.topicId,
		selectClanView: () => !mockView.direct,
		selectMediaChannelViewMode: () => Boolean(mockView.mediaView),
		selectOpenModalAttachment: () => Boolean(mockView.mediaViewer),
		selectIsShowChatVoice: () => Boolean(mockView.voiceChat),
		selectIsShowChatStream: () => Boolean(mockView.streamChat),
		selectBreakoutRoom: () => mockView.breakout,
		selectShowScrollDownButton: (_state: unknown, id: string) => mockView.scrolledUp === id,
		galleryActions: actions('gallery', 'clearGalleryChannel'),
		directMetaActions: actions('directMeta', 'remove'),
		cdnSignatureActions: actions('cdn', 'removeByChannelId'),
		userChannelsActions: actions('userChannels', 'removeOneCtrlK', 'removeUserChannel', 'addUserChannel', 'markAccessChanged'),
		voiceActions: actions('voice', 'removeFromClanInvoice'),
		channelMembersActions: actions('members', 'removeUserByUserIdAndClan', 'addNewMember'),
		usersClanActions: actions('users', 'remove', 'updateUserProfileAcrossClans', 'fetchClanUserById', 'upsertMany'),
		rolesClanActions: actions('roles', 'updateRemoveUserRole'),
		inviteActions: actions('invite', 'removeByClanId'),
		stickerSettingActions: actions('sticker', 'removeStickersByClanId', 'invalidateCache'),
		emojiSuggestionActions: actions('emoji', 'add', 'invalidateCache'),
		topicsActions: actions('topics', 'removeClanTopics'),
		defaultNotificationCategoryActions: actions('category', 'unmuteCate'),
		notificationSettingActions: actions('notifications', 'updateNotiState')
	};
}

const dispatched = (type: string) =>
	mockDispatch.mock.calls
		.map(([action]) => action)
		.filter((action) => action.type === type)
		.map((action) => action.payload);

beforeEach(() => {
	jest.clearAllMocks();
	mockUserId = 'first-user';
	Object.keys(mockView).forEach((key) => delete mockView[key]);
	mockDirectMessages = [];
	mockMembersById = { sender: { user: { display_name: 'Sender' } } };
	mockProfileCacheById = {};
	mockClientRef.current = { ondisconnect: jest.fn(), onjoinchannelappevent: jest.fn(), forwardWebrtcSignaling: jest.fn() };
	mockNotify.mockResolvedValue(true);
});

it('handles events for the current account after switching users and reconnecting', async () => {
	const { rerender } = render(<ChatContextProvider>{null}</ChatContextProvider>);
	mockUserId = 'second-user';
	rerender(<ChatContextProvider>{null}</ChatContextProvider>);
	const socket = mockClientRef.current;
	socket.onreconnect(new Event('open'));

	socket.onaddfriend({ user_id: 'friend' });
	expect(dispatched('friends/upsertFriendRequest')).toEqual([{ user: { user_id: 'friend' }, myId: 'second-user' }]);

	const dm = { channel_id: 'dm', channel_type: ChannelType.CHANNEL_TYPE_DM };
	await socket.onchannelcreated({ ...dm, creator_id: 'second-user' });
	await socket.onchannelcreated({ ...dm, channel_id: 'other-dm', creator_id: 'first-user' });
	expect(dispatched('direct/followReopenedDirectMessage')).toEqual([{ channelId: 'other-dm' }]);
	expect(dispatched('direct/upsertOne').map(({ id }) => id)).toEqual(['dm']);

	await socket.oncoffeegiven({ receiver_id: 'first-user', sender_id: 'sender' });
	expect(mockNotify).not.toHaveBeenCalled();
	await socket.oncoffeegiven({ receiver_id: 'second-user', sender_id: 'sender' });
	expect(mockNotify).toHaveBeenCalledTimes(1);

	await socket.onwebrtcsignalingfwd({ caller_id: 'caller', channel_id: 'dm', data_type: WebrtcSignalingType.WEBRTC_SDP_OFFER });
	expect(socket.forwardWebrtcSignaling).toHaveBeenCalledWith(
		mockSessionRef.current,
		'caller',
		WebrtcSignalingType.WEBRTC_SDP_JOINED_OTHER_CALL,
		'',
		'dm',
		'second-user'
	);
});

it('restores every callback it owns after reconnect and unmount', () => {
	const socket = mockClientRef.current;
	const previous = { ...socket };
	const { unmount } = render(
		<StrictMode>
			<ChatContextProvider>{null}</ChatContextProvider>
		</StrictMode>
	);
	const registered = Object.keys(socket).filter((name) => socket[name] !== previous[name]);
	expect(registered).toEqual(expect.arrayContaining(['onconnect', 'onreconnect', 'ondisconnect', 'onchannelcreated', 'onsfubreakoutroomevent']));
	socket.onreconnect(new Event('open'));
	const replacement = jest.fn();
	socket.onpinmessage = replacement;
	unmount();
	for (const name of registered) {
		expect(socket[name]).toBe(name === 'onpinmessage' ? replacement : previous[name]);
	}
	expect(socket.onjoinchannelappevent).toBe(previous.onjoinchannelappevent);
});

it('removes a deleted clan even when viewing another clan and navigates only for the active clan deleted by a peer', () => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	const { onclandeleted } = mockClientRef.current;
	onclandeleted({ clan_id: '20', deletor: 'peer' });
	onclandeleted({ clan_id: '10', deletor: mockUserId });
	expect(mockNavigate).not.toHaveBeenCalled();
	onclandeleted({ clan_id: '10', deletor: 'peer' });
	expect(dispatched('clans/removeByClanID')).toEqual(['20', '10', '10']);
	expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/friends');
});

it('applies a clan badge event and drops the badges of a deleted clan and of removed members', async () => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	const { onclanbadgesupdated, onclandeleted, onuserclanremoved } = mockClientRef.current;
	const badges = [{ id: '1', name: 'KOMU', icon: 1, color: 1 }];
	onclanbadgesupdated({ clan_id: '20', badges });
	onclandeleted({ clan_id: '20', deletor: 'peer' });
	expect(dispatched('clanBadges/receiveClanBadgesUpdated')).toEqual([
		{ clanId: '20', badges },
		{ clanId: '20', badges: [] }
	]);
	await onuserclanremoved({ clan_id: '30', user_ids: ['peer'] });
	expect(dispatched('decorations/removeClanBadgesForUsers')).toEqual([{ clanId: '30', userIds: ['peer'] }]);
});

it('drops a purged account from the friend list', () => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	mockClientRef.current.ondeleteaccount({ user_id: 'purged' });
	expect(dispatched('friends/remove')).toEqual(['purged']);
});

it('moves a channel to its new category and keeps its unread number', async () => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	const event = { clan_id: '20', channel_id: '5', channel_type: ChannelType.CHANNEL_TYPE_CHANNEL, channel_private: false, count_mess_unread: 0 };
	await mockClientRef.current.onchannelupdated({ ...event, category_id: '2', app_id: '7' });
	await mockClientRef.current.onchannelupdated({ ...event, category_id: '3', app_id: '0' });
	await mockClientRef.current.onchannelupdated({ ...event, category_id: '4', app_id: '0' });
	const [known, unknown, unnamed] = dispatched('channels/updateChannelSocket');
	const listUpdates = dispatched('list/upsertOne');
	expect(listUpdates).toHaveLength(3);
	expect(known).toEqual(expect.objectContaining({ channel_id: '5', category_id: '2', category_name: 'Second', app_id: '7' }));
	expect(unknown).not.toHaveProperty('category_name');
	expect(unnamed).not.toHaveProperty('category_name');
	expect(unknown).not.toHaveProperty('app_id');
	expect(dispatched('channels/updateAppChannel')[1].changes).not.toHaveProperty('app_id');
	for (const change of [known, unknown, unnamed, ...listUpdates]) expect(change).not.toHaveProperty('count_mess_unread');
});

it('updates the DM group once for a peer profile with a channel', () => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	const { onuserprofileupdate } = mockClientRef.current;
	onuserprofileupdate({ user_id: 'peer', channel_id: 'group' });
	onuserprofileupdate({ user_id: 'peer' });
	expect(dispatched('direct/updateMemberDMGroup')).toEqual([expect.objectContaining({ dmId: 'group', user_id: 'peer' })]);
	expect(dispatched('users/updateUserProfileAcrossClans')).toHaveLength(2);
});

it('updates the direct message with a person whose profile event names only a clan', () => {
	mockDirectMessages = [
		{ id: 'group', type: ChannelType.CHANNEL_TYPE_GROUP, user_ids: ['peer', 'other'] },
		{ id: 'dm', type: ChannelType.CHANNEL_TYPE_DM, user_ids: ['peer'] }
	];
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	mockClientRef.current.onuserprofileupdate({ user_id: 'peer', clan_id: '20', channel_id: '0', avatar: 'new.png' });
	mockClientRef.current.onuserprofileupdate({ user_id: 'stranger', clan_id: '20', channel_id: '0', avatar: 'new.png' });
	expect(dispatched('direct/updateMemberDMGroup')).toEqual([expect.objectContaining({ dmId: 'dm', user_id: 'peer', avatar: 'new.png' })]);
});

it('moves an emoji to the front of the recent list when the current user adds a reaction, not when they take it back', async () => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	const { onmessagereaction } = mockClientRef.current;
	const reaction = { sender_id: mockUserId, emoji_id: '7' };
	await onmessagereaction({ ...reaction, action: true });
	expect(dispatched('emojiRecent/addFirstEmojiRecent')).toEqual([]);
	await onmessagereaction({ ...reaction, action: false });
	await onmessagereaction({ ...reaction, sender_id: 'peer', action: false });
	expect(dispatched('emojiRecent/addFirstEmojiRecent')).toEqual([{ emoji_id: '7', user_id: mockUserId }]);
	expect(dispatched('messages/updateMessageReactions')).toHaveLength(3);
});

it('keeps the for-sale mark of an emoji somebody just uploaded', async () => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	const event = { action: 1, clan_id: '20', user_id: 'peer', source: 'emoji.webp' };
	await mockClientRef.current.oneventemoji({ ...event, id: '1', is_for_sale: true });
	await mockClientRef.current.oneventemoji({ ...event, id: '2', is_for_sale: false });
	expect(dispatched('emoji/add').map(({ id, is_for_sale }) => [id, is_for_sale])).toEqual([
		['1', true],
		['2', false]
	]);
});

it.each([
	['channel', 'category'],
	['channel', '0'],
	['0', 'category']
])('unmutes channel %s and category %s once per valid ID', async (channel, category) => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	await mockClientRef.current.onunmuteevent({ clan_id: '10', channel_id: channel, category_id: category });
	expect(dispatched('notifications/updateNotiState')).toEqual(channel === '0' ? [] : [{ active: 0, channelId: channel }]);
	expect(dispatched('category/unmuteCate')).toEqual(category === '0' ? [] : [{ clanId: '10', categoryId: category }]);
});

it('removes the active thread by channel ID and removes clan channels only for the current user', async () => {
	render(<ChatContextProvider>{null}</ChatContextProvider>);
	const { onuserchannelremoved, onuserclanremoved } = mockClientRef.current;
	await onuserchannelremoved({
		clan_id: '10',
		channel_id: 'thread',
		channel_type: ChannelType.CHANNEL_TYPE_THREAD,
		user_ids: [mockUserId],
		badge_counts: [0]
	});
	expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/10/channels/parent', true);
	await onuserclanremoved({ clan_id: '20', user_ids: ['peer'] });
	expect(dispatched('list/removeByClanId')).toEqual([]);
	await onuserclanremoved({ clan_id: '20', user_ids: [mockUserId] });
	expect(dispatched('list/remove')).toEqual(['thread']);
	expect(dispatched('list/removeByClanId')).toEqual([{ clanId: '20' }]);
});

describe('tells the notification service whether a message is on screen', () => {
	const text = ChannelType.CHANNEL_TYPE_CHANNEL;
	const voice = ChannelType.CHANNEL_TYPE_MEZON_VOICE;
	const stream = ChannelType.CHANNEL_TYPE_STREAMING;

	it.each([
		['a text channel at the latest message', { type: text }, '0', true],
		['a direct message', { direct: true }, undefined, true],
		['a direct message opened after a channel in Media view', { direct: true, mediaView: true }, undefined, true],
		['a text channel scrolled up', { type: text, scrolledUp: 'thread' }, '0', false],
		['a text channel in Media view', { type: text, mediaView: true }, '0', false],
		['a text channel behind an open picture or video', { type: text, mediaViewer: true }, '0', false],
		['a direct message behind an open picture or video', { direct: true, mediaViewer: true }, undefined, false],
		['an open topic behind an open picture or video', { type: text, topicId: 'topic', mediaViewer: true }, 'topic', false],
		['a text channel next to an open topic', { type: text, topicId: 'topic' }, '0', true],
		['a voice room with its chat closed', { type: voice }, '0', false],
		['a voice room with its chat open', { type: voice, voiceChat: true }, '0', true],
		['a voice room whose chat is scrolled up', { type: voice, voiceChat: true, scrolledUp: 'thread' }, '0', false],
		['a voice room whose chat shows a topic', { type: voice, voiceChat: true, topicId: 'topic' }, '0', false],
		['a voice room while in its breakout room', { type: voice, voiceChat: true, breakout: { parentChannelId: 'thread' } }, '0', false],
		['a stream with its chat closed', { type: stream }, '0', false],
		['a stream with its chat open', { type: stream, streamChat: true }, '0', true],
		['a topic that is open', { type: text, topicId: 'topic' }, 'topic', true],
		['a topic that is open next to Media view', { type: text, topicId: 'topic', mediaView: true }, 'topic', true],
		['a topic that is closed', { type: text }, 'topic', false],
		['another topic', { type: text, topicId: 'other' }, 'topic', false],
		['an open topic scrolled up', { type: text, topicId: 'topic', scrolledUp: 'topic' }, 'topic', false]
	])('%s', (_name, view, topicId, expected) => {
		Object.assign(mockView, view);
		const { unmount } = render(<ChatContextProvider>{null}</ChatContextProvider>);
		const [resolver] = mockSetOnScreenResolver.mock.calls[0];
		expect(resolver('thread', topicId)).toBe(expected);
		unmount();
		expect(mockSetOnScreenResolver).toHaveBeenLastCalledWith(null);
	});

	it.each([
		['a text channel', { type: text }, '0'],
		['a direct message', { direct: true }, undefined],
		['an open topic', { type: text, topicId: 'topic' }, 'topic']
	])('%s is hidden while a settings page covers it', (_name, view, topicId) => {
		Object.assign(mockView, view);
		render(<ChatContextProvider>{null}</ChatContextProvider>);
		const [resolver] = mockSetOnScreenResolver.mock.calls[0];
		const settings = document.createElement('div');
		settings.className = 'mz-glass-settings-shell';
		document.body.appendChild(settings);
		expect(resolver('thread', topicId)).toBe(false);
		settings.remove();
		expect(resolver('thread', topicId)).toBe(true);
	});
});

it('fetches missing coffee sender via fetchClanUserById and still notifies if sender remains absent', async () => {
	mockMembersById = {};
	render(<ChatContextProvider>{null}</ChatContextProvider>);

	await mockClientRef.current.oncoffeegiven({ clan_id: '20', receiver_id: mockUserId, sender_id: 'u-remote' });
	expect(mockStoreDispatch).toHaveBeenCalledWith({
		type: 'users/fetchClanUserById',
		payload: { clanId: '20', userId: 'u-remote' }
	});
	expect(mockNotify).toHaveBeenCalledWith('tokensSent', expect.objectContaining({ body: expect.stringContaining('Someone') }));
});

it('upserts cached clan members with their stored profile and unknown members in onuserchanneladded while skipping loaded roster members', async () => {
	mockMembersById = { loaded: { id: 'loaded', clan_nick: 'LoadedNick', user: { username: 'loaded' } } };
	mockProfileCacheById = {
		cached: { id: 'cached', clan_nick: 'CachedNick', clan_avatar: 'https://cdn/cached.png', user: { username: 'cached' } },
		cachedIdOnly: { id: 'cachedIdOnly', clan_nick: 'IdOnlyNick', clan_avatar: 'https://cdn/idonly.png', user: { username: 'idonly' } }
	};
	render(<ChatContextProvider>{null}</ChatContextProvider>);

	await mockClientRef.current.onuserchanneladded({
		clan_id: '10',
		channel_desc: { channel_id: 'ch-priv', type: ChannelType.CHANNEL_TYPE_CHANNEL },
		users: [
			{ user_id: 'loaded', username: 'loaded', display_name: 'Loaded', avatar: '', create_time_second: 1, online: true },
			{ user_id: 'cached', username: 'cached', display_name: 'Cached', avatar: '', create_time_second: 1, online: true },
			{ user_id: 'cachedIdOnly', username: '', display_name: '', avatar: '', create_time_second: 1, online: true },
			{ user_id: 'unknown', username: 'unknown', display_name: 'Unknown', avatar: 'https://cdn/u.png', create_time_second: 1, online: true },
			{ user_id: 'unknownIdOnly', username: '', display_name: '', avatar: '', create_time_second: 1, online: true }
		]
	});

	expect(dispatched('users/upsertMany')).toEqual([
		{
			clanId: '10',
			users: [
				mockProfileCacheById.cached,
				mockProfileCacheById.cachedIdOnly,
				expect.objectContaining({
					id: 'unknown',
					user: expect.objectContaining({
						id: 'unknown',
						username: 'unknown',
						display_name: 'Unknown',
						avatar_url: 'https://cdn/u.png'
					})
				})
			]
		}
	]);
});
