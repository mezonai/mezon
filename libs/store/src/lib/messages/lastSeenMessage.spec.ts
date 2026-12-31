import { configureStore } from '@reduxjs/toolkit';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import { badgeService } from '../badge/badgeService';
import {
	channelMetaActions,
	channelMetaReducer,
	selectChannelMetaById,
	selectIsUnreadChannelById,
	selectIsUnreadDMById
} from '../channels/channelmeta.slice';
import { directMetaActions, directReducer } from '../direct/direct.slice';
import { messagesActions, messagesReducer, processQueuedLastSeenMessages, updateLastSeenMessage } from './messages.slice';

const mockWriteLastSeenMessage = jest.fn(async () => undefined);
const mockIsSocketOpen = jest.fn(() => true);

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('./ogpPreview', () => ({ fetchOgpPreview: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/e2ee'),
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	...jest.requireActual('../../../../utils/src/lib/utils/socketErrors'),
	mergePresignFinishContent: jest.requireActual('../../../../utils/src/lib/utils/presignFinish').mergePresignFinishContent,
	presignedUrlExpiry: jest.requireActual('../../../../transport/src/lib/ingest').presignedUrlExpiry,
	TypeMessage: { Chat: 0, ChatUpdate: 1, ChatRemove: 2, Ephemeral: 12 },
	EMessageCode: { FIRST_MESSAGE: 4 },
	Direction_Mode: { BEFORE_TIMESTAMP: 3, AFTER_TIMESTAMP: 1, AROUND_TIMESTAMP: 2 },
	LIMIT_MESSAGE: 50,
	MAX_FILE_ATTACHMENTS: 50,
	ID_MENTION_HERE: '@here',
	TIME_OFFSET: 0,
	EBacktickType: {},
	EOgpType: {},
	createLocalPreviewUrl: jest.fn(() => 'blob:preview'),
	generatePathAttachments: jest.fn(),
	getPresignIngestKeys: jest.fn(() => []),
	getStoredIngestKeys: jest.fn(async () => []),
	getPresignUploadKey: (uploadName?: string) => uploadName?.split('/').pop()?.split('.')[0],
	getWebUploadedAttachments: jest.fn(),
	getMessageCreateTimeSeconds: () => 1,
	getPreSendSourceFile: (attachment: { _sourceFile?: File }) => attachment._sourceFile,
	toPublicMessageAttachments: (attachments: { _sourceFile?: File }[]) => attachments.map(({ _sourceFile, ...attachment }) => attachment),
	savePendingUpload: jest.fn(async () => undefined),
	updatePendingUpload: jest.fn(async () => undefined),
	deletePendingUpload: jest.fn(async () => undefined),
	getPendingUploads: jest.fn(async () => []),
	getPendingUpload: jest.fn(async () => undefined),
	holdPendingUploadLock: jest.fn(async () => () => undefined),
	PRESIGN_PENDING_MAX_AGE_SEC: 600,
	withCreateTimeSecondsInUpdateContent: (content: unknown) => content,
	revokePreSendAttachmentUrls: jest.fn(),
	scanImageQr: jest.fn(() => ({ result: Promise.resolve(false), cancel: jest.fn(), hasFound: () => false })),
	waitForImageQr: jest.fn(() => Promise.resolve(false)),
	withImageQrFlag: (content: object) => ({ ...content, is_qr: 'true' }),
	isFacebookLink: jest.fn(),
	isYouTubeLink: jest.fn(),
	isTikTokLink: jest.fn()
}));
jest.mock('mezon-js', () => ({
	safeJSONParse: JSON.parse,
	ChannelType: { CHANNEL_TYPE_CHANNEL: 1, CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3, CHANNEL_TYPE_THREAD: 7 },
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4, STREAM_MODE_THREAD: 6 }
}));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../account/account.slice', () => ({ accountActions: {}, selectAllAccount: () => ({ user: { id: 'u-1' } }) }));
jest.mock('../app/setting.slice', () => ({ settingActions: {} }));
jest.mock('../avatarOverride/avatarOverride', () => ({ getUserAvatarOverride: jest.fn(), getUserClanAvatarOverride: jest.fn() }));
jest.mock('../badge/badgeHelpers', () => ({
	getCurrentChannelBadgeCount: jest.fn(
		(
			storeArg?: { getState?: () => { channelmeta?: { entities?: Record<string, { count_mess_unread?: number }> } } },
			_clanId?: string,
			channelId?: string
		) => (channelId ? storeArg?.getState?.()?.channelmeta?.entities?.[channelId]?.count_mess_unread : 0) ?? 0
	)
}));
jest.mock('../cache-metadata', () => ({
	createCacheMetadata: () => ({}),
	createApiKey: (...args: string[]) => args.join('_'),
	shouldForceApiCall: jest.fn(() => true),
	markApiFirstCalled: jest.fn()
}));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: {} }));
jest.mock('../channelmembers/AllUsersChannelByAddChannel.slice', () => ({ userChannelsActions: {} }));
jest.mock('../channels/channelUser.slice', () => ({
	listChannelsByUserActions: {
		updateChannelBadgeCount: (payload: unknown) => ({ type: 'listchannelsByUser/updateChannelBadgeCount', payload }),
		resetBadgeCount: (payload: unknown) => ({ type: 'listchannelsByUser/resetBadgeCount', payload }),
		updateLastSeenTime: (payload: unknown) => ({ type: 'listchannelsByUser/updateLastSeenTime', payload }),
		markAsReadChannel: (payload: unknown) => ({ type: 'listchannelsByUser/markAsReadChannel', payload })
	}
}));
jest.mock('../channels/channels.slice', () => ({
	selectChannelById: (_state: unknown, channelId: string) => ({ id: channelId, channel_id: channelId }),
	selectLoadingStatus: () => 'loaded',
	selectShowScrollDownButton: () => false,
	channelsActions: { setScrollDownVisibility: (payload: unknown) => ({ type: 'test/scrollDown', payload }) }
}));
jest.mock('../clanMembers/clan.members', () => ({ selectMemberByIdAndClanId: jest.fn() }));
jest.mock('../clanProfile/clanProfile.slice', () => ({ selectUserClanProfileByClanID: () => () => undefined }));
jest.mock('../clans/clans.slice', () => ({
	clansActions: {
		updateClanBadgeCount: (payload: unknown) => ({ type: 'clans/updateClanBadgeCount', payload }),
		setHasUnreadMessage: (payload: unknown) => ({ type: 'clans/setHasUnreadMessage', payload }),
		updateHasUnreadBasedOnChannels: (payload: unknown) => ({ type: 'clans/updateHasUnreadBasedOnChannels', payload }),
		setClanBadgeCount: (payload: unknown) => ({ type: 'clans/setClanBadgeCount', payload }),
		syncClanBadgeFromServer: jest.fn()
	},
	selectClanExists: () => () => true,
	selectClanHasUnreadMessage: () => false,
	selectClansLoadingStatus: () => 'loaded',
	serverClanBadgeDelta: () => 0,
	joinClan: jest.fn(),
	listChannelBadgeCount: jest.fn()
}));
jest.mock('../decorations/decorations.slice', () => ({ fetchUnknownUserDecorations: jest.fn() }));
jest.mock('../helpers', () => ({
	getMezonCtx: ({ extra }: { extra: { mezon: unknown } }) => extra.mezon,
	ensureSession: jest.fn(async (mezon: unknown) => mezon),
	ensureSocket: jest.fn(async (mezon: unknown) => mezon),
	isMezonClientSocketOpen: () => mockIsSocketOpen(),
	withRetry: (request: (session: unknown) => unknown) => request({})
}));

function createTestStore(initialClanBadges: Record<string, number> = {}) {
	const client = {
		writeLastSeenMessage: mockWriteLastSeenMessage
	};
	const mezon = {
		client,
		clientRef: { current: client },
		session: { token: 'session' },
		sessionRef: { current: { token: 'session' } }
	};
	const initialClanEntities: Record<string, { id: string; badge: number }> = {};
	for (const [clanId, badge] of Object.entries(initialClanBadges)) {
		initialClanEntities[clanId] = { id: clanId, badge };
	}
	const store = configureStore({
		reducer: {
			messages: messagesReducer,
			channelmeta: channelMetaReducer,
			direct: directReducer,
			clans: (
				state = { clanUnreadStates: { entities: initialClanEntities } },
				action: { type: string; payload?: { clanId?: string; count?: number; isReset?: boolean } }
			) => {
				if (action.type === 'clans/updateClanBadgeCount' && action.payload?.clanId) {
					const { clanId, count = 0, isReset } = action.payload;
					const existing = state.clanUnreadStates.entities[clanId];
					if (!existing) return state;
					const nextBadge = isReset ? 0 : Math.max(0, existing.badge + count);
					return {
						...state,
						clanUnreadStates: {
							...state.clanUnreadStates,
							entities: {
								...state.clanUnreadStates.entities,
								[clanId]: { ...existing, badge: nextBadge }
							}
						}
					};
				}
				return state;
			},
			channels: () => ({ byClans: {} }),
			topicdiscussions: () => ({})
		},
		middleware: (defaults) => defaults({ thunk: { extraArgument: { mezon } }, serializableCheck: false })
	});

	badgeService.init(
		store.dispatch as unknown as Parameters<typeof badgeService.init>[0],
		store.getState as unknown as Parameters<typeof badgeService.init>[1]
	);
	return { store, mezon };
}

describe('updateLastSeenMessage mark unread', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockIsSocketOpen.mockReturnValue(true);
	});

	afterEach(() => {
		badgeService.destroy();
		jest.restoreAllMocks();
	});

	it('allows isMarkUnread with messageId 0 and updates channelmeta and socket RPC', async () => {
		const { store, mezon } = createTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-zero';

		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'first' },
				create_time_seconds: 200
			} as Parameters<typeof messagesActions.newMessage>[0])
		);

		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '0',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 0,
					isMarkUnread: true,
					lastSentTimestamp: 200
				})
			)
			.unwrap();

		expect(mockWriteLastSeenMessage).toHaveBeenCalledTimes(1);
		expect(mockWriteLastSeenMessage).toHaveBeenCalledWith(mezon.session, clanId, channelId, ChannelStreamMode.STREAM_MODE_CHANNEL, '0', 0, 0);

		type MetaRoot = Parameters<typeof selectIsUnreadChannelById>[0];
		const meta = selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId);
		expect(meta?.lastSeenMessageId).toBe('0');
		expect(meta?.lastSeenTimestamp).toBe(0);
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(true);
	});

	it('re-sends writeLastSeenMessage when reading -> marking unread -> re-reading the same messageId', async () => {
		const { store } = createTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-roundtrip';
		type MetaRoot = Parameters<typeof selectIsUnreadChannelById>[0];

		store.dispatch(
			messagesActions.newMessage({
				id: '99',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'older' },
				create_time_seconds: 100
			} as Parameters<typeof messagesActions.newMessage>[0])
		);
		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'latest' },
				create_time_seconds: 200
			} as Parameters<typeof messagesActions.newMessage>[0])
		);

		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '100',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 200,
					lastSentTimestamp: 200
				})
			)
			.unwrap();
		expect(mockWriteLastSeenMessage).toHaveBeenCalledTimes(1);
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(false);

		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '99',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 100,
					isMarkUnread: true,
					lastSentTimestamp: 200
				})
			)
			.unwrap();
		expect(mockWriteLastSeenMessage).toHaveBeenCalledTimes(2);
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(true);

		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '100',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 200,
					lastSentTimestamp: 200
				})
			)
			.unwrap();
		expect(mockWriteLastSeenMessage).toHaveBeenCalledTimes(3);
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(false);
	});

	it('preserves isMarkUnread, messageId 0, and badge_count 0 when queued while offline and replayed', async () => {
		const { store, mezon } = createTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-queued';
		type MetaRoot = Parameters<typeof selectIsUnreadChannelById>[0];

		store.dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId, count: 5 }));
		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'msg' },
				create_time_seconds: 200
			} as Parameters<typeof messagesActions.newMessage>[0])
		);

		mockIsSocketOpen.mockReturnValue(false);
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '0',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 0,
					isMarkUnread: true,
					lastSentTimestamp: 200
				})
			)
			.unwrap();

		expect(mockWriteLastSeenMessage).not.toHaveBeenCalled();
		expect(store.getState().messages.queuedLastSeenMessages).toHaveLength(1);
		expect(store.getState().messages.queuedLastSeenMessages[0].isMarkUnread).toBe(true);

		mockIsSocketOpen.mockReturnValue(true);
		await store.dispatch(processQueuedLastSeenMessages()).unwrap();

		expect(mockWriteLastSeenMessage).toHaveBeenCalledTimes(1);
		expect(mockWriteLastSeenMessage).toHaveBeenCalledWith(mezon.session, clanId, channelId, ChannelStreamMode.STREAM_MODE_CHANNEL, '0', 0, 0);
		expect(selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId)?.lastSeenMessageId).toBe('0');
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(true);
	});

	it('rewinds DM only on isMarkUnread and clears unread on normal read even if client clock lags server', async () => {
		const { store } = createTestStore();
		const dmId = 'dm-clock-skew';
		type MetaRoot = Parameters<typeof selectIsUnreadDMById>[0];

		store.dispatch(
			directMetaActions.upsertOne({
				id: dmId,
				channel_id: dmId,
				type: ChannelType.CHANNEL_TYPE_DM,
				count_mess_unread: 0,
				last_sent_message: { id: '200', timestamp_seconds: 200 },
				last_seen_message: { id: '200', timestamp_seconds: 200 }
			} as Parameters<typeof directMetaActions.upsertOne>[0])
		);
		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: dmId,
				clan_id: '0',
				code: 0,
				content: { t: 'older' },
				create_time_seconds: 100
			} as Parameters<typeof messagesActions.newMessage>[0])
		);
		store.dispatch(
			messagesActions.newMessage({
				id: '200',
				channel_id: dmId,
				clan_id: '0',
				code: 0,
				content: { t: 'latest' },
				create_time_seconds: 200
			} as Parameters<typeof messagesActions.newMessage>[0])
		);

		await store
			.dispatch(
				updateLastSeenMessage({
					clanId: '0',
					channelId: dmId,
					messageId: '100',
					mode: ChannelStreamMode.STREAM_MODE_DM,
					badge_count: 0,
					message_time: 100,
					isMarkUnread: true,
					unreadCount: 2,
					lastSentTimestamp: 200
				})
			)
			.unwrap();

		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.count_mess_unread).toBe(2);
		expect(store.getState().direct.entities[dmId]?.count_mess_unread).toBe(2);
		expect(selectIsUnreadDMById(store.getState() as unknown as MetaRoot, dmId)).toBe(true);

		const dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(199_000);
		try {
			await store
				.dispatch(
					updateLastSeenMessage({
						clanId: '0',
						channelId: dmId,
						messageId: '200',
						mode: ChannelStreamMode.STREAM_MODE_DM,
						badge_count: 0
					})
				)
				.unwrap();
		} finally {
			dateNowSpy.mockRestore();
		}

		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.count_mess_unread).toBe(0);
		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.lastSeenTimestamp).toBe(200);
		expect(store.getState().direct.entities[dmId]?.count_mess_unread).toBe(0);
		expect(store.getState().direct.entities[dmId]?.last_seen_message?.timestamp_seconds).toBe(200);
		expect(selectIsUnreadDMById(store.getState() as unknown as MetaRoot, dmId)).toBe(false);
	});

	it('sends live mark 100 after offline queued marks 100 then 200 and preserves unread state at 100', async () => {
		const { store, mezon } = createTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-queued-live-override';
		type MetaRoot = Parameters<typeof selectIsUnreadChannelById>[0];

		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'older' },
				create_time_seconds: 100
			} as Parameters<typeof messagesActions.newMessage>[0])
		);
		store.dispatch(
			messagesActions.newMessage({
				id: '200',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'latest' },
				create_time_seconds: 200
			} as Parameters<typeof messagesActions.newMessage>[0])
		);

		mockIsSocketOpen.mockReturnValue(false);
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '100',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 100,
					isMarkUnread: true,
					lastSentTimestamp: 200
				})
			)
			.unwrap();
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '200',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 200,
					lastSentTimestamp: 200
				})
			)
			.unwrap();

		expect(store.getState().messages.queuedLastSeenMessages).toHaveLength(2);
		expect(mockWriteLastSeenMessage).not.toHaveBeenCalled();

		mockIsSocketOpen.mockReturnValue(true);
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '100',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 100,
					isMarkUnread: true,
					lastSentTimestamp: 200
				})
			)
			.unwrap();

		expect(mockWriteLastSeenMessage).toHaveBeenCalledTimes(2);
		expect(mockWriteLastSeenMessage).toHaveBeenNthCalledWith(
			1,
			mezon.session,
			clanId,
			channelId,
			ChannelStreamMode.STREAM_MODE_CHANNEL,
			'200',
			200,
			0
		);
		expect(mockWriteLastSeenMessage).toHaveBeenNthCalledWith(
			2,
			mezon.session,
			clanId,
			channelId,
			ChannelStreamMode.STREAM_MODE_CHANNEL,
			'100',
			100,
			0
		);
		expect(selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId)?.lastSeenMessageId).toBe('100');
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(true);
	});

	it('dedupes live mark when it matches the last queued mark per channel (100 then 200, live 200)', async () => {
		const { store, mezon } = createTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-queued-live-same-last';
		type MetaRoot = Parameters<typeof selectIsUnreadChannelById>[0];

		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'older' },
				create_time_seconds: 100
			} as Parameters<typeof messagesActions.newMessage>[0])
		);
		store.dispatch(
			messagesActions.newMessage({
				id: '200',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'latest' },
				create_time_seconds: 200
			} as Parameters<typeof messagesActions.newMessage>[0])
		);

		mockIsSocketOpen.mockReturnValue(false);
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '100',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 100,
					isMarkUnread: true,
					lastSentTimestamp: 200
				})
			)
			.unwrap();
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '200',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 200,
					lastSentTimestamp: 200
				})
			)
			.unwrap();

		mockIsSocketOpen.mockReturnValue(true);
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '200',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 200,
					lastSentTimestamp: 200
				})
			)
			.unwrap();

		expect(mockWriteLastSeenMessage).toHaveBeenCalledTimes(1);
		expect(mockWriteLastSeenMessage).toHaveBeenCalledWith(mezon.session, clanId, channelId, ChannelStreamMode.STREAM_MODE_CHANNEL, '200', 200, 0);
		expect(selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId)?.lastSeenMessageId).toBe('200');
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(false);
	});

	it('decrements clan badge only once when live mark re-applies last-seen state after flushing a queued mark', async () => {
		const clanId = '1840654629384729600';
		const channelId = 'ch-no-double-decrement';
		const { store, mezon } = createTestStore({ [clanId]: 5 });
		type MetaRoot = Parameters<typeof selectIsUnreadChannelById>[0];

		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'older' },
				create_time_seconds: 100
			} as Parameters<typeof messagesActions.newMessage>[0])
		);
		store.dispatch(
			messagesActions.newMessage({
				id: '200',
				channel_id: channelId,
				clan_id: clanId,
				code: 0,
				content: { t: 'mention' },
				create_time_seconds: 200
			} as Parameters<typeof messagesActions.newMessage>[0])
		);

		mockIsSocketOpen.mockReturnValue(false);
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '100',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 100,
					lastSentTimestamp: 100
				})
			)
			.unwrap();

		store.dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId, count: 1 }));
		expect(store.getState().clans.clanUnreadStates.entities[clanId]?.badge).toBe(5);
		expect(selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId)?.count_mess_unread).toBe(1);

		mockIsSocketOpen.mockReturnValue(true);
		await store
			.dispatch(
				updateLastSeenMessage({
					clanId,
					channelId,
					messageId: '200',
					mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
					badge_count: 0,
					message_time: 200,
					lastSentTimestamp: 200
				})
			)
			.unwrap();

		expect(store.getState().clans.clanUnreadStates.entities[clanId]?.badge).toBe(4);
		expect(selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId)?.count_mess_unread).toBe(0);
		expect(selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId)?.lastSeenMessageId).toBe('200');
		expect(selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId)?.lastSeenTimestamp).toBe(200);
		expect(mockWriteLastSeenMessage).toHaveBeenCalledTimes(2);
		expect(mockWriteLastSeenMessage).toHaveBeenNthCalledWith(
			1,
			mezon.session,
			clanId,
			channelId,
			ChannelStreamMode.STREAM_MODE_CHANNEL,
			'100',
			100,
			0
		);
		expect(mockWriteLastSeenMessage).toHaveBeenNthCalledWith(
			2,
			mezon.session,
			clanId,
			channelId,
			ChannelStreamMode.STREAM_MODE_CHANNEL,
			'200',
			200,
			1
		);
	});
});
