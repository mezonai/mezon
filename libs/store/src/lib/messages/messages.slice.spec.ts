import type * as FileUtils from '@mezon/utils';
import {
	Direction_Mode,
	EBacktickType,
	TypeMessage,
	createLocalPreviewUrl,
	deletePendingUpload,
	generatePathAttachments,
	getMessageCreateTimeSeconds,
	getPendingUpload,
	getPendingUploads,
	getPresignIngestKeys,
	getStoredIngestKeys,
	getWebUploadedAttachments,
	holdPendingUploadLock,
	revokePreSendAttachmentUrls,
	savePendingUpload,
	scanImageQr,
	updatePendingUpload,
	waitForImageQr
} from '@mezon/utils';
import { configureStore } from '@reduxjs/toolkit';
import { ChannelStreamMode } from 'mezon-js';
import { toast } from 'react-toastify';
import { shouldForceApiCall } from '../cache-metadata';
import { selectDmLastSentMessage, selectLastSentMessageId } from '../channels/channelmeta.slice';
import { fetchUserDecorations } from '../decorations/decorations.slice';
import { ensureSocket } from '../helpers';
import { handleSendTopic } from '../topicDiscussion/topicDiscussions.slice';
import {
	addNewMessage,
	fetchMessages,
	fetchMessagesCached,
	hasMessageBeenEdited,
	jumpToMessage,
	loadMoreMessage,
	messagesActions,
	messagesReducer,
	resendMessage,
	selectAttachmentUploadProgress,
	selectHasMoreBottomByChannelId,
	selectHasMoreMessageByChannelId,
	selectLastMessageViewportByChannelId,
	selectMessageIsLoadingByChannelId,
	selectMessageViewportIdsByChannelId,
	selectPresignUploadStatus,
	sendMessage
} from './messages.slice';
import { fetchOgpPreview } from './ogpPreview';
import type * as AttachmentDraft from './references.slice';
import { selectOgpData, selectOgpPreview } from './references.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('./ogpPreview', () => ({ fetchOgpPreview: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	...jest.requireActual('../../../../utils/src/lib/utils/bankTransfer'),
	...jest.requireActual('../../../../utils/src/lib/utils/socketErrors'),
	mergePresignFinishContent: jest.requireActual('../../../../utils/src/lib/utils/presignFinish').mergePresignFinishContent,
	presignedUrlExpiry: jest.requireActual('../../../../transport/src/lib/ingest').presignedUrlExpiry,
	TypeMessage: { Chat: 0, ChatUpdate: 1, ChatRemove: 2, Ephemeral: 12, CalendarEvent: 20 },
	EMessageCode: { FIRST_MESSAGE: 4 },
	Direction_Mode: { BEFORE_TIMESTAMP: 3, AFTER_TIMESTAMP: 1, AROUND_TIMESTAMP: 2 },
	LIMIT_MESSAGE: 50,
	MAX_FILE_ATTACHMENTS: 50,
	AttachmentTypeUpload: {},
	CREATING_THREAD: 'CREATING_THREAD',
	CREATING_TOPIC: 'CREATING_TOPIC',
	EBacktickType: jest.requireActual('../../../../utils/src/lib/types/messageLine').EBacktickType,
	findPreviewLinkIndex: jest.requireActual('../../../../utils/src/lib/utils/detectTokenMessage').findPreviewLinkIndex,
	EOgpType: {},
	createLocalPreviewUrl: jest.fn(() => 'blob:independent-preview'),
	generatePathAttachments: jest.fn(),
	getPresignIngestKeys: jest.fn(() => []),
	getStoredIngestKeys: jest.fn(async () => []),
	getPresignUploadKey: (uploadName?: string) => uploadName?.split('/').pop()?.split('.')[0],
	getWebUploadedAttachments: jest.fn(),
	getMessageCreateTimeSeconds: jest.fn(() => 1),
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
	hasImageQrFlag: (content?: { is_qr?: unknown }) => content?.is_qr === 'true',
	MessageCrypt: { decryptMessages: async (messages: unknown[]) => messages },
	isFacebookLink: jest.fn(),
	isYouTubeLink: jest.fn(),
	isTikTokLink: jest.fn()
}));
jest.mock('mezon-js', () => ({
	NotificationType: {},
	safeJSONParse: JSON.parse,
	ChannelType: { CHANNEL_TYPE_CHANNEL: 1, CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3, CHANNEL_TYPE_THREAD: 7 },
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4, STREAM_MODE_THREAD: 6 }
}));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }));
jest.mock('../account/account.slice', () => ({ selectAllAccount: () => ({ user: { id: 'user' } }) }));
jest.mock('../avatarOverride/avatarOverride', () => ({ getUserAvatarOverride: jest.fn(), getUserClanAvatarOverride: jest.fn() }));
jest.mock('../badge/badgeHelpers', () => ({}));
jest.mock('../badge/badgeService', () => ({}));
jest.mock('../cache-metadata', () => ({
	createCacheMetadata: () => ({}),
	createApiKey: (...args: string[]) => args.join('_'),
	shouldForceApiCall: jest.fn(() => true),
	markApiFirstCalled: jest.fn()
}));
jest.mock('../channels/channelmeta.slice', () => ({
	channelMetaActions: { setChannelLastSeenTimestamp: (payload: unknown) => ({ type: 'test/lastSeen', payload }) },
	selectDmLastSentMessage: jest.fn(() => undefined),
	selectLastSentMessageId: jest.fn(() => undefined)
}));
jest.mock('../channels/channels.slice', () => ({
	selectShowScrollDownButton: () => false,
	channelsActions: { setScrollDownVisibility: (payload: unknown) => ({ type: 'test/scrollDown', payload }) }
}));
jest.mock('../clanProfile/clanProfile.slice', () => ({ selectUserClanProfileByClanID: () => () => undefined }));
jest.mock('../clans/clans.slice', () => ({ selectClanExists: () => () => true }));
jest.mock('../direct/direct.slice', () => ({}));
jest.mock('../decorations/decorations.slice', () => ({
	fetchUserDecorations: jest.fn((ids: string[]) => ({ type: 'decorations/fetchUserDecorations', payload: ids }))
}));
jest.mock('../e2ee/e2ee.slice', () => ({ checkE2EE: () => false }));
jest.mock('../threads/threads.slice', () => ({}));
jest.mock('../helpers', () => ({
	getMezonCtx: ({ extra }: { extra: { mezon: unknown } }) => extra.mezon,
	ensureSession: jest.fn(async (mezon: unknown) => mezon),
	ensureSocket: jest.fn(async (mezon: unknown) => mezon),
	withRetry: (request: (session: unknown) => unknown) => request({})
}));
jest.mock('./references.slice', () => ({
	selectOgpData: jest.fn(),
	selectOgpPreview: jest.fn(),
	referencesActions: { clearOgpData: () => ({ type: 'test/clearOgp' }) }
}));

it('does not treat a hidden presign update as an edit despite its newer timestamp', () => {
	expect(hasMessageBeenEdited({ hide_editted: true, update_time_seconds: 2 } as never)).toBe(false);
	expect(hasMessageBeenEdited({ hide_editted: false, update_time_seconds: 2 } as never)).toBe(true);
	expect(hasMessageBeenEdited({ update_time_seconds: 2 } as never)).toBe(true);
});

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
}

const attachment = { filename: 'photo.png', filetype: 'image/png', url: 'blob:original', size: 20, width: 200, height: 150 };
const prepared = { ...attachment, url: 'https://cdn.example/photo.png', uploadPath: 'https://upload.example/photo', uploadName: 'photo.png' };
const payload = { clanId: 'clan', channelId: 'channel', senderId: 'user', mode: 2, isPublic: true, content: {}, attachments: [attachment] };

it.each(['', 'see '])('attaches a late OGP at the current position of a normalized link (case %#)', async (prefix) => {
	const { store, client } = setup();
	const url = 'https://mezon.ai';
	const target = { url: `${url}/`, index: 0, channel_id: 'channel' };
	const t = prefix + url;
	const content = { t, mk: [{ type: EBacktickType.LINK, s: prefix.length, e: t.length }] };
	jest.mocked(selectOgpPreview).mockReturnValue(target);
	jest.mocked(fetchOgpPreview).mockResolvedValue({ ...target, image: '', title: 'Mezon' });
	try {
		await store.dispatch(sendMessage({ ...payload, attachments: [], content })).unwrap();
		for (let attempt = 0; attempt < 20 && !client.updateChannelMessage.mock.calls.length; attempt++) {
			await new Promise((resolve) => setImmediate(resolve));
		}
		expect(fetchOgpPreview).toHaveBeenCalled();
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(1);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6]).mk).toEqual(
			expect.arrayContaining([expect.objectContaining({ type: EBacktickType.OGP_PREVIEW, url: target.url, index: prefix.length })])
		);
	} finally {
		jest.mocked(selectOgpPreview).mockReset();
		jest.mocked(fetchOgpPreview).mockReset();
	}
});

function setup() {
	const client = {
		writeChatMessage: jest.fn().mockResolvedValue({ message_id: '900' }),
		sendChannelMessage: jest.fn(),
		sendChannelMessageApi: jest.fn().mockResolvedValue({ message_id: '901' }),
		updateChannelMessage: jest.fn().mockResolvedValue({}),
		listChannelMessages: jest.fn()
	};
	const mezon = { client, clientRef: { current: client }, sessionRef: { current: {} }, session: {} };
	const store = configureStore({
		reducer: {
			messages: messagesReducer,
			channels: () => ({ byClans: { clan: { currentChannelId: 'channel' } } }),
			clans: () => ({ currentClanId: 'clan' })
		},
		middleware: (defaults) => defaults({ thunk: { extraArgument: { mezon } }, serializableCheck: false })
	});
	return { store, client, mezon };
}

const releasedAttachmentUrls: { attachment: { local_source?: string }; keep?: ReadonlySet<string> }[] = [];

beforeEach(() => {
	jest.clearAllMocks();
	releasedAttachmentUrls.length = 0;
	jest.mocked(revokePreSendAttachmentUrls).mockImplementation((attachment, keep) => {
		releasedAttachmentUrls.push({ attachment: { ...attachment }, keep: keep && new Set(keep) });
	});
	jest.mocked(shouldForceApiCall).mockReturnValue(true);
	jest.mocked(selectLastSentMessageId).mockReturnValue(undefined);
	jest.mocked(selectDmLastSentMessage).mockReturnValue(undefined);
	jest.mocked(generatePathAttachments).mockResolvedValue([prepared]);
	jest.mocked(getWebUploadedAttachments).mockResolvedValue(['photo']);
});

const serverMessageId = (sequence: number) => (((BigInt(438845456274) + BigInt(sequence)) << BigInt(22)) | BigInt(4096)).toString();
const serverReply = (sequence: number) => ({
	id: serverMessageId(sequence),
	channel_id: 'topic',
	code: 0,
	content: { t: 'Reply' },
	create_time_seconds: sequence
});

it('recognizes complete topic history on a fresh store without a local creation marker', async () => {
	const { store, client } = setup();
	client.listChannelMessages.mockResolvedValue({ messages: [serverReply(1)], last_sent_message: { id: serverMessageId(1) } });
	await store.dispatch(fetchMessages({ clanId: 'clan', channelId: 'channel', topicId: 'topic', noCache: true, toPresent: true })).unwrap();
	expect(client.listChannelMessages).toHaveBeenCalledWith({}, 'clan', 'channel', '0', undefined, 50, 'topic');
	expect(store.getState().messages.channelViewPortMessageIds.topic).toEqual([serverMessageId(1)]);
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'topic')).toBe(false);
	expect(selectMessageIsLoadingByChannelId(store.getState() as any, 'topic')).toBe(false);
});

it('orders an ephemeral row by its time among channel messages, whatever its id', () => {
	const ephemeral = {
		id: (BigInt(515000000000) << BigInt(22)).toString(),
		channel_id: 'channel',
		code: TypeMessage.Ephemeral,
		content: { t: 'Only you' },
		create_time_seconds: 2
	};
	const state = [serverReply(1), ephemeral, serverReply(3), serverReply(4)].reduce(
		(current, message) => messagesReducer(current, messagesActions.newMessage({ ...message, channel_id: 'channel' } as any)),
		messagesReducer(undefined, { type: 'init' })
	);
	expect(state.channelMessages.channel.ids).toEqual([serverMessageId(1), ephemeral.id, serverMessageId(3), serverMessageId(4)]);
});

it('keeps an ephemeral reply below the own command sent in the same second', () => {
	const command = { ...serverReply(2), content: { t: '*command' }, create_time_seconds: 2.5 };
	const ephemeral = {
		id: (BigInt(515000000000) << BigInt(22)).toString(),
		code: TypeMessage.Ephemeral,
		content: { t: 'Only you' },
		create_time_seconds: 2
	};
	const state = [serverReply(1), command, ephemeral, serverReply(3)].reduce(
		(current, message) => messagesReducer(current, messagesActions.addOneMessage({ ...message, channel_id: 'channel' } as any)),
		messagesReducer(undefined, { type: 'init' })
	);
	expect(state.channelMessages.channel.ids).toEqual([serverMessageId(1), command.id, ephemeral.id, serverMessageId(3)]);
});

it('takes the server time from the own echo so a fast client clock keeps the ephemeral reply below the command', () => {
	const fakeId = (BigInt(1796883669069) << BigInt(22)).toString();
	const command = { ...serverReply(2), channel_id: 'channel', content: { t: '*command' }, create_time_seconds: 4.5 };
	const ephemeral = {
		id: (BigInt(515000000000) << BigInt(22)).toString(),
		channel_id: 'channel',
		code: TypeMessage.Ephemeral,
		content: { t: 'Only you' },
		create_time_seconds: 2
	};
	const actions = [
		messagesActions.addOneMessage({ ...serverReply(1), channel_id: 'channel' } as any),
		messagesActions.addOneMessage({ ...serverReply(3), channel_id: 'channel' } as any),
		messagesActions.addOneMessage({ ...command, id: fakeId, isSending: true } as any),
		messagesActions.confirmSentMessage({ channelId: 'channel', fakeId, message: command as any }),
		messagesActions.newMessage({ ...command, create_time_seconds: 2 } as any),
		messagesActions.newMessage(ephemeral as any)
	];
	const state = actions.reduce((current, action) => messagesReducer(current, action), messagesReducer(undefined, { type: 'init' }));
	expect(state.channelMessages.channel.ids).toEqual([serverMessageId(1), command.id, ephemeral.id, serverMessageId(3)]);
	expect(state.channelMessages.channel.entities[command.id]?.create_time_seconds).toBe(2);
});

it('keeps a failed row below an ephemeral row that is newer than it', () => {
	const failed = { id: (BigInt(1796883669069) << BigInt(22)).toString(), code: 0, content: { t: 'Failed' }, create_time_seconds: 2, isError: true };
	const ephemeral = {
		id: (BigInt(515000000000) << BigInt(22)).toString(),
		code: TypeMessage.Ephemeral,
		content: { t: 'Only you' },
		create_time_seconds: 3
	};
	const state = [serverReply(1), failed, ephemeral, serverReply(4)].reduce(
		(current, message) => messagesReducer(current, messagesActions.addOneMessage({ ...message, channel_id: 'channel' } as any)),
		messagesReducer(undefined, { type: 'init' })
	);
	expect(state.channelMessages.channel.ids).toEqual([serverMessageId(1), ephemeral.id, serverMessageId(4), failed.id]);
});

it('pages older messages from the first server row when the viewport starts with an ephemeral row', async () => {
	const { store, client } = setup();
	const ephemeral = {
		id: (BigInt(515000000000) << BigInt(22)).toString(),
		code: TypeMessage.Ephemeral,
		content: { t: 'Only you' },
		create_time_seconds: 49
	};
	const messages = [ephemeral, serverReply(50), serverReply(51)].map((message) => ({ ...message, channel_id: 'channel' }));
	messages.forEach((message) => store.dispatch(messagesActions.addOneMessage(message as any)));
	store.dispatch(messagesActions.setViewportIds({ channelId: 'channel', viewportIds: messages.map((message) => message.id) }));
	client.listChannelMessages.mockResolvedValue({ messages: [] });
	await store.dispatch(loadMoreMessage({ clanId: 'clan', channelId: 'channel', direction: Direction_Mode.BEFORE_TIMESTAMP })).unwrap();
	expect(client.listChannelMessages).toHaveBeenCalledWith(
		{},
		'clan',
		'channel',
		serverMessageId(50),
		Direction_Mode.BEFORE_TIMESTAMP,
		50,
		undefined
	);
});

it.each([[150, 149, 101], [150]])('keeps older topic history available for sequence windows %s', async (...sequences) => {
	const { store, client } = setup();
	client.listChannelMessages.mockResolvedValue({ messages: sequences.map(serverReply), last_sent_message: { id: serverMessageId(150) } });
	await store.dispatch(fetchMessages({ clanId: 'clan', channelId: 'channel', topicId: 'topic', toPresent: true, noCache: true })).unwrap();
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'topic')).toBe(true);
	expect(selectMessageIsLoadingByChannelId(store.getState() as any, 'topic')).toBe(false);
});

it('stores empty lists for a history row whose lists came back as objects', async () => {
	const { store, client } = setup();
	const lists = { reactions: { t: '[]' }, mentions: { t: '[]' }, attachments: { t: '[]' }, references: { t: '[]' } };
	client.listChannelMessages.mockResolvedValue({ messages: [{ ...serverReply(1), ...lists }] });
	await store.dispatch(fetchMessages({ clanId: 'clan', channelId: 'channel', topicId: 'topic', noCache: true, toPresent: true })).unwrap();
	expect(store.getState().messages.channelMessages.topic.entities[serverMessageId(1)]).toMatchObject({
		reactions: [],
		mentions: [],
		attachments: [],
		references: []
	});
});

it('keeps the filled lists of a history row and leaves missing lists undefined', async () => {
	const { store, client } = setup();
	const lists = {
		reactions: [{ emoji_id: 'emoji' }],
		mentions: [{ user_id: 'user' }],
		attachments: [{ url: 'https://cdn.example/photo.png' }],
		references: [{ message_ref_id: 'quoted' }]
	};
	client.listChannelMessages.mockResolvedValue({ messages: [{ ...serverReply(1), ...lists }, serverReply(2)] });
	await store.dispatch(fetchMessages({ clanId: 'clan', channelId: 'channel', topicId: 'topic', noCache: true, toPresent: true })).unwrap();
	const { entities } = store.getState().messages.channelMessages.topic;
	expect(entities[serverMessageId(1)]).toMatchObject(lists);
	expect(entities[serverMessageId(2)].reactions).toBeUndefined();
	expect(entities[serverMessageId(2)].mentions).toBeUndefined();
	expect(entities[serverMessageId(2)].attachments).toBeUndefined();
	expect(entities[serverMessageId(2)].references).toBeUndefined();
});

it('scopes loaders to their topic and clears them after overlapping success and failure', () => {
	const { store } = setup();
	const topic = { clanId: 'clan', channelId: 'channel', topicId: 'topic' };
	const channel = { clanId: 'clan', channelId: 'channel' };
	store.dispatch(fetchMessages.pending('channel-fetch', channel));
	expect(selectMessageIsLoadingByChannelId(store.getState() as any, 'topic')).toBe(false);
	store.dispatch(fetchMessages.pending('topic-fetch', topic));
	store.dispatch(fetchMessages.pending('topic-fetch-2', topic));
	store.dispatch(fetchMessages.fulfilled({ messages: [] } as any, 'topic-fetch', topic));
	expect(selectMessageIsLoadingByChannelId(store.getState() as any, 'topic')).toBe(true);
	store.dispatch(fetchMessages.rejected(new Error('offline'), 'topic-fetch-2', topic));
	expect(selectMessageIsLoadingByChannelId(store.getState() as any, 'topic')).toBe(false);
	expect(selectMessageIsLoadingByChannelId(store.getState() as any, 'channel')).toBe(true);
});

it('does not return parent channel messages from a topic cache lookup', async () => {
	const { store, client, mezon } = setup();
	jest.mocked(shouldForceApiCall).mockReturnValue(false);
	store.dispatch(messagesActions.addOneMessage({ ...serverReply(1), channel_id: 'channel' } as any));
	client.listChannelMessages.mockResolvedValue({ messages: [serverReply(2)] });
	const result = await fetchMessagesCached(store.getState as any, mezon as any, 'clan', 'channel', '0', undefined, 'topic');
	expect(client.listChannelMessages).toHaveBeenCalled();
	expect(result.messages).toEqual([serverReply(2)]);
});

it.each([undefined, 'topic'])('inserts a placeholder before session or presign resolves in %s', async (topicId) => {
	const presign = deferred<(typeof prepared)[]>();
	jest.mocked(generatePathAttachments).mockReturnValue(presign.promise);
	const { store, client } = setup();
	const request = store.dispatch(sendMessage({ ...payload, topicId, anonymous: true }));
	const key = topicId || 'channel';
	const [id] = store.getState().messages.channelMessages[key].ids;
	expect(store.getState().messages.channelMessages[key].entities[id]).toMatchObject({
		isSending: true,
		attachments: [expect.objectContaining({ local_source: 'blob:independent-preview' })]
	});
	expect(client.writeChatMessage).not.toHaveBeenCalled();
	await Promise.resolve();
	expect(generatePathAttachments).toHaveBeenCalled();
	expect(store.getState().messages.channelViewPortMessageIds[key]).toEqual([id]);
	presign.resolve([prepared]);
	await request.unwrap();
	expect(store.getState().messages.channelMessages[key].ids).toEqual(['900']);
	expect(store.getState().messages.channelViewPortMessageIds[key]).toEqual(['900']);
	expect(store.getState().messages.queueSending).toEqual({});
	expect(store.getState().messages.channelMessages[key].entities['900'].isSending).toBe(false);
});

it('keeps the real avatar off an anonymous message so a reply cannot quote it', async () => {
	const acknowledgement = deferred<{ message_id: string }>();
	const { store, client } = setup();
	client.writeChatMessage.mockReturnValue(acknowledgement.promise);
	const request = store.dispatch(
		sendMessage({ ...payload, clanId: '1', content: { t: 'hi' }, attachments: [], avatar: 'https://cdn.example/real.png', anonymous: true })
	);
	const [id] = store.getState().messages.channelMessages.channel.ids;
	expect(store.getState().messages.channelMessages.channel.entities[id].clan_avatar).toBeUndefined();
	await new Promise(setImmediate);
	const persona = { username: 'hoicham', avatar: 'https://cdn.example/persona.webp' };
	store.dispatch(
		messagesActions.newMessage({ id: '900', channel_id: 'channel', code: 0, content: { t: 'hi' }, create_time_seconds: 1, ...persona } as any)
	);
	acknowledgement.resolve({ message_id: '900' });
	await request.unwrap();
	const message = store.getState().messages.channelMessages.channel.entities['900'];
	expect(message).toMatchObject(persona);
	expect(message.clan_avatar).toBeUndefined();
});

it('keeps a topic placeholder throughout upload and sends the real channel and topic IDs', async () => {
	const upload = deferred<string[]>();
	jest.mocked(getWebUploadedAttachments).mockReturnValue(upload.promise);
	const { store, client } = setup();
	const request = store.dispatch(handleSendTopic({ ...payload, topicId: 'topic' }));
	const [id] = store.getState().messages.channelMessages.topic.ids;
	await new Promise(setImmediate);
	expect(getWebUploadedAttachments).toHaveBeenCalled();
	expect(client.writeChatMessage).not.toHaveBeenCalled();
	expect(store.getState().messages.channelMessages.topic.entities[id].isSending).toBe(true);
	expect(store.getState().messages.channelMessages.channel).toBeUndefined();
	upload.resolve(['photo']);
	await request.unwrap();
	const args = client.writeChatMessage.mock.calls[0];
	expect(args[2]).toBe('channel');
	expect(args[13]).toBe('topic');
	expect(args[5]).not.toHaveProperty('presign_finish');
	expect(args[7][0]).not.toHaveProperty('uploadPath');
	expect(args[7][0]).not.toHaveProperty('local_source');
	expect(store.getState().messages.channelMessages.topic.entities['900']).toMatchObject({
		isSending: false,
		topic_id: 'topic',
		attachments: [expect.objectContaining({ url: prepared.url, local_source: 'blob:independent-preview' })]
	});
});

it.each([false, true])('keeps new topic history complete during the first send (attachment: %s)', async (withAttachment) => {
	const acknowledgement = deferred<{ message_id: string }>();
	const { store, client } = setup();
	client.writeChatMessage.mockReturnValue(acknowledgement.promise);
	const request = store.dispatch(
		handleSendTopic({
			...payload,
			content: { t: 'First reply' },
			attachments: withAttachment ? [attachment] : [],
			topicId: 'topic',
			isFirstTopicMessage: true
		})
	);
	const [id] = store.getState().messages.channelMessages.topic.ids;
	expect(store.getState().messages.firstMessageId.topic).toBe(id);
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'topic')).toBe(false);
	// Initial history can still be empty before the first reply reaches the server.
	store.dispatch(
		fetchMessages.fulfilled({ messages: [], toPresent: true } as any, 'fetch', {
			channelId: 'channel',
			clanId: 'clan',
			topicId: 'topic',
			toPresent: true
		})
	);
	expect(store.getState().messages.channelViewPortMessageIds.topic).toEqual([id]);
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'topic')).toBe(false);
	acknowledgement.resolve({ message_id: '900' });
	await request.unwrap();
	expect(store.getState().messages.firstMessageId.topic).toBe('900');
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'topic')).toBe(false);
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'channel')).toBe(true);
});

it('preserves the new topic history boundary after a failed first send is retried', async () => {
	const { store } = setup();
	jest.mocked(generatePathAttachments).mockRejectedValueOnce(new Error('offline'));
	await expect(store.dispatch(handleSendTopic({ ...payload, topicId: 'topic', isFirstTopicMessage: true })).unwrap()).rejects.toMatchObject({
		message: 'offline'
	});
	const [id] = store.getState().messages.channelMessages.topic.ids;
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'topic')).toBe(false);
	await store.dispatch(resendMessage({ channelId: 'topic', messageId: id })).unwrap();
	expect(store.getState().messages.firstMessageId.topic).toBe('900');
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'topic')).toBe(false);
});

it('does not assume an existing topic with uncached history has no older replies', async () => {
	const { store } = setup();
	await store.dispatch(handleSendTopic({ ...payload, topicId: 'existing-topic' })).unwrap();
	expect(selectHasMoreMessageByChannelId(store.getState() as any, 'existing-topic')).toBe(true);
});

describe('outgoing preview scope', () => {
	const url = 'https://mezon.ai/invite/1234567890123456789?qr=1';
	const link = (text: string) => ({ t: `see ${text}`, mk: [{ type: EBacktickType.LINK, s: 4, e: 4 + text.length }] });
	const formatted = { t: 'hello', mk: [{ type: EBacktickType.BOLD, s: 0, e: 5 }] };
	const draft = (channel_id: string) => ({ url, channel_id, index: 0, image: '', title: 'QR' });

	afterEach(() => {
		jest.mocked(selectOgpData).mockReset();
		jest.mocked(selectOgpPreview).mockReset();
	});

	it.each([
		{ scope: 'channel', content: formatted },
		{ scope: 'channel', content: link(url) },
		{ scope: 'CREATING_TOPIC', content: link(url) },
		{ scope: 'topic', content: formatted },
		{ scope: 'topic', content: link(`${url}&other=1`) }
	])('does not attach unrelated $scope previews to an existing topic (case $#)', async ({ scope, content }) => {
		const { store, client } = setup();
		jest.mocked(selectOgpData).mockReturnValue(draft(scope));
		jest.mocked(selectOgpPreview).mockReturnValue(draft(scope));
		await store.dispatch(handleSendTopic({ ...payload, attachments: [], content, topicId: 'topic' })).unwrap();
		expect(client.writeChatMessage.mock.calls[0][5].mk).toEqual(content.mk);
		expect(fetchOgpPreview).not.toHaveBeenCalled();
	});

	it.each(['CREATING_TOPIC', 'topic'])('attaches the matching %s link at its current position once', async (scope) => {
		const { store, client } = setup();
		jest.mocked(selectOgpData).mockReturnValue(draft(scope));
		jest.mocked(selectOgpPreview).mockReturnValue(draft(scope));
		const content = link(url);
		await store
			.dispatch(handleSendTopic({ ...payload, attachments: [], content, topicId: 'topic', isFirstTopicMessage: scope === 'CREATING_TOPIC' }))
			.unwrap();
		expect(client.writeChatMessage.mock.calls[0][5].mk).toEqual([
			...content.mk,
			expect.objectContaining({ type: EBacktickType.OGP_PREVIEW, url, index: 4 })
		]);
		expect(fetchOgpPreview).not.toHaveBeenCalled();
	});

	it('uses the current link position without fetching a second preview in the same channel', async () => {
		const { store, client } = setup();
		jest.mocked(selectOgpData).mockReturnValue(draft('channel'));
		jest.mocked(selectOgpPreview).mockReturnValue(draft('channel'));
		const content = link(url);
		await store.dispatch(sendMessage({ ...payload, attachments: [], content })).unwrap();
		expect(client.writeChatMessage.mock.calls[0][5].mk).toEqual([
			...content.mk,
			expect.objectContaining({ type: EBacktickType.OGP_PREVIEW, url, index: 4 })
		]);
		expect(fetchOgpPreview).not.toHaveBeenCalled();
	});

	it('does not attach a stale QR to a formatted message in the same channel', async () => {
		const { store, client } = setup();
		jest.mocked(selectOgpData).mockReturnValueOnce(draft('channel'));
		await store.dispatch(sendMessage({ ...payload, attachments: [], content: formatted })).unwrap();
		expect(client.writeChatMessage.mock.calls[0][5].mk).toEqual(formatted.mk);
	});
});

it('keeps the caller message code on a topic send so a buzz reaches the topic', async () => {
	const { store, client } = setup();
	await store.dispatch(handleSendTopic({ ...payload, content: { t: 'Buzz' }, attachments: [], topicId: 'topic', code: 8 })).unwrap();
	const args = client.writeChatMessage.mock.calls[0];
	expect(args[12]).toBe(8);
	expect(args[13]).toBe('topic');
});

it.each(['presign', 'upload'])('marks a topic send as failed on %s failure and can retry it', async (stage) => {
	const { store, client } = setup();
	const failedStage = stage === 'presign' ? jest.mocked(generatePathAttachments) : jest.mocked(getWebUploadedAttachments);
	failedStage.mockRejectedValueOnce(new Error('offline'));
	await expect(store.dispatch(handleSendTopic({ ...payload, topicId: 'topic' })).unwrap()).rejects.toMatchObject({ message: 'offline' });
	const [id] = store.getState().messages.channelMessages.topic.ids;
	expect(store.getState().messages.channelMessages.topic.entities[id]).toMatchObject({
		isSending: false,
		isError: true,
		originalSendPayload: { channelId: 'channel', topicId: 'topic', attachments: [attachment] }
	});
	expect(client.writeChatMessage).not.toHaveBeenCalled();
	expect(store.getState().messages.queueSending).toEqual({});
	await store.dispatch(resendMessage({ channelId: 'topic', messageId: id })).unwrap();
	expect(store.getState().messages.channelMessages.topic.ids).toEqual(['900']);
});

it('keeps the optimistic topic row when the initial history fetch finishes', async () => {
	const presign = deferred<(typeof prepared)[]>();
	jest.mocked(generatePathAttachments).mockReturnValue(presign.promise);
	const { store } = setup();
	const request = store.dispatch(handleSendTopic({ ...payload, topicId: 'topic' }));
	const [id] = store.getState().messages.channelMessages.topic.ids;
	store.dispatch(
		fetchMessages.fulfilled(
			{
				messages: [{ id: '1', channel_id: 'topic', code: 0, content: {}, create_time_seconds: 1 } as any],
				toPresent: true
			} as any,
			'fetch',
			{ channelId: 'channel', clanId: 'clan', topicId: 'topic', toPresent: true }
		)
	);
	expect(store.getState().messages.channelMessages.topic.entities[id].isSending).toBe(true);
	expect(store.getState().messages.channelViewPortMessageIds.topic).toContain(id);
	presign.resolve([prepared]);
	await request.unwrap();
	expect(store.getState().messages.channelViewPortMessageIds.topic).toEqual(['1', '900']);
});

it('reconciles an acknowledgement without duplicate viewport IDs if an echo already arrived', () => {
	const { store } = setup();
	const message = { id: '1', channel_id: 'topic', code: 0, create_time_seconds: 1, isSending: true } as any;
	store.dispatch(messagesActions.addOneMessage(message));
	store.dispatch(messagesActions.addQueueSending('1'));
	store.dispatch(messagesActions.setViewportIds({ channelId: 'topic', viewportIds: ['1', '900'] }));
	store.dispatch(messagesActions.addOneMessage({ ...message, id: '900', isSending: false }));
	store.dispatch(messagesActions.confirmSentMessage({ channelId: 'topic', fakeId: '1', message: { ...message, id: '900', isSending: false } }));
	expect(store.getState().messages.channelMessages.topic.ids).toEqual(['900']);
	expect(store.getState().messages.channelViewPortMessageIds.topic).toEqual(['900']);
	expect(store.getState().messages.queueSending).toEqual({});
});

it('shows the channel placeholder before presign and retains upload gating after acknowledgement', async () => {
	const presign = deferred<(typeof prepared)[]>();
	const upload = deferred<string[]>();
	jest.mocked(generatePathAttachments).mockReturnValue(presign.promise);
	jest.mocked(getWebUploadedAttachments).mockReturnValue(upload.promise);
	const { store, client } = setup();
	const request = store.dispatch(sendMessage(payload));
	const [id] = store.getState().messages.channelMessages.channel.ids;
	expect(store.getState().messages.channelMessages.channel.entities[id].isSending).toBe(true);
	expect(client.writeChatMessage).not.toHaveBeenCalled();
	presign.resolve([prepared]);
	await new Promise(setImmediate);
	expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
	expect(client.writeChatMessage.mock.calls[0][5]).toMatchObject({ presign_finish: [] });
	expect(store.getState().messages.channelMessages.channel.entities['900']).toMatchObject({
		content: { presign_finish: [] },
		attachments: [expect.objectContaining({ local_source: 'blob:independent-preview' })]
	});
	expect(client.updateChannelMessage).not.toHaveBeenCalled();
	upload.resolve(['photo']);
	await request.unwrap();
	await new Promise(setImmediate);
	expect(client.updateChannelMessage.mock.calls[0][5]).toBe('900');
	expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toMatchObject({ presign_finish: ['photo'] });
	expect(store.getState().messages.channelViewPortMessageIds.channel).toEqual(['900']);
	expect(client.writeChatMessage.mock.calls[0][5]).not.toHaveProperty('presign_ingest');
	expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).not.toHaveProperty('presign_ingest');
});

describe('a video sent through the file ingest', () => {
	const video = { ...attachment, filename: 'clip.mp4', filetype: 'video/mp4' };
	const preparedVideo = {
		...prepared,
		filename: 'clip.mp4',
		filetype: 'video',
		url: 'https://cdn.example/1846031000000002001_clip.mp4',
		uploadName: '0000000000031031/1846031000000002001_clip.mp4'
	};
	const key = '1846031000000002001_clip';

	beforeEach(() => {
		jest.mocked(generatePathAttachments).mockImplementation(async (_client, _session, _attachments, _channelId, ingest) => [
			ingest ? { ...preparedVideo, ingestUrl: 'https://ingest.example/clip.mp4' } : preparedVideo
		]);
		jest.mocked(getPresignIngestKeys).mockImplementation((prepared = []) => (prepared.some((video) => 'ingestUrl' in video) ? [key] : []));
		jest.mocked(getWebUploadedAttachments).mockResolvedValue([key]);
	});

	it('is marked with presign_ingest next to presign_finish, on the message and on its presign_finish edit', async () => {
		const { store, client } = setup();
		await store.dispatch(sendMessage({ ...payload, content: { t: 'look' }, attachments: [video] })).unwrap();
		await new Promise(setImmediate);

		expect(jest.mocked(generatePathAttachments).mock.calls[0][4]).toBe(true);
		expect(client.writeChatMessage.mock.calls[0][5]).toEqual({ t: 'look', presign_finish: [], presign_ingest: [key] });
		expect(store.getState().messages.channelMessages.channel.entities['900'].content).toEqual({
			t: 'look',
			presign_finish: [],
			presign_ingest: [key]
		});
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'look', presign_finish: [key], presign_ingest: [key] });
	});

	it.each([
		['topic', { topicId: 'topic' }],
		['thread', { mode: ChannelStreamMode.STREAM_MODE_THREAD }],
		['anonymous', { anonymous: true }]
	])('in a %s keeps the direct upload, done before the message is posted', async (_scope, extra) => {
		const upload = deferred<string[]>();
		jest.mocked(getWebUploadedAttachments).mockReturnValue(upload.promise);
		const { store, client } = setup();
		const request = store.dispatch(sendMessage({ ...payload, content: { t: 'look' }, attachments: [video], ...extra }));
		await new Promise(setImmediate);
		expect(jest.mocked(generatePathAttachments).mock.calls[0][4]).toBe(false);
		expect(getWebUploadedAttachments).toHaveBeenCalled();
		expect(client.writeChatMessage).not.toHaveBeenCalled();

		upload.resolve([key]);
		await request.unwrap();

		expect(client.writeChatMessage.mock.calls[0][5]).toEqual({ t: 'look' });
		expect(client.updateChannelMessage).not.toHaveBeenCalled();
	});

	it('reports the upload progress into the store until the upload ends', async () => {
		const upload = deferred<string[]>();
		jest.mocked(getWebUploadedAttachments).mockImplementation(async ({ onProgress }) => {
			onProgress?.(key, 0.25);
			onProgress?.(key, 1);
			return upload.promise;
		});
		const { store } = setup();
		const request = store.dispatch(sendMessage({ ...payload, attachments: [video] }));
		await new Promise(setImmediate);
		expect(selectAttachmentUploadProgress(store.getState() as any, key)).toBe(1);
		expect(selectAttachmentUploadProgress(store.getState() as any, undefined)).toBeUndefined();

		upload.resolve([key]);
		await request.unwrap();
		await new Promise(setImmediate);
		expect(selectAttachmentUploadProgress(store.getState() as any, key)).toBeUndefined();
		expect(store.getState().messages.attachmentUploadProgress).toEqual({});
	});

	it('keeps the upload finishing until its presign_finish edit is saved', async () => {
		const { store, client } = setup();
		const saved = deferred<unknown>();
		client.updateChannelMessage.mockReturnValue(saved.promise);
		await store.dispatch(sendMessage({ ...payload, attachments: [video] })).unwrap();
		await new Promise(setImmediate);
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(1);
		expect(selectAttachmentUploadProgress(store.getState() as any, key)).toBe(1);

		saved.resolve({});
		await new Promise(setImmediate);
		expect(store.getState().messages.attachmentUploadProgress).toEqual({});
	});

	it('forgets the progress of a failed upload, drops it from disk and marks it failed', async () => {
		jest.mocked(getWebUploadedAttachments).mockImplementation(async ({ onProgress }) => {
			onProgress?.(key, 0.5);
			throw new Error('The file ingest answered 409');
		});
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const { store, client } = setup();
		await store.dispatch(sendMessage({ ...payload, attachments: [video] })).unwrap();
		await new Promise(setImmediate);
		expect(store.getState().messages.attachmentUploadProgress).toEqual({});
		expect(deletePendingUpload).toHaveBeenCalledWith('900');
		expect(jest.mocked(deletePendingUpload).mock.invocationCallOrder[0]).toBeLessThan(client.updateChannelMessage.mock.invocationCallOrder[0]);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({
			presign_finish: [],
			presign_ingest: [key],
			presign_failed: [key]
		});
	});

	it('keeps the marker through later edits, as it keeps presign_finish', async () => {
		const { store } = setup();
		await store.dispatch(sendMessage({ ...payload, content: { t: 'look' }, attachments: [video] })).unwrap();
		const edit = (content: unknown) =>
			store.dispatch(messagesActions.newMessage({ id: '900', channel_id: 'channel', code: 1, content, attachments: [preparedVideo] } as any));

		edit({ t: 'edited' });
		expect(store.getState().messages.channelMessages.channel.entities['900'].content).toEqual({
			t: 'edited',
			presign_finish: [],
			presign_ingest: [key]
		});

		edit({ t: 'edited', presign_finish: [key] });
		expect(store.getState().messages.channelMessages.channel.entities['900'].content).toEqual({
			t: 'edited',
			presign_finish: [key],
			presign_ingest: [key]
		});
	});
});

it('keeps the upload on disk until its presign_finish edit is saved', async () => {
	const file = new Blob(['photo']);
	jest.mocked(generatePathAttachments).mockResolvedValueOnce([{ ...prepared, _sourceFile: file } as typeof prepared]);
	const { store } = setup();
	await store.dispatch(sendMessage(payload)).unwrap();
	await new Promise(setImmediate);

	expect(savePendingUpload).toHaveBeenCalledWith(
		expect.objectContaining({ messageId: '900', channelId: 'channel', content: { presign_finish: [] }, attachments: [prepared] }),
		[file]
	);
	expect(updatePendingUpload).toHaveBeenCalledWith('900', { presignFinish: ['photo'] });
	expect(deletePendingUpload).toHaveBeenCalledWith('900');
});

it('patches presign_finish onto the message as the store holds it now, with its mentions, without fetching it', async () => {
	const { store, client } = setup();
	const mentions = [{ user_id: 'friend', s: 0, e: 7 }];
	const upload = deferred<string[]>();
	jest.mocked(getWebUploadedAttachments).mockReturnValueOnce(upload.promise);
	const request = store.dispatch(sendMessage({ ...payload, content: { t: 'typo' } }));
	await new Promise(setImmediate);
	store.dispatch(
		messagesActions.newMessage({ id: '900', channel_id: 'channel', code: 1, content: { t: 'edited', presign_finish: [] }, mentions } as any)
	);
	upload.resolve(['photo']);
	await request.unwrap();
	await new Promise(setImmediate);

	expect(client.listChannelMessages).not.toHaveBeenCalled();
	expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'edited', presign_finish: ['photo'] });
	expect(client.updateChannelMessage.mock.calls[0][7]).toEqual(mentions);
});

it('waits for the socket before it patches presign_finish', async () => {
	const socket = deferred<unknown>();
	const { store, client, mezon } = setup();
	jest.mocked(ensureSocket)
		.mockImplementationOnce(async () => mezon as never)
		.mockImplementationOnce(async () => {
			await socket.promise;
			return mezon as never;
		});
	await store.dispatch(sendMessage(payload)).unwrap();
	await new Promise(setImmediate);
	expect(ensureSocket).toHaveBeenCalledTimes(2);
	expect(client.updateChannelMessage).not.toHaveBeenCalled();

	socket.resolve(undefined);
	await new Promise(setImmediate);
	expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ presign_finish: ['photo'] });
});

it('heals a row that missed its presign_failed edit when the message is refetched', async () => {
	jest.mocked(getWebUploadedAttachments).mockRejectedValueOnce(new Error('The direct upload failed'));
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
	const { store, client } = setup();
	await store.dispatch(sendMessage(payload)).unwrap();
	await new Promise(setImmediate);
	const failed = JSON.parse(client.updateChannelMessage.mock.calls[0][6]);
	expect(failed).toEqual({ presign_finish: [], presign_failed: ['photo'] });
	expect(store.getState().messages.channelMessages.channel.entities['900'].content).toEqual({ presign_finish: [] });

	client.listChannelMessages.mockResolvedValue({ messages: [{ id: '900', content: JSON.stringify(failed) }] });
	await store.dispatch(messagesActions.refreshPresignMessage({ clanId: 'clan', channelId: 'channel', messageId: '900' })).unwrap();

	expect(client.listChannelMessages).toHaveBeenLastCalledWith({}, 'clan', 'channel', '900', 1, 1, undefined);
	expect(store.getState().messages.channelMessages.channel.entities['900'].content).toEqual({ presign_finish: [], presign_failed: ['photo'] });
});

describe('an upload left behind by a closed tab', () => {
	const file = new Blob(['photo']);
	const pending = {
		messageId: '700',
		userId: 'user',
		clanId: 'clan',
		channelId: 'channel',
		mode: 2,
		isPublic: true,
		content: { t: 'look', presign_finish: [] },
		attachments: [prepared],
		createTimeSeconds: 1234,
		aliveAt: Date.now(),
		files: [file]
	};
	const resume = async (upload: Partial<typeof pending> & { presignFinish?: string[] }) => {
		const record = { ...pending, ...upload };
		jest.mocked(getPendingUploads).mockResolvedValueOnce([{ ...record, files: undefined }]);
		jest.mocked(getPendingUpload).mockImplementation(async (messageId) => (messageId === record.messageId ? record : undefined));
		const { store, client } = setup();
		await store.dispatch(messagesActions.resumePendingUploads()).unwrap();
		return client;
	};

	it('carries on uploading within ten minutes of the tab going away', async () => {
		jest.mocked(getMessageCreateTimeSeconds).mockReturnValueOnce(undefined);
		const client = await resume({ aliveAt: Date.now() - 9 * 60 * 1000 });

		expect(jest.mocked(getWebUploadedAttachments).mock.calls[0][0].attachments[0]).toMatchObject({ ...prepared, _sourceFile: file });
		expect(client.updateChannelMessage.mock.calls[0][5]).toBe('700');
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'look', presign_finish: ['photo'] });
		expect(client.updateChannelMessage.mock.calls[0][9]).toBe(1234);
		expect(deletePendingUpload).toHaveBeenCalledWith('700');
	});

	it('fetches the message for the presign patch, since the store does not hold it after a reload', async () => {
		const mentions = [{ user_id: 'friend', s: 0, e: 7 }];
		const record = { ...pending, messageId: '710', aliveAt: 0, presignFinish: ['photo'] };
		jest.mocked(getPendingUploads).mockResolvedValueOnce([record]);
		jest.mocked(getPendingUpload).mockResolvedValueOnce(record);
		const { store, client } = setup();
		client.listChannelMessages.mockResolvedValue({
			messages: [{ id: '710', content: JSON.stringify({ t: 'edited', presign_finish: [] }), mentions }]
		});
		await store.dispatch(messagesActions.resumePendingUploads()).unwrap();

		expect(client.listChannelMessages).toHaveBeenCalledWith({}, 'clan', 'channel', '710', Direction_Mode.AFTER_TIMESTAMP, 1);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'edited', presign_finish: ['photo'] });
		expect(client.updateChannelMessage.mock.calls[0][7]).toBe(mentions);
	});

	describe('with a video sent through the file ingest', () => {
		const video = {
			...prepared,
			filename: 'clip.mp4',
			filetype: 'video',
			uploadName: 'clip.mp4',
			uploadPath: 'https://upload.example/clip',
			ingestUrl: 'https://ingest.example/clip'
		};

		it.each([
			['the tab has been gone ten minutes', { messageId: '711', aliveAt: Date.now() - 11 * 60 * 1000 }],
			['its file never reached the disk', { messageId: '712', files: undefined }],
			['the tab went away within ten minutes', { messageId: '713' }]
		])('finishes a video the ingest already stored when %s, without uploading it again', async (_when, upload) => {
			jest.mocked(getStoredIngestKeys).mockResolvedValueOnce(['clip']);
			const client = await resume({ attachments: [video], ...upload });

			expect(getStoredIngestKeys).toHaveBeenCalledWith([video]);
			expect(getWebUploadedAttachments).not.toHaveBeenCalled();
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'look', presign_finish: ['clip'] });
			expect(deletePendingUpload).toHaveBeenCalledWith(upload.messageId);
		});

		it('marks a video the ingest did not store failed once the tab has been gone ten minutes', async () => {
			const client = await resume({ messageId: '714', attachments: [video], aliveAt: Date.now() - 11 * 60 * 1000 });

			expect(getWebUploadedAttachments).not.toHaveBeenCalled();
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'look', presign_finish: [], presign_failed: ['clip'] });
		});

		it('uploads only what the ingest did not store, finishing both', async () => {
			jest.mocked(getStoredIngestKeys).mockResolvedValueOnce(['clip']);
			const client = await resume({ messageId: '715', attachments: [video, prepared], files: [undefined, file] as never });

			expect(jest.mocked(getWebUploadedAttachments).mock.calls[0][0].attachments).toEqual([{ ...prepared, _sourceFile: file }]);
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'look', presign_finish: ['clip', 'photo'] });
		});

		it('finishes the stored video and fails the rest when the rest cannot be uploaded any more', async () => {
			jest.mocked(getStoredIngestKeys).mockResolvedValueOnce(['clip']);
			const client = await resume({ messageId: '716', attachments: [video, prepared], aliveAt: Date.now() - 11 * 60 * 1000 });

			expect(getWebUploadedAttachments).not.toHaveBeenCalled();
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({
				t: 'look',
				presign_finish: ['clip'],
				presign_failed: ['photo']
			});
		});

		it('does not ask the ingest about an upload that finished before the tab went away', async () => {
			await resume({ messageId: '717', attachments: [video], aliveAt: 0, presignFinish: ['clip'] });

			expect(getStoredIngestKeys).not.toHaveBeenCalled();
		});
	});

	describe('with multipart files partially uploaded before reload', () => {
		const mpOne = {
			...prepared,
			filename: 'one.zip',
			filetype: 'application/zip',
			size: 16 * 1024 * 1024,
			uploadName: '0000000000031031/1846031000000002001_one.zip',
			uploadPath: 'https://upload.example/one-part-1',
			multipart: {
				uploadId: 'mp-1',
				urls: ['https://upload.example/one-part-1', 'https://upload.example/one-part-2'],
				filename: '0000000000031031/1846031000000002001_one.zip',
				partSize: 10 * 1024 * 1024,
				mimeType: 'application/zip'
			}
		};
		const mpTwo = {
			...prepared,
			filename: 'two.zip',
			filetype: 'application/zip',
			size: 16 * 1024 * 1024,
			uploadName: '0000000000031031/1846031000000002002_two.zip',
			uploadPath: 'https://upload.example/two-part-1',
			multipart: {
				uploadId: 'mp-2',
				urls: ['https://upload.example/two-part-1', 'https://upload.example/two-part-2'],
				filename: '0000000000031031/1846031000000002002_two.zip',
				partSize: 10 * 1024 * 1024,
				mimeType: 'application/zip'
			}
		};
		const keyOne = '1846031000000002001_one';
		const keyTwo = '1846031000000002002_two';

		it('skips multipart files already recorded in uploadedKeys and uploads only the remaining file', async () => {
			jest.mocked(getWebUploadedAttachments).mockResolvedValueOnce([keyTwo]);
			const client = await resume({
				messageId: '720',
				attachments: [mpOne, mpTwo],
				uploadedKeys: [keyOne],
				files: [undefined, file] as never
			} as Partial<typeof pending> & { uploadedKeys?: string[] });

			expect(jest.mocked(getWebUploadedAttachments).mock.calls[0][0].attachments).toEqual([{ ...mpTwo, _sourceFile: file }]);
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({
				t: 'look',
				presign_finish: [keyOne, keyTwo]
			});
		});

		it('finishes recorded multipart files and fails the rest when the upload cannot resume', async () => {
			const client = await resume({
				messageId: '721',
				attachments: [mpOne, mpTwo],
				uploadedKeys: [keyOne],
				aliveAt: Date.now() - 11 * 60 * 1000
			} as Partial<typeof pending> & { uploadedKeys?: string[] });

			expect(getWebUploadedAttachments).not.toHaveBeenCalled();
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({
				t: 'look',
				presign_finish: [keyOne],
				presign_failed: [keyTwo]
			});
		});

		it('skips uploading completely when all multipart files are already in uploadedKeys', async () => {
			const client = await resume({
				messageId: '722',
				attachments: [mpOne, mpTwo],
				uploadedKeys: [keyOne, keyTwo],
				files: undefined
			} as Partial<typeof pending> & { uploadedKeys?: string[] });

			expect(getWebUploadedAttachments).not.toHaveBeenCalled();
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({
				t: 'look',
				presign_finish: [keyOne, keyTwo]
			});
		});
	});

	it.each([
		['the tab has been gone ten minutes', { messageId: '701', aliveAt: Date.now() - 11 * 60 * 1000 }],
		['its file never reached the disk', { messageId: '702', files: undefined }]
	])('marks the upload failed when %s', async (_reason, upload) => {
		const client = await resume(upload);

		expect(getWebUploadedAttachments).not.toHaveBeenCalled();
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'look', presign_finish: [], presign_failed: ['photo'] });
		expect(deletePendingUpload).toHaveBeenCalledWith(upload.messageId);
		expect(jest.mocked(deletePendingUpload).mock.invocationCallOrder[0]).toBeLessThan(client.updateChannelMessage.mock.invocationCallOrder[0]);
	});

	it.each([
		['still within ten minutes', { messageId: '706', aliveAt: Date.now() }, false],
		['gone over ten minutes', { messageId: '707', aliveAt: Date.now() - 11 * 60 * 1000 }, true],
		['saved before uploads were tied to a user', { messageId: '708', userId: undefined, aliveAt: 0 }, true]
	])('leaves an upload of another account alone, deleting it only once %s', async (_when, upload, deleted) => {
		const client = await resume({ ...upload, userId: 'userId' in upload ? upload.userId : 'someone-else' } as Partial<typeof pending>);

		expect(holdPendingUploadLock).not.toHaveBeenCalled();
		expect(getWebUploadedAttachments).not.toHaveBeenCalled();
		expect(client.updateChannelMessage).not.toHaveBeenCalled();
		expect(jest.mocked(deletePendingUpload).mock.calls).toEqual(deleted ? [[upload.messageId]] : []);
	});

	it('skips an upload that another tab finished while this one waited for the lock', async () => {
		jest.mocked(getPendingUploads).mockResolvedValueOnce([{ ...pending, messageId: '709' }]);
		jest.mocked(getPendingUpload).mockResolvedValue(undefined);
		const { store, client } = setup();
		await store.dispatch(messagesActions.resumePendingUploads()).unwrap();

		expect(getPendingUpload).toHaveBeenCalledWith('709');
		expect(getWebUploadedAttachments).not.toHaveBeenCalled();
		expect(client.updateChannelMessage).not.toHaveBeenCalled();
	});

	it('marks the upload failed when the resumed upload fails', async () => {
		jest.mocked(getWebUploadedAttachments).mockRejectedValueOnce(new Error('The direct upload failed'));
		const client = await resume({ messageId: '703' });

		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'look', presign_finish: [], presign_failed: ['photo'] });
	});

	it('only saves the edit of an upload that finished before the tab went away', async () => {
		const client = await resume({ messageId: '704', aliveAt: 0, presignFinish: ['photo'] });

		expect(getWebUploadedAttachments).not.toHaveBeenCalled();
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ t: 'look', presign_finish: ['photo'] });
	});

	it('leaves an upload that another tab is still running', async () => {
		jest.mocked(holdPendingUploadLock).mockResolvedValueOnce(undefined);
		const client = await resume({ messageId: '705' });

		expect(getWebUploadedAttachments).not.toHaveBeenCalled();
		expect(client.updateChannelMessage).not.toHaveBeenCalled();
		expect(deletePendingUpload).not.toHaveBeenCalled();
	});
});

it('keeps the topic ID on the HTTP fallback', async () => {
	const { store, client } = setup();
	client.writeChatMessage.mockRejectedValue('Socket connection has not been established yet.');
	await store.dispatch(handleSendTopic({ ...payload, topicId: 'topic' })).unwrap();
	expect(client.sendChannelMessageApi.mock.calls[0][2]).toBe('channel');
	expect(client.sendChannelMessageApi.mock.calls[0][13]).toBe('topic');
	expect(store.getState().messages.channelMessages.topic.ids).toEqual(['901']);
});

describe('a send the socket does not acknowledge', () => {
	const text = { ...payload, attachments: [], content: { t: 'hi' } };

	it.each([
		['the socket timeout', 'The socket timed out while waiting for a response.'],
		['the request timeout', new Error('Request timed out.')]
	])('is never sent a second time after %s, since the server may already hold it', async (_label, timeout) => {
		const { store, client } = setup();
		client.writeChatMessage.mockRejectedValue(timeout);

		await expect(store.dispatch(sendMessage(text)).unwrap()).rejects.toMatchObject({ name: 'SocketTimeoutError' });

		expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
		expect(client.sendChannelMessage).not.toHaveBeenCalled();
		expect(client.sendChannelMessageApi).not.toHaveBeenCalled();
		const [id] = store.getState().messages.channelMessages.channel.ids;
		expect(store.getState().messages.channelMessages.channel.entities[id]).toMatchObject({ isError: true, isSending: false });
	});

	it('goes over HTTP exactly once when the socket closed before the message left', async () => {
		const { store, client } = setup();
		client.writeChatMessage.mockRejectedValue('Socket connection has not been established yet.');
		client.sendChannelMessageApi.mockRejectedValue(new Error('offline'));

		await expect(store.dispatch(sendMessage(text)).unwrap()).rejects.toMatchObject({ message: 'offline' });

		expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
		expect(client.sendChannelMessageApi).toHaveBeenCalledTimes(1);
		expect(client.sendChannelMessage).not.toHaveBeenCalled();
	});

	it('retries once over the socket when the server rejected the send', async () => {
		const { store, client } = setup();
		client.writeChatMessage.mockRejectedValueOnce({ code: 13, error: 'internal' }).mockResolvedValueOnce({ message_id: '900' });

		await store.dispatch(sendMessage(text)).unwrap();

		expect(client.writeChatMessage).toHaveBeenCalledTimes(2);
		expect(client.sendChannelMessage).not.toHaveBeenCalled();
		expect(client.sendChannelMessageApi).not.toHaveBeenCalled();
		expect(store.getState().messages.channelMessages.channel.ids).toEqual(['900']);
	});

	it('goes over HTTP when the socket refused a channel it has not joined yet', async () => {
		const { store, client } = setup();
		client.writeChatMessage.mockRejectedValue({ code: 3, error: { code: 403, message: 'Must join channel before sending messages' } });

		await store.dispatch(sendMessage(text)).unwrap();

		expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
		expect(client.sendChannelMessageApi).toHaveBeenCalledTimes(1);
		expect(store.getState().messages.channelMessages.channel.ids).toEqual(['901']);
	});
});

describe('an attachment upload that fails after its message was posted', () => {
	const status = (store: ReturnType<typeof setup>['store'], messageId = '900', channelId = 'channel') =>
		selectPresignUploadStatus(store.getState() as any, channelId, messageId)?.status;

	beforeEach(() => {
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
	});

	it('marks the upload failed for the sender and uploads again on retry', async () => {
		jest.mocked(getWebUploadedAttachments).mockRejectedValueOnce(new Error('upload failed'));
		const { store, client } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);

		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({ presign_finish: [], presign_failed: ['photo'] });
		expect(status(store)).toBe('failed');

		const retry = store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' }));
		expect(status(store)).toBe('retrying');
		await retry.unwrap();

		expect(getWebUploadedAttachments).toHaveBeenCalledTimes(2);
		expect(jest.mocked(getWebUploadedAttachments).mock.calls[1][0].attachments[0]).toMatchObject({ uploadPath: prepared.uploadPath });
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(2);
		expect(client.updateChannelMessage.mock.calls[1][5]).toBe('900');
		expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toEqual({ presign_finish: ['photo'] });
		expect(status(store)).toBeUndefined();
		expect(store.getState().messages.channelMessages.channel.entities['900'].attachments?.[0]).toMatchObject({ url: prepared.url });
	});

	it('stays retryable when the retried upload fails again', async () => {
		jest.mocked(getWebUploadedAttachments).mockRejectedValue(new Error('upload failed'));
		const { store, client } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);

		await expect(store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap()).rejects.toMatchObject({
			message: 'upload failed'
		});
		expect(status(store)).toBe('failed');
		expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toEqual({ presign_finish: [], presign_failed: ['photo'] });

		jest.mocked(getWebUploadedAttachments).mockResolvedValue(['photo']);
		await store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap();
		expect(status(store)).toBeUndefined();
		expect(JSON.parse(client.updateChannelMessage.mock.calls[2][6])).toEqual({ presign_finish: ['photo'] });
	});

	it('retries only the presign patch when the upload finished but the patch never landed', async () => {
		jest.useFakeTimers();
		try {
			const { store, client } = setup();
			client.updateChannelMessage.mockRejectedValue(new Error('offline'));
			const request = store.dispatch(sendMessage(payload));
			await jest.advanceTimersByTimeAsync(10_000);
			await request.unwrap();

			expect(client.updateChannelMessage).toHaveBeenCalledTimes(3);
			expect(status(store)).toBe('failed');
			expect(selectPresignUploadStatus(store.getState() as any, 'channel', '900')?.expiresAt).toBeUndefined();

			client.updateChannelMessage.mockResolvedValue({});
			const retry = store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' }));
			await jest.advanceTimersByTimeAsync(0);
			await retry.unwrap();

			expect(getWebUploadedAttachments).toHaveBeenCalledTimes(1);
			expect(client.updateChannelMessage).toHaveBeenCalledTimes(4);
			expect(JSON.parse(client.updateChannelMessage.mock.calls[3][6])).toEqual({ presign_finish: ['photo'] });
			expect(status(store)).toBeUndefined();
		} finally {
			jest.useRealTimers();
		}
	});

	it('does not offer a retry for a message whose upload did not fail here', async () => {
		const { store } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);
		expect(status(store)).toBeUndefined();

		await expect(
			store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: 'unknown' })).unwrap()
		).rejects.toBeDefined();
		expect(status(store, 'unknown')).toBeUndefined();
	});

	it('keeps the failure to its own channel when another channel has a message with the same id', async () => {
		jest.mocked(getWebUploadedAttachments).mockRejectedValueOnce(new Error('upload failed'));
		const { store } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);

		expect(status(store)).toBe('failed');
		expect(status(store, '900', 'other')).toBeUndefined();
		await expect(store.dispatch(messagesActions.retryPresignUpload({ channelId: 'other', messageId: '900' })).unwrap()).rejects.toBeDefined();
		expect(getWebUploadedAttachments).toHaveBeenCalledTimes(1);
		expect(status(store)).toBe('failed');
	});

	it('stops offering a retry once the presigned upload URL has expired', async () => {
		jest.mocked(getWebUploadedAttachments).mockRejectedValue(new Error('upload failed'));
		const { store } = setup();
		const sentAt = Date.now();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);

		const failed = selectPresignUploadStatus(store.getState() as any, 'channel', '900');
		expect(failed?.status).toBe('failed');
		expect(failed?.expiresAt).toBeGreaterThanOrEqual(sentAt + 15 * 60 * 1000);
		expect(failed?.expiresAt).toBeLessThanOrEqual(Date.now() + 15 * 60 * 1000);

		const now = jest.spyOn(Date, 'now').mockReturnValue(failed?.expiresAt ?? 0);
		try {
			await expect(
				store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap()
			).rejects.toBeDefined();
		} finally {
			now.mockRestore();
		}
		expect(status(store)).toBeUndefined();
		await expect(store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap()).rejects.toMatchObject({
			message: 'Upload retry is not available for this message'
		});
	});

	it('skips already-finished multipart files on retry, persists uploadedKeys, and clears stale presign_failed once retry succeeds', async () => {
		const mpOne = {
			...prepared,
			filename: 'one.zip',
			filetype: 'application/zip',
			size: 16 * 1024 * 1024,
			uploadName: '0000000000031031/1846031000000002001_one.zip',
			uploadPath: 'https://upload.example/one-part-1',
			multipart: {
				uploadId: 'mp-1',
				urls: ['https://upload.example/one-part-1', 'https://upload.example/one-part-2'],
				filename: '0000000000031031/1846031000000002001_one.zip',
				partSize: 10 * 1024 * 1024,
				mimeType: 'application/zip'
			}
		};
		const mpTwo = {
			...prepared,
			filename: 'two.zip',
			filetype: 'application/zip',
			size: 16 * 1024 * 1024,
			uploadName: '0000000000031031/1846031000000002002_two.zip',
			uploadPath: 'https://upload.example/two-part-1',
			multipart: {
				uploadId: 'mp-2',
				urls: ['https://upload.example/two-part-1', 'https://upload.example/two-part-2'],
				filename: '0000000000031031/1846031000000002002_two.zip',
				partSize: 10 * 1024 * 1024,
				mimeType: 'application/zip'
			}
		};
		const keyOne = '1846031000000002001_one';
		const keyTwo = '1846031000000002002_two';

		jest.mocked(generatePathAttachments).mockResolvedValue([mpOne, mpTwo]);
		jest.mocked(getWebUploadedAttachments)
			.mockImplementationOnce(async ({ onAttachmentUploaded }) => {
				await onAttachmentUploaded?.(keyOne);
				throw new Error('second multipart upload failed');
			})
			.mockRejectedValueOnce(new Error('second multipart upload failed again'))
			.mockImplementationOnce(async ({ onAttachmentUploaded }) => {
				await onAttachmentUploaded?.(keyTwo);
				return [keyTwo];
			});

		const { store, client } = setup();
		await store
			.dispatch(
				sendMessage({
					...payload,
					attachments: [
						{ ...attachment, filename: 'one.zip', filetype: 'application/zip', size: 16 * 1024 * 1024 },
						{ ...attachment, filename: 'two.zip', filetype: 'application/zip', size: 16 * 1024 * 1024 }
					]
				})
			)
			.unwrap();
		await new Promise(setImmediate);

		expect(updatePendingUpload).toHaveBeenCalledWith('900', { uploadedKeys: [keyOne] });
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({
			presign_finish: [keyOne],
			presign_failed: [keyTwo]
		});
		expect(status(store)).toBe('failed');

		await expect(store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap()).rejects.toMatchObject({
			message: 'second multipart upload failed again'
		});
		expect(jest.mocked(getWebUploadedAttachments).mock.calls[1][0].attachments).toEqual([mpTwo]);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toEqual({
			presign_finish: [keyOne],
			presign_failed: [keyTwo]
		});
		expect(status(store)).toBe('failed');

		// Simulate the store echoing the previous failed edit content containing presign_failed.
		store.dispatch(
			messagesActions.updateMessageContent({
				channelId: 'channel',
				messageId: '900',
				content: { presign_finish: [keyOne], presign_failed: [keyTwo] } as any
			})
		);

		await store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap();
		expect(jest.mocked(getWebUploadedAttachments).mock.calls[2][0].attachments).toEqual([mpTwo]);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[2][6])).toEqual({
			presign_finish: [keyOne, keyTwo]
		});
		expect(status(store)).toBeUndefined();
	});

	it('reports a failed small file immediately while a large sibling keeps uploading, and finalizes after retrying only the small file', async () => {
		jest.useFakeTimers();
		try {
			const big = {
				...prepared,
				filename: 'big.zip',
				filetype: 'application/zip',
				size: 500 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002011_big.zip',
				uploadPath: 'https://upload.example/big'
			};
			const small = {
				...prepared,
				filename: 'small.txt',
				filetype: 'text/plain',
				size: 1024,
				uploadName: '0000000000031031/1846031000000002012_small.txt',
				uploadPath: 'https://upload.example/small'
			};
			const bigKey = '1846031000000002011_big';
			const smallKey = '1846031000000002012_small';
			let capturedOnUploaded: ((key: string) => void | Promise<void>) | undefined;

			jest.mocked(generatePathAttachments).mockResolvedValue([big, small]);
			jest.mocked(getWebUploadedAttachments)
				.mockImplementationOnce(async ({ onProgress, onAttachmentUploaded, onAttachmentFailed }) => {
					capturedOnUploaded = onAttachmentUploaded;
					onProgress?.(bigKey, 0.2);
					onProgress?.(smallKey, 0.5);
					await onAttachmentFailed?.(smallKey, new Error('small failed'));
					throw new Error('small failed');
				})
				.mockImplementationOnce(async ({ onAttachmentUploaded }) => {
					await onAttachmentUploaded?.(smallKey);
					return [smallKey];
				});

			const { store, client } = setup();
			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: [
							{ ...attachment, filename: 'big.zip', filetype: 'application/zip', size: 500 * 1024 * 1024 },
							{ ...attachment, filename: 'small.txt', filetype: 'text/plain', size: 1024 }
						]
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);

			expect(status(store)).toBe('failed');
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({
				presign_finish: [],
				presign_failed: [smallKey]
			});
			expect(selectAttachmentUploadProgress(store.getState() as any, bigKey)).toBe(0.2);
			expect(selectAttachmentUploadProgress(store.getState() as any, smallKey)).toBeUndefined();
			expect(deletePendingUpload).not.toHaveBeenCalled();

			const retryResult = await store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap();
			expect(jest.mocked(getWebUploadedAttachments).mock.calls[1][0].attachments).toEqual([small]);
			expect(retryResult).toEqual({ presign_finish: [smallKey] });
			expect(status(store)).toBeUndefined();
			expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toEqual({
				presign_finish: [smallKey]
			});
			expect(selectAttachmentUploadProgress(store.getState() as any, bigKey)).toBe(0.2);
			expect(deletePendingUpload).not.toHaveBeenCalled();

			const bigFinished = capturedOnUploaded?.(bigKey);
			await jest.advanceTimersByTimeAsync(1_000);
			await bigFinished;

			expect(updatePendingUpload).toHaveBeenCalledWith('900', { uploadedKeys: [smallKey] });
			expect(updatePendingUpload).toHaveBeenCalledWith('900', { uploadedKeys: [smallKey, bigKey] });
			expect(JSON.parse(client.updateChannelMessage.mock.calls[2][6])).toEqual({
				presign_finish: [smallKey, bigKey]
			});
			expect(selectAttachmentUploadProgress(store.getState() as any, bigKey)).toBeUndefined();
			expect(deletePendingUpload).toHaveBeenCalledWith('900');
		} finally {
			jest.useRealTimers();
		}
	});

	it('patches the background sibling as finished while keeping Retry scoped to the failed file when retried later', async () => {
		jest.useFakeTimers();
		try {
			const big = {
				...prepared,
				filename: 'big.zip',
				filetype: 'application/zip',
				size: 500 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002021_big.zip',
				uploadPath: 'https://upload.example/big'
			};
			const small = {
				...prepared,
				filename: 'small.txt',
				filetype: 'text/plain',
				size: 1024,
				uploadName: '0000000000031031/1846031000000002022_small.txt',
				uploadPath: 'https://upload.example/small'
			};
			const bigKey = '1846031000000002021_big';
			const smallKey = '1846031000000002022_small';
			let capturedOnUploaded: ((key: string) => void | Promise<void>) | undefined;

			jest.mocked(generatePathAttachments).mockResolvedValue([big, small]);
			jest.mocked(getWebUploadedAttachments)
				.mockImplementationOnce(async ({ onProgress, onAttachmentUploaded, onAttachmentFailed }) => {
					capturedOnUploaded = onAttachmentUploaded;
					onProgress?.(bigKey, 0.4);
					await onAttachmentFailed?.(smallKey, new Error('small failed'));
					throw new Error('small failed');
				})
				.mockImplementationOnce(async ({ onAttachmentUploaded }) => {
					await onAttachmentUploaded?.(smallKey);
					return [smallKey];
				});

			const { store, client } = setup();
			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: [
							{ ...attachment, filename: 'big.zip', filetype: 'application/zip', size: 500 * 1024 * 1024 },
							{ ...attachment, filename: 'small.txt', filetype: 'text/plain', size: 1024 }
						]
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);

			expect(status(store)).toBe('failed');
			expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toEqual({
				presign_finish: [],
				presign_failed: [smallKey]
			});
			expect(deletePendingUpload).not.toHaveBeenCalled();

			await capturedOnUploaded?.(bigKey);
			await jest.advanceTimersByTimeAsync(0);

			expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toEqual({
				presign_finish: [bigKey],
				presign_failed: [smallKey]
			});
			expect(deletePendingUpload).toHaveBeenCalledWith('900');
			expect(status(store)).toBe('failed');

			const retryPromise = store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap();
			await jest.advanceTimersByTimeAsync(1_000);
			await retryPromise;

			expect(jest.mocked(getWebUploadedAttachments).mock.calls[1][0].attachments).toEqual([small]);
			expect(JSON.parse(client.updateChannelMessage.mock.calls[2][6])).toEqual({
				presign_finish: [bigKey, smallKey]
			});
			expect(status(store)).toBeUndefined();
		} finally {
			jest.useRealTimers();
		}
	});

	it('re-offers Retry for a background sibling that fails after the earlier failed file succeeded on retry', async () => {
		jest.useFakeTimers();
		try {
			const big = {
				...prepared,
				filename: 'big.zip',
				filetype: 'application/zip',
				size: 500 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002031_big.zip',
				uploadPath: 'https://upload.example/big'
			};
			const small = {
				...prepared,
				filename: 'small.txt',
				filetype: 'text/plain',
				size: 1024,
				uploadName: '0000000000031031/1846031000000002032_small.txt',
				uploadPath: 'https://upload.example/small'
			};
			const bigKey = '1846031000000002031_big';
			const smallKey = '1846031000000002032_small';
			let capturedOnFailed: ((key: string, error: unknown) => void | Promise<void>) | undefined;

			jest.mocked(generatePathAttachments).mockResolvedValue([big, small]);
			jest.mocked(getWebUploadedAttachments)
				.mockImplementationOnce(async ({ onProgress, onAttachmentFailed }) => {
					capturedOnFailed = onAttachmentFailed;
					onProgress?.(bigKey, 0.3);
					await onAttachmentFailed?.(smallKey, new Error('small failed'));
					throw new Error('small failed');
				})
				.mockImplementationOnce(async ({ onAttachmentUploaded }) => {
					await onAttachmentUploaded?.(smallKey);
					return [smallKey];
				})
				.mockImplementationOnce(async ({ onAttachmentUploaded }) => {
					await onAttachmentUploaded?.(bigKey);
					return [bigKey];
				});

			const { store, client } = setup();
			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: [
							{ ...attachment, filename: 'big.zip', filetype: 'application/zip', size: 500 * 1024 * 1024 },
							{ ...attachment, filename: 'small.txt', filetype: 'text/plain', size: 1024 }
						]
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);

			await store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap();
			expect(status(store)).toBeUndefined();
			expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toEqual({
				presign_finish: [smallKey]
			});

			await capturedOnFailed?.(bigKey, new Error('big failed'));
			await jest.advanceTimersByTimeAsync(0);

			expect(JSON.parse(client.updateChannelMessage.mock.calls[2][6])).toEqual({
				presign_finish: [smallKey],
				presign_failed: [bigKey]
			});
			expect(deletePendingUpload).toHaveBeenCalledWith('900');
			expect(status(store)).toBe('failed');

			const retryPromise = store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap();
			await jest.advanceTimersByTimeAsync(1_000);
			await retryPromise;

			expect(jest.mocked(getWebUploadedAttachments).mock.calls[2][0].attachments).toEqual([big]);
			expect(JSON.parse(client.updateChannelMessage.mock.calls[3][6])).toEqual({
				presign_finish: [smallKey, bigKey]
			});
			expect(status(store)).toBeUndefined();
		} finally {
			jest.useRealTimers();
		}
	});

	it('derives retry expiry from presigned link expiries for 2-hour multipart URLs and mixed batches', async () => {
		const signedAt = Date.UTC(2026, 9, 31, 12, 0, 0);
		jest.useFakeTimers({ now: signedAt });
		try {
			const shortQuery = 'X-Amz-Date=20261031T120000Z&X-Amz-Expires=900&X-Amz-SignedHeaders=host&X-Amz-Signature=short';
			const twoHourQuery = 'X-Amz-Date=20261031T120000Z&X-Amz-Expires=7200&X-Amz-SignedHeaders=host&X-Amz-Signature=long';
			const mp = {
				...prepared,
				filename: 'archive.zip',
				filetype: 'application/zip',
				size: 32 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002041_archive.zip',
				uploadPath: `https://upload.example/archive-part-1?${twoHourQuery}`,
				multipart: {
					uploadId: 'mp-2h',
					urls: [`https://upload.example/archive-part-1?${twoHourQuery}`, `https://upload.example/archive-part-2?${twoHourQuery}`],
					filename: '0000000000031031/1846031000000002041_archive.zip',
					partSize: 10 * 1024 * 1024,
					mimeType: 'application/zip'
				}
			};
			const shortFile = {
				...prepared,
				filename: 'note.txt',
				filetype: 'text/plain',
				size: 100,
				uploadName: '0000000000031031/1846031000000002042_note.txt',
				uploadPath: `https://upload.example/note.txt?${shortQuery}`
			};
			const mpKey = '1846031000000002041_archive';
			const shortKey = '1846031000000002042_note';

			jest.mocked(generatePathAttachments).mockResolvedValue([shortFile, mp]);
			jest.mocked(getWebUploadedAttachments)
				.mockImplementationOnce(async ({ onAttachmentUploaded, onAttachmentFailed }) => {
					await onAttachmentUploaded?.(shortKey);
					await jest.advanceTimersByTimeAsync(20 * 60 * 1000);
					await onAttachmentFailed?.(mpKey, new Error('late multipart failure'));
					throw new Error('late multipart failure');
				})
				.mockImplementationOnce(async ({ onAttachmentUploaded }) => {
					await onAttachmentUploaded?.(mpKey);
					return [mpKey];
				});

			const { store, client } = setup();
			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: [
							{ ...attachment, filename: 'note.txt', filetype: 'text/plain', size: 100 },
							{ ...attachment, filename: 'archive.zip', filetype: 'application/zip', size: 32 * 1024 * 1024 }
						]
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);

			const failed = selectPresignUploadStatus(store.getState() as any, 'channel', '900');
			expect(failed?.status).toBe('failed');
			expect(failed?.expiresAt).toBe(signedAt + 7200 * 1000);

			const retryPromise = store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap();
			await jest.advanceTimersByTimeAsync(1_000);
			await retryPromise;

			expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toEqual({
				presign_finish: [shortKey, mpKey]
			});
			expect(status(store)).toBeUndefined();

			// Also verify Retry disappears once the 2-hour expiry passes.
			jest.setSystemTime(signedAt);
			jest.mocked(generatePathAttachments).mockResolvedValue([mp]);
			jest.mocked(getWebUploadedAttachments).mockRejectedValueOnce(new Error('expired failure'));
			client.writeChatMessage.mockResolvedValueOnce({ message_id: '902' });
			jest.setSystemTime(signedAt + 7200 * 1000);
			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: [{ ...attachment, filename: 'archive.zip', filetype: 'application/zip', size: 32 * 1024 * 1024 }]
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);
			expect(status(store, '902')).toBeUndefined();
		} finally {
			jest.useRealTimers();
		}
	});

	it('does not revert status or release the lock when Retry starts while the terminal failure patch is in flight', async () => {
		jest.useFakeTimers();
		try {
			const big = {
				...prepared,
				filename: 'big.zip',
				filetype: 'application/zip',
				size: 500 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002051_big.zip',
				uploadPath: 'https://upload.example/big'
			};
			const small = {
				...prepared,
				filename: 'small.txt',
				filetype: 'text/plain',
				size: 1024,
				uploadName: '0000000000031031/1846031000000002052_small.txt',
				uploadPath: 'https://upload.example/small'
			};
			const bigKey = '1846031000000002051_big';
			const smallKey = '1846031000000002052_small';
			const releaseLock = jest.fn();
			const terminalPatch = deferred<unknown>();
			const retryUpload = deferred<string[]>();
			let capturedOnUploaded: ((key: string) => void | Promise<void>) | undefined;
			let retryOnUploaded: ((key: string) => void | Promise<void>) | undefined;

			jest.mocked(holdPendingUploadLock).mockResolvedValueOnce(releaseLock);
			jest.mocked(generatePathAttachments).mockResolvedValue([big, small]);
			jest.mocked(getWebUploadedAttachments)
				.mockImplementationOnce(async ({ onAttachmentUploaded, onAttachmentFailed }) => {
					capturedOnUploaded = onAttachmentUploaded;
					await onAttachmentFailed?.(smallKey, new Error('small failed'));
					throw new Error('small failed');
				})
				.mockImplementationOnce(async ({ onAttachmentUploaded }) => {
					retryOnUploaded = onAttachmentUploaded;
					return retryUpload.promise;
				});

			const { store, client } = setup();
			client.updateChannelMessage
				.mockResolvedValueOnce({})
				.mockImplementationOnce(() => terminalPatch.promise)
				.mockResolvedValue({});

			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: [
							{ ...attachment, filename: 'big.zip', filetype: 'application/zip', size: 500 * 1024 * 1024 },
							{ ...attachment, filename: 'small.txt', filetype: 'text/plain', size: 1024 }
						]
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);

			await capturedOnUploaded?.(bigKey);
			await jest.advanceTimersByTimeAsync(0);
			expect(client.updateChannelMessage).toHaveBeenCalledTimes(2);

			// Press Retry while the terminal failure patch is still in flight.
			const firstRetry = store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap();
			expect(status(store)).toBe('retrying');

			terminalPatch.resolve({});
			await jest.advanceTimersByTimeAsync(0);

			expect(status(store)).toBe('retrying');
			expect(releaseLock).not.toHaveBeenCalled();

			await expect(
				store.dispatch(messagesActions.retryPresignUpload({ channelId: 'channel', messageId: '900' })).unwrap()
			).rejects.toMatchObject({
				message: 'Upload retry is not available for this message'
			});
			expect(getWebUploadedAttachments).toHaveBeenCalledTimes(2);

			await retryOnUploaded?.(smallKey);
			retryUpload.resolve([smallKey]);
			await jest.advanceTimersByTimeAsync(1_000);
			await firstRetry;

			expect(JSON.parse(client.updateChannelMessage.mock.calls[2][6])).toEqual({
				presign_finish: [bigKey, smallKey]
			});
			expect(status(store)).toBeUndefined();
			expect(releaseLock).toHaveBeenCalledTimes(1);
		} finally {
			jest.useRealTimers();
		}
	});

	it('coalesces 49 sibling completions that settle while the initial failure patch is in flight into one follow-up edit', async () => {
		jest.useFakeTimers();
		try {
			const files = Array.from({ length: 50 }, (_, index) => ({
				...prepared,
				filename: `file_${index}.bin`,
				filetype: 'application/octet-stream',
				size: 1024,
				uploadName: `0000000000031031/1846031000000003${String(index).padStart(3, '0')}_f${index}.bin`,
				uploadPath: `https://upload.example/file_${index}`
			}));
			const keys = files.map((file) => file.uploadName.split('/').pop()?.split('.')[0] as string);
			const firstPatch = deferred<unknown>();
			let capturedOnUploaded: ((key: string) => void | Promise<void>) | undefined;

			jest.mocked(generatePathAttachments).mockResolvedValue(files);
			jest.mocked(getWebUploadedAttachments).mockImplementationOnce(async ({ onAttachmentUploaded, onAttachmentFailed }) => {
				capturedOnUploaded = onAttachmentUploaded;
				await onAttachmentFailed?.(keys[0], new Error('first failed'));
				throw new Error('first failed');
			});

			const { store, client } = setup();
			client.updateChannelMessage.mockImplementationOnce(() => firstPatch.promise).mockResolvedValue({});

			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: files.map((file) => ({ ...attachment, filename: file.filename, filetype: file.filetype, size: file.size }))
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);
			expect(client.updateChannelMessage).toHaveBeenCalledTimes(1);

			for (let i = 1; i < keys.length; i++) {
				await capturedOnUploaded?.(keys[i]);
			}

			firstPatch.resolve({});
			await jest.advanceTimersByTimeAsync(5_000);

			expect(client.updateChannelMessage).toHaveBeenCalledTimes(2);
			expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toEqual({
				presign_finish: keys.slice(1),
				presign_failed: [keys[0]]
			});
			expect(status(store, '901')).toBe('failed');
		} finally {
			jest.useRealTimers();
		}
	});

	it('throttles spaced sibling completions after an early failure instead of sending one edit per file', async () => {
		jest.useFakeTimers();
		try {
			const files = Array.from({ length: 50 }, (_, index) => ({
				...prepared,
				filename: `file_${index}.bin`,
				filetype: 'application/octet-stream',
				size: 1024,
				uploadName: `0000000000031031/1846031000000004${String(index).padStart(3, '0')}_f${index}.bin`,
				uploadPath: `https://upload.example/file_${index}`
			}));
			const keys = files.map((file) => file.uploadName.split('/').pop()?.split('.')[0] as string);
			let capturedOnUploaded: ((key: string) => void | Promise<void>) | undefined;

			jest.mocked(generatePathAttachments).mockResolvedValue(files);
			jest.mocked(getWebUploadedAttachments).mockImplementationOnce(async ({ onAttachmentUploaded, onAttachmentFailed }) => {
				capturedOnUploaded = onAttachmentUploaded;
				await onAttachmentFailed?.(keys[0], new Error('first failed'));
				throw new Error('first failed');
			});

			const { store, client } = setup();
			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: files.map((file) => ({ ...attachment, filename: file.filename, filetype: file.filetype, size: file.size }))
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);

			for (let i = 1; i < keys.length; i++) {
				await jest.advanceTimersByTimeAsync(400);
				await capturedOnUploaded?.(keys[i]);
			}
			await jest.advanceTimersByTimeAsync(5_000);

			expect(client.updateChannelMessage.mock.calls.length).toBeLessThanOrEqual(10);
			const lastCall = client.updateChannelMessage.mock.calls[client.updateChannelMessage.mock.calls.length - 1];
			expect(JSON.parse(lastCall[6])).toEqual({
				presign_finish: keys.slice(1),
				presign_failed: [keys[0]]
			});
			expect(status(store, '901')).toBe('failed');
		} finally {
			jest.useRealTimers();
		}
	});

	it('keeps a finished video at progress 1 until the message patch saves', async () => {
		jest.useFakeTimers();
		try {
			const video = {
				...prepared,
				filename: 'clip.mp4',
				filetype: 'video',
				size: 10 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002061_clip.mp4',
				uploadPath: 'https://upload.example/clip'
			};
			const slow = {
				...prepared,
				filename: 'slow.zip',
				filetype: 'application/zip',
				size: 100 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002062_slow.zip',
				uploadPath: 'https://upload.example/slow'
			};
			const videoKey = '1846031000000002061_clip';
			const slowKey = '1846031000000002062_slow';
			const uploadDone = deferred<string[]>();
			const finalPatch = deferred<unknown>();
			let capturedOnUploaded: ((key: string) => void | Promise<void>) | undefined;

			jest.mocked(generatePathAttachments).mockResolvedValue([video, slow]);
			jest.mocked(getWebUploadedAttachments).mockImplementationOnce(async ({ onProgress, onAttachmentUploaded }) => {
				capturedOnUploaded = onAttachmentUploaded;
				onProgress?.(videoKey, 0.99);
				onProgress?.(slowKey, 0.25);
				await onAttachmentUploaded?.(videoKey);
				return uploadDone.promise;
			});

			const { store, client } = setup();
			client.updateChannelMessage.mockImplementationOnce(() => finalPatch.promise);

			const sendPromise = store
				.dispatch(
					sendMessage({
						...payload,
						attachments: [
							{ ...attachment, filename: 'clip.mp4', filetype: 'video/mp4', size: 10 * 1024 * 1024 },
							{ ...attachment, filename: 'slow.zip', filetype: 'application/zip', size: 100 * 1024 * 1024 }
						]
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);

			expect(selectAttachmentUploadProgress(store.getState() as any, videoKey)).toBe(1);
			expect(selectAttachmentUploadProgress(store.getState() as any, slowKey)).toBe(0.25);

			await capturedOnUploaded?.(slowKey);
			uploadDone.resolve([videoKey, slowKey]);
			await jest.advanceTimersByTimeAsync(1_000);
			await sendPromise;

			expect(client.updateChannelMessage).toHaveBeenCalledTimes(1);
			expect(selectAttachmentUploadProgress(store.getState() as any, videoKey)).toBe(1);
			expect(selectAttachmentUploadProgress(store.getState() as any, slowKey)).toBe(1);

			finalPatch.resolve({});
			await jest.advanceTimersByTimeAsync(0);

			expect(store.getState().messages.attachmentUploadProgress).toEqual({});
		} finally {
			jest.useRealTimers();
		}
	});

	it('clears a finished video only after the partial patch containing it saves while a third file continues', async () => {
		jest.useFakeTimers();
		try {
			const video = {
				...prepared,
				filename: 'clip.mp4',
				filetype: 'video',
				size: 10 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002071_clip.mp4',
				uploadPath: 'https://upload.example/clip'
			};
			const small = {
				...prepared,
				filename: 'small.txt',
				filetype: 'text/plain',
				size: 1024,
				uploadName: '0000000000031031/1846031000000002072_small.txt',
				uploadPath: 'https://upload.example/small'
			};
			const third = {
				...prepared,
				filename: 'third.zip',
				filetype: 'application/zip',
				size: 100 * 1024 * 1024,
				uploadName: '0000000000031031/1846031000000002073_third.zip',
				uploadPath: 'https://upload.example/third'
			};
			const videoKey = '1846031000000002071_clip';
			const smallKey = '1846031000000002072_small';
			const thirdKey = '1846031000000002073_third';
			const partialPatch = deferred<unknown>();

			jest.mocked(generatePathAttachments).mockResolvedValue([video, small, third]);
			jest.mocked(getWebUploadedAttachments).mockImplementationOnce(async ({ onProgress, onAttachmentUploaded, onAttachmentFailed }) => {
				onProgress?.(videoKey, 0.99);
				onProgress?.(smallKey, 0.5);
				onProgress?.(thirdKey, 0.3);
				await onAttachmentUploaded?.(videoKey);
				await onAttachmentFailed?.(smallKey, new Error('small failed'));
				throw new Error('small failed');
			});

			const { store, client } = setup();
			client.updateChannelMessage.mockImplementationOnce(() => partialPatch.promise);

			await store
				.dispatch(
					sendMessage({
						...payload,
						attachments: [
							{ ...attachment, filename: 'clip.mp4', filetype: 'video/mp4', size: 10 * 1024 * 1024 },
							{ ...attachment, filename: 'small.txt', filetype: 'text/plain', size: 1024 },
							{ ...attachment, filename: 'third.zip', filetype: 'application/zip', size: 100 * 1024 * 1024 }
						]
					})
				)
				.unwrap();
			await jest.advanceTimersByTimeAsync(0);

			expect(selectAttachmentUploadProgress(store.getState() as any, videoKey)).toBe(1);
			expect(selectAttachmentUploadProgress(store.getState() as any, smallKey)).toBeUndefined();
			expect(selectAttachmentUploadProgress(store.getState() as any, thirdKey)).toBe(0.3);

			partialPatch.resolve({});
			await jest.advanceTimersByTimeAsync(0);

			expect(selectAttachmentUploadProgress(store.getState() as any, videoKey)).toBeUndefined();
			expect(selectAttachmentUploadProgress(store.getState() as any, thirdKey)).toBe(0.3);
		} finally {
			jest.useRealTimers();
		}
	});
});

it.each([undefined, 'topic'])('retains the video poster through metadata, ACK and upload completion in %s', async (topicId) => {
	const video = { ...attachment, filename: 'movie.mp4', filetype: 'video/mp4', thumbnail: 'blob:composer-poster' };
	const uploaded = { ...prepared, filename: video.filename, filetype: 'video', thumbnail: 'https://cdn.example/poster.png' };
	jest.mocked(generatePathAttachments).mockResolvedValue([uploaded]);
	const { store, client } = setup();
	const key = topicId || 'channel';
	await store.dispatch(handleSendTopic({ ...payload, attachments: [video], topicId: topicId as string })).unwrap();
	expect(store.getState().messages.channelMessages[key].entities['900'].attachments?.[0]).toMatchObject({
		thumbnail: uploaded.thumbnail,
		local_source: 'blob:independent-preview'
	});
	expect(client.writeChatMessage.mock.calls[0][7][0]).not.toHaveProperty('local_source');
	store.dispatch(
		messagesActions.newMessage({
			id: '900',
			channel_id: 'channel',
			topic_id: topicId,
			code: 1,
			content: { presign_finish: ['photo'] },
			attachments: [uploaded]
		} as any)
	);
	expect(store.getState().messages.channelMessages[key].entities['900'].attachments?.[0]).toMatchObject({
		thumbnail: uploaded.thumbnail,
		local_source: 'blob:independent-preview'
	});
	store.dispatch(
		messagesActions.newMessage({
			id: '900',
			channel_id: 'channel',
			topic_id: topicId,
			code: 1,
			content: {},
			attachments: [{ ...uploaded, url: 'https://cdn.example/replacement.mp4' }]
		} as any)
	);
	expect(store.getState().messages.channelMessages[key].entities['900'].attachments?.[0]).not.toHaveProperty('local_source');
});

it('keeps simultaneous topic uploads separate', async () => {
	const firstPresign = deferred<(typeof prepared)[]>();
	const secondPresign = deferred<(typeof prepared)[]>();
	jest.mocked(generatePathAttachments).mockReturnValueOnce(firstPresign.promise).mockReturnValueOnce(secondPresign.promise);
	const { store, client } = setup();
	client.writeChatMessage.mockResolvedValueOnce({ message_id: '901' }).mockResolvedValueOnce({ message_id: '902' });
	const first = store.dispatch(handleSendTopic({ ...payload, topicId: 'topic' }));
	const [firstId] = store.getState().messages.channelMessages.topic.ids;
	const second = store.dispatch(handleSendTopic({ ...payload, topicId: 'topic' }));
	const ids = store.getState().messages.channelMessages.topic.ids;
	expect(ids).toHaveLength(2);
	const secondId = ids.find((id) => id !== firstId) as string;
	firstPresign.resolve([prepared]);
	await first.unwrap();
	expect(store.getState().messages.channelMessages.topic.entities[secondId].isSending).toBe(true);
	expect(Object.keys(store.getState().messages.queueSending)).toEqual([secondId]);
	secondPresign.resolve([prepared]);
	await second.unwrap();
	expect(store.getState().messages.channelMessages.topic.ids).toEqual(['901', '902']);
	expect(store.getState().messages.channelViewPortMessageIds.topic).toEqual(['901', '902']);
	expect(store.getState().messages.queueSending).toEqual({});
});

it('does not suppress an own message in another channel while a topic upload is pending', async () => {
	const presign = deferred<(typeof prepared)[]>();
	jest.mocked(generatePathAttachments).mockReturnValue(presign.promise);
	const { store } = setup();
	const request = store.dispatch(handleSendTopic({ ...payload, topicId: 'topic' }));
	store.dispatch(
		messagesActions.newMessage({
			id: '10',
			channel_id: 'another-channel',
			code: 0,
			isMe: true,
			create_time_seconds: 1
		} as any)
	);
	expect(store.getState().messages.channelMessages['another-channel'].entities['10']).toBeDefined();
	presign.resolve([prepared]);
	await request.unwrap();
});

it('keeps a failed thread upload retryable without publishing a broken attachment', async () => {
	const upload = deferred<string[]>();
	jest.mocked(getWebUploadedAttachments).mockReturnValueOnce(upload.promise);
	const { store, client } = setup();
	const request = store.dispatch(sendMessage({ ...payload, channelId: 'thread', mode: ChannelStreamMode.STREAM_MODE_THREAD }));
	await new Promise(setImmediate);
	const [id] = store.getState().messages.channelMessages.thread.ids;
	expect(store.getState().messages.channelMessages.thread.entities[id].isSending).toBe(true);
	const callsBeforeUpload = client.writeChatMessage.mock.calls.length;
	upload.reject(new Error('Upload failed'));
	await expect(request.unwrap()).rejects.toMatchObject({ message: 'Upload failed' });
	expect(callsBeforeUpload).toBe(0);
	expect(client.writeChatMessage).not.toHaveBeenCalled();
	const failed = store.getState().messages.channelMessages.thread.entities[id];
	expect(failed.isError).toBe(true);
	expect(failed.isSending).toBe(false);
	expect(failed.attachments?.[0]).toHaveProperty('local_source', 'blob:independent-preview');
	expect(store.getState().messages.queueSending).toEqual({});

	await store.dispatch(resendMessage({ channelId: 'thread', messageId: id as string })).unwrap();
	expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
	expect(client.updateChannelMessage).not.toHaveBeenCalled();
	expect(store.getState().messages.channelViewPortMessageIds.thread).toEqual(['900']);
	expect(store.getState().messages.channelMessages.thread.entities['900'].isSending).toBe(false);
});

it.each(['topic', 'thread', 'channel'])('receives another same-user message in %s during a pending upload', async (scope) => {
	const presign = deferred<(typeof prepared)[]>();
	jest.mocked(generatePathAttachments).mockReturnValueOnce(presign.promise);
	const { store } = setup();
	const topicId = scope === 'topic' ? scope : undefined;
	const request = store.dispatch(
		sendMessage({
			...payload,
			channelId: topicId ? 'channel' : scope,
			topicId,
			mode: scope === 'thread' ? ChannelStreamMode.STREAM_MODE_THREAD : payload.mode
		})
	);
	const other = { ...serverReply(5), channel_id: scope, topic_id: topicId, isMe: true, sender_id: 'user' };
	await store.dispatch(addNewMessage(other as any)).unwrap();
	const received = store.getState().messages.channelMessages[scope].entities[other.id];
	presign.resolve([prepared]);
	await request.unwrap();
	expect(received).toBeDefined();
	expect(store.getState().messages.channelViewPortMessageIds[scope]).toContain(other.id);
});

it.each(['topic', 'thread', 'channel'].flatMap((scope) => [true, false].map((echoBeforeAck) => ({ scope, echoBeforeAck }))))(
	'keeps one stable row in $scope when echoBeforeAck=$echoBeforeAck',
	async ({ scope, echoBeforeAck }) => {
		const ack = deferred<{ message_id: string }>();
		const { store, client } = setup();
		client.writeChatMessage.mockReturnValueOnce(ack.promise);
		const request = store.dispatch(
			sendMessage({
				...payload,
				channelId: scope,
				topicId: scope === 'topic' ? scope : undefined,
				mode: scope === 'thread' ? ChannelStreamMode.STREAM_MODE_THREAD : payload.mode,
				attachments: [],
				content: { t: 'Reply' }
			})
		);
		await new Promise(setImmediate);
		const [fakeId] = store.getState().messages.channelViewPortMessageIds[scope];
		const renderKey = store.getState().messages.channelMessages[scope].entities[fakeId].temp_id;
		const rowCounts: number[] = [];
		const unsubscribe = store.subscribe(() => rowCounts.push(store.getState().messages.channelViewPortMessageIds[scope].length));
		const echo = { ...serverReply(5), channel_id: scope, topic_id: scope === 'topic' ? scope : undefined, isMe: true, sender_id: 'user' };
		const earlyEcho = echoBeforeAck ? store.dispatch(addNewMessage(echo as any)) : undefined;
		await new Promise(setImmediate);
		expect(store.getState().messages.channelViewPortMessageIds[scope]).toEqual([fakeId]);
		ack.resolve({ message_id: echo.id });
		await request.unwrap();
		await earlyEcho?.unwrap();
		if (!echoBeforeAck) await store.dispatch(addNewMessage(echo as any)).unwrap();
		await store.dispatch(addNewMessage(echo as any)).unwrap();
		unsubscribe();
		expect(rowCounts.every((count) => count === 1)).toBe(true);
		expect(renderKey).toBeTruthy();
		expect(store.getState().messages.channelMessages[scope].entities[echo.id].temp_id).toBe(renderKey);
		expect(store.getState().messages.channelMessages[scope].ids).toEqual([echo.id]);
		expect(store.getState().messages.channelViewPortMessageIds[scope]).toEqual([echo.id]);
		expect(store.getState().messages.queueSending).toEqual({});
	}
);

it.each([false, true])('retains other-device messages when an active send fails: %s', async (fails) => {
	const ack = deferred<{ message_id: string }>();
	const { store, client } = setup();
	client.writeChatMessage.mockReturnValue(ack.promise);
	const request = store.dispatch(sendMessage({ ...payload, attachments: [], content: { t: 'Local' } }));
	await new Promise(setImmediate);
	const other = { ...serverReply(6), channel_id: 'channel', isMe: true, sender_id: 'user' };
	const received = store.dispatch(addNewMessage(other as any));
	// Other users and stores must not wait on this send.
	const peer = { ...serverReply(7), channel_id: 'channel', isMe: false, sender_id: 'peer' };
	await store.dispatch(addNewMessage(peer as any)).unwrap();
	expect(store.getState().messages.channelMessages.channel.entities[peer.id]).toBeDefined();
	const { store: otherStore } = setup();
	otherStore.dispatch(messagesActions.addOneMessage(peer as any));
	await otherStore.dispatch(addNewMessage(other as any)).unwrap();
	expect(otherStore.getState().messages.channelMessages.channel.entities[other.id]).toBeDefined();
	if (fails) ack.reject(new Error('offline'));
	else ack.resolve({ message_id: '900' });
	await request;
	await received.unwrap();
	expect(store.getState().messages.channelMessages.channel.entities[other.id]).toBeDefined();
	expect(store.getState().messages.channelViewPortMessageIds.channel).toContain(other.id);
});

it('reconciles concurrent sends without briefly adding their own echoes', async () => {
	const firstAck = deferred<{ message_id: string }>();
	const secondAck = deferred<{ message_id: string }>();
	const { store, client } = setup();
	client.writeChatMessage.mockReturnValueOnce(firstAck.promise).mockReturnValueOnce(secondAck.promise);
	const textPayload = { ...payload, attachments: [], content: { t: 'Same text' } };
	const first = store.dispatch(sendMessage(textPayload));
	const second = store.dispatch(sendMessage(textPayload));
	await new Promise(setImmediate);
	const echoes = [5, 6].map((sequence) => ({
		...serverReply(sequence),
		channel_id: 'channel',
		isMe: true,
		sender_id: 'user',
		content: textPayload.content
	}));
	const received = echoes.map((echo) => store.dispatch(addNewMessage(echo as any)));
	const rowCounts: number[] = [];
	const unsubscribe = store.subscribe(() => rowCounts.push(store.getState().messages.channelViewPortMessageIds.channel.length));
	secondAck.resolve({ message_id: echoes[1].id });
	await second.unwrap();
	firstAck.resolve({ message_id: echoes[0].id });
	await first.unwrap();
	await Promise.all(received.map((event) => event.unwrap()));
	unsubscribe();
	expect(rowCounts.every((count) => count === 2)).toBe(true);
	expect(store.getState().messages.channelViewPortMessageIds.channel).toEqual(echoes.map((echo) => echo.id));
});

it('releases incoming same-user messages when an acknowledgement times out', async () => {
	jest.useFakeTimers();
	try {
		const { store, client } = setup();
		client.writeChatMessage.mockReturnValue(deferred<{ message_id: string }>().promise);
		const request = store.dispatch(sendMessage({ ...payload, attachments: [], content: { t: 'Local' } }));
		await jest.advanceTimersByTimeAsync(0);
		const other = { ...serverReply(6), channel_id: 'channel', isMe: true, sender_id: 'user' };
		const received = store.dispatch(addNewMessage(other as any));
		await jest.advanceTimersByTimeAsync(30_000);
		await request;
		await received.unwrap();
		expect(store.getState().messages.channelMessages.channel.entities[other.id]).toBeDefined();
	} finally {
		jest.useRealTimers();
	}
});

it.each(['channel', 'topic'])('allows %s paging while a different message scope is fetching', async (scope) => {
	const { store, client } = setup();
	const topicId = scope === 'topic' ? scope : undefined;
	const args = { clanId: 'clan', channelId: 'channel', topicId };
	const message = { ...serverReply(50), channel_id: scope };
	store.dispatch(messagesActions.addOneMessage(message as any));
	store.dispatch(messagesActions.setViewportIds({ channelId: scope, viewportIds: [message.id] }));
	store.dispatch(
		fetchMessages.pending('other-request', { clanId: 'clan', channelId: 'channel', topicId: scope === 'channel' ? 'topic' : undefined })
	);
	client.listChannelMessages.mockResolvedValue({ messages: [{ ...serverReply(49), channel_id: scope }] });
	await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.BEFORE_TIMESTAMP })).unwrap();
	expect(client.listChannelMessages).toHaveBeenCalledWith({}, 'clan', 'channel', message.id, Direction_Mode.BEFORE_TIMESTAMP, 50, topicId);
	expect(selectMessageIsLoadingByChannelId(store.getState() as any, scope)).toBe(false);
});

it('blocks overlapping loads within the same scope', async () => {
	const { store, client } = setup();
	store.dispatch(fetchMessages.pending('same-request', { clanId: 'clan', channelId: 'channel' }));
	await store.dispatch(loadMoreMessage({ clanId: 'clan', channelId: 'channel', direction: Direction_Mode.BEFORE_TIMESTAMP })).unwrap();
	expect(client.listChannelMessages).not.toHaveBeenCalled();
});

describe.each(['channel', 'topic'])('distant jump pagination in %s', (scope) => {
	const topicId = scope === 'topic' ? scope : undefined;
	const args = { clanId: 'clan', channelId: 'channel', topicId };
	const msg = (n: number) => ({ ...serverReply(n), channel_id: scope, topic_id: topicId, timestamp_seconds: n });
	const page = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(to - i));
	const ids = (from: number, to: number) =>
		page(from, to)
			.reverse()
			.map((m) => m.id);

	it.each([
		[10, false],
		[50, false],
		[10, true],
		[50, true]
	] as const)('keeps a %i-row jumped window continuous (cached target: %s)', async (size, cachedTarget) => {
		const { store, client } = setup();
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(951, 1000), last_sent_message: msg(1000) });
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		if (cachedTarget) store.dispatch(messagesActions.addOneMessage(msg(105) as any));
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(101, 100 + size), last_sent_message: msg(1000) });
		await store.dispatch(jumpToMessage({ ...args, messageId: msg(105).id })).unwrap();
		store.dispatch(messagesActions.setIdMessageToJump(null));
		const oldViewport = store.getState().messages.channelViewPortMessageIds[scope];
		await store.dispatch(addNewMessage({ ...msg(1001), isMe: false } as any)).unwrap();
		expect(store.getState().messages.channelViewPortMessageIds[scope]).toEqual(oldViewport);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, scope)).toBe(true);
		let cursor = 100 + size;
		const seen = new Set(oldViewport);
		while (cursor < 1001) {
			const next = Math.min(cursor + 50, 1001);
			client.listChannelMessages.mockResolvedValueOnce({ messages: page(cursor + 1, next), last_sent_message: msg(1001) });
			await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
			expect(client.listChannelMessages.mock.calls.at(-1)).toEqual([
				{},
				'clan',
				'channel',
				msg(cursor).id,
				Direction_Mode.AFTER_TIMESTAMP,
				50,
				topicId
			]);
			const viewport = store.getState().messages.channelViewPortMessageIds[scope];
			expect(viewport.at(-1)).toBe(msg(next).id);
			viewport.forEach((id) => seen.add(id));
			expect(selectHasMoreBottomByChannelId(store.getState() as any, scope)).toBe(next < 1001);
			cursor = next;
		}
		expect([...seen]).toEqual(ids(101, 1001));
	});

	it('keeps a newer realtime header when the in-flight jump returns an older snapshot', async () => {
		const { store, client } = setup();
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(951, 1000), last_sent_message: msg(1000) });
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		const response = deferred<any>();
		client.listChannelMessages.mockReturnValueOnce(response.promise);
		const jumping = store.dispatch(jumpToMessage({ ...args, messageId: msg(105).id }));
		await new Promise(setImmediate);
		await store.dispatch(addNewMessage({ ...msg(1001), isMe: false } as any)).unwrap();
		response.resolve({ messages: page(101, 150), last_sent_message: msg(1000) });
		await jumping.unwrap();
		expect(store.getState().messages.lastMessageByChannel[scope]?.id).toBe(msg(1001).id);
		expect(store.getState().messages.channelViewPortMessageIds[scope]).toEqual(ids(101, 150));
	});

	it('preserves the pending row when loading older messages from the latest window', async () => {
		const { store, client } = setup();
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(951, 1000), last_sent_message: msg(1000) });
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		const ack = deferred<{ message_id: string }>();
		client.writeChatMessage.mockReturnValueOnce(ack.promise);
		const sending = store.dispatch(sendMessage({ ...payload, topicId, attachments: [] }));
		await new Promise(setImmediate);
		const pendingId = store.getState().messages.channelViewPortMessageIds[scope].at(-1);
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(902, 951), last_sent_message: msg(1000) });
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.BEFORE_TIMESTAMP })).unwrap();
		const viewport = store.getState().messages.channelViewPortMessageIds[scope];
		ack.resolve({ message_id: msg(1001).id });
		await sending.unwrap();
		expect(viewport).toContain(pendingId);
		expect(store.getState().messages.channelViewPortMessageIds[scope]).toEqual(viewport.map((id) => (id === pendingId ? msg(1001).id : id)));
	});

	it('keeps a pending send outside the jumped window after its ACK', async () => {
		const { store, client } = setup();
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(951, 1000), last_sent_message: msg(1000) });
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		const ack = deferred<{ message_id: string }>();
		client.writeChatMessage.mockReturnValueOnce(ack.promise);
		const sending = store.dispatch(sendMessage({ ...payload, topicId, attachments: [] }));
		await new Promise(setImmediate);
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(101, 150), last_sent_message: msg(1000) });
		await store.dispatch(jumpToMessage({ ...args, messageId: msg(105).id })).unwrap();
		ack.resolve({ message_id: msg(1001).id });
		await sending.unwrap();
		await store.dispatch(addNewMessage({ ...msg(1001), isMe: true } as any)).unwrap();
		expect(store.getState().messages.channelViewPortMessageIds[scope]).toEqual(ids(101, 150));
		expect(store.getState().messages.channelMessages[scope].entities[msg(1001).id]).toBeDefined();
		store.dispatch(messagesActions.setIdMessageToJump(null));
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(51, 100), last_sent_message: msg(1001) });
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.BEFORE_TIMESTAMP })).unwrap();
		expect(store.getState().messages.channelViewPortMessageIds[scope]).toEqual(ids(51, 150));
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(151, 200), last_sent_message: msg(1001) });
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		expect(client.listChannelMessages.mock.calls.at(-1)?.[3]).toBe(msg(150).id);
		expect(store.getState().messages.channelViewPortMessageIds[scope].at(-1)).toBe(msg(200).id);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, scope)).toBe(true);
	});
});

describe('reopening a channel that missed messages while offline', () => {
	const args = { clanId: 'clan', channelId: 'channel' };
	const sequenceOf = (id: string) => Number((BigInt(id) >> BigInt(22)) - BigInt(438845456274));
	const msg = (n: number) => ({ ...serverReply(n), channel_id: 'channel', create_time_seconds: n > 1000 ? 5000 : n });
	const page = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(to - i));
	const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(from + i).id);

	async function openThenMiss(latest: number) {
		const { store, client } = setup();
		const server = { latest: 1000 };
		client.listChannelMessages.mockImplementation(async (_session, _clan, _channel, cursor, direction, limit = 50) => {
			if (!cursor || cursor === '0') return { messages: page(server.latest - limit + 1, server.latest) };
			const sequence = sequenceOf(cursor);
			if (direction === Direction_Mode.AFTER_TIMESTAMP) return { messages: page(sequence, Math.min(sequence + limit - 1, server.latest)) };
			return { messages: page(Math.max(1, sequence - limit), sequence - 1) };
		});
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		server.latest = latest;
		return { store, client };
	}

	it('fetches the missed messages in order instead of the page before its newest cached row', async () => {
		const { store, client } = await openThenMiss(1003);
		await store.dispatch(fetchMessages(args)).unwrap();
		expect(client.listChannelMessages.mock.calls.at(-1)).toEqual([{}, 'clan', 'channel', '0', undefined, 50, undefined, msg(1000).id]);
		expect(store.getState().messages.channelViewPortMessageIds.channel.slice(-4)).toEqual(ids(1000, 1003));
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1003).id);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(false);
	});

	it('keeps cached messages and refreshes cache metadata when server returns empty for matching lastSeenMessageId', async () => {
		const { store, client } = await openThenMiss(1000);
		client.listChannelMessages.mockResolvedValueOnce({ messages: [] });
		const beforeCache = store.getState().messages.channelMessages.channel.cache;

		await store.dispatch(fetchMessages(args)).unwrap();

		expect(client.listChannelMessages.mock.calls.at(-1)).toEqual([{}, 'clan', 'channel', '0', undefined, 50, undefined, msg(1000).id]);
		expect(store.getState().messages.channelViewPortMessageIds.channel).toEqual(ids(951, 1000));
		expect(store.getState().messages.channelMessages.channel.cache).toBeDefined();
		expect(store.getState().messages.channelMessages.channel.cache).not.toBe(beforeCache);
	});

	it('does not send lastSeenMessageId when channel only has an unfetched realtime message', async () => {
		const { store, client } = setup();
		store.dispatch(messagesActions.addOneMessage({ ...msg(1000) } as any));
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(951, 1000), last_sent_message: msg(1000) });

		await store.dispatch(fetchMessages(args)).unwrap();

		expect(client.listChannelMessages.mock.calls.at(-1)).toEqual([{}, 'clan', 'channel', '0', undefined, 50, undefined]);
	});

	it('replaces a cache that no longer connects to the latest page', async () => {
		const { store } = await openThenMiss(1200);
		await store.dispatch(fetchMessages(args)).unwrap();
		expect(store.getState().messages.channelViewPortMessageIds.channel).toEqual(ids(1151, 1200));
		expect(store.getState().messages.channelMessages.channel.entities[msg(1000).id]).toBeUndefined();
		expect(selectHasMoreMessageByChannelId(store.getState() as any, 'channel')).toBe(true);
	});

	it('keeps the reading position of a user viewing older messages', async () => {
		const { store } = await openThenMiss(1200);
		store.dispatch(messagesActions.setViewingOlder({ channelId: 'channel', status: true }));
		await store.dispatch(fetchMessages(args)).unwrap();
		expect(store.getState().messages.channelViewPortMessageIds.channel).toEqual(ids(951, 1000));
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1200).id);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(true);
	});
});

describe('scoping message update and delete events by conversation', () => {
	it('does not delete a colliding message ID in another channel', () => {
		const { store } = setup();
		store.dispatch(messagesActions.addOneMessage({ id: '100', channel_id: 'channel-a', code: TypeMessage.Chat, content: { t: 'keep' } } as any));
		store.dispatch(messagesActions.addOneMessage({ id: '200', channel_id: 'channel-b', code: TypeMessage.Chat, content: { t: 'other' } } as any));

		store.dispatch(messagesActions.newMessage({ id: '100', channel_id: 'channel-b', code: TypeMessage.ChatRemove } as any));

		expect(store.getState().messages.channelMessages['channel-a'].entities['100']).toMatchObject({ content: { t: 'keep' } });
	});

	it('does not update a colliding message ID in another channel', () => {
		const { store } = setup();
		store.dispatch(messagesActions.addOneMessage({ id: '100', channel_id: 'channel-a', code: TypeMessage.Chat, content: { t: 'keep' } } as any));
		store.dispatch(messagesActions.addOneMessage({ id: '200', channel_id: 'channel-b', code: TypeMessage.Chat, content: { t: 'other' } } as any));

		store.dispatch(
			messagesActions.newMessage({ id: '100', channel_id: 'channel-b', code: TypeMessage.ChatUpdate, content: { t: 'overwritten' } } as any)
		);

		expect(store.getState().messages.channelMessages['channel-a'].entities['100']?.content).toEqual({ t: 'keep' });
	});

	it('updates a topic message when the event names the parent channel', () => {
		const { store } = setup();
		store.dispatch(messagesActions.addOneMessage({ id: 'seed', channel_id: 'topic', code: TypeMessage.Chat } as any));
		store.dispatch(messagesActions.remove({ channelId: 'topic', messageId: 'seed' }));
		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: 'parent',
				topic_id: 'topic',
				code: TypeMessage.Chat,
				content: { t: 'initial' }
			} as any)
		);

		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: 'parent',
				topic_id: '0',
				code: TypeMessage.ChatUpdate,
				content: { t: 'edited' }
			} as any)
		);

		expect(store.getState().messages.channelMessages.topic.entities['100']?.content).toEqual({ t: 'edited' });
	});

	it('deletes a topic message when the event names the parent channel', () => {
		const { store } = setup();
		store.dispatch(messagesActions.addOneMessage({ id: 'seed', channel_id: 'topic', code: TypeMessage.Chat } as any));
		store.dispatch(messagesActions.remove({ channelId: 'topic', messageId: 'seed' }));
		store.dispatch(
			messagesActions.newMessage({
				id: '100',
				channel_id: 'parent',
				topic_id: 'topic',
				code: TypeMessage.Chat,
				content: { t: 'initial' }
			} as any)
		);

		store.dispatch(messagesActions.newMessage({ id: '100', channel_id: 'parent', topic_id: '0', code: TypeMessage.ChatRemove } as any));

		expect(store.getState().messages.channelMessages.topic.entities['100']).toBeUndefined();
	});

	it('normalizes negative synthetic DM/Group clan_id when fetching and sending messages', async () => {
		const { store, client, mezon } = setup();
		client.listChannelMessages.mockResolvedValue({ messages: [] });

		await fetchMessagesCached(store.getState as any, mezon as any, '-999001', 'dm-channel', '0', undefined, undefined, true);
		expect(client.listChannelMessages).toHaveBeenCalledWith({}, '0', 'dm-channel', '0', undefined, 50, undefined);

		await store
			.dispatch(
				sendMessage({
					clanId: '-999001',
					channelId: 'dm-channel',
					senderId: 'user',
					mode: ChannelStreamMode.STREAM_MODE_DM,
					isPublic: false,
					content: { t: 'hello dm' }
				})
			)
			.unwrap();

		const sentMessages = Object.values(store.getState().messages.channelMessages['dm-channel']?.entities ?? {});
		expect(sentMessages.length).toBeGreaterThan(0);
		expect(sentMessages[0]?.clan_id).toBeUndefined();
	});

	it('routes payloads exceeding 4 KB over HTTP sendChannelMessageApi instead of writeChatMessage', async () => {
		const { store, client, mezon } = setup();
		const references = [{ message_ref_id: 'ref-1', content: JSON.stringify({ t: 'q'.repeat(3000) }) }];
		const longContent = { t: 'a'.repeat(1500) };

		const result = await store.dispatch(
			sendMessage({
				...payload,
				content: longContent,
				attachments: [],
				references: references as any,
				topicId: 'topic'
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(result.payload).toBe(true);
		expect(client.writeChatMessage).not.toHaveBeenCalled();
		expect(client.sendChannelMessage).not.toHaveBeenCalled();
		expect(client.sendChannelMessageApi).toHaveBeenCalledTimes(1);
		expect(client.sendChannelMessageApi).toHaveBeenCalledWith(
			mezon.sessionRef.current,
			'clan',
			'channel',
			2,
			true,
			longContent,
			undefined,
			[],
			references,
			undefined,
			undefined,
			'',
			undefined,
			'topic'
		);
		expect(store.getState().messages.channelMessages.topic.ids).toEqual(['901']);
		expect(store.getState().messages.channelMessages.topic.entities['901']?.isSending).toBe(false);
	});

	it('routes small payloads over writeChatMessage and returns true', async () => {
		const { store, client } = setup();

		const result = await store.dispatch(
			sendMessage({
				...payload,
				content: { t: 'short message' },
				attachments: []
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(result.payload).toBe(true);
		expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
		expect(client.sendChannelMessageApi).not.toHaveBeenCalled();
	});

	it('removes the optimistic row and resolves false on SEND_TIMEOUT', async () => {
		jest.useFakeTimers();
		try {
			const { store, client } = setup();
			client.writeChatMessage.mockReturnValue(deferred<{ message_id: string }>().promise);
			const request = store.dispatch(sendMessage({ ...payload, attachments: [], content: { t: 'Timeout' } }));
			await jest.advanceTimersByTimeAsync(0);
			expect(store.getState().messages.channelMessages.channel.ids).toHaveLength(1);
			await jest.advanceTimersByTimeAsync(30_000);
			const result = await request;
			expect(result.meta.requestStatus).toBe('fulfilled');
			expect(result.payload).toBe(false);
			expect(store.getState().messages.channelMessages.channel.ids).toEqual([]);
		} finally {
			jest.useRealTimers();
		}
	});

	it('refuses a presign-first channel message when its presign_finish patch would exceed 4 KB', async () => {
		const longPrepared = Array.from({ length: 8 }, (_, index) => ({
			...prepared,
			filename: `photo-${index}.png`,
			url: `https://cdn.example/${'x'.repeat(180)}-${index}.png`,
			uploadPath: `https://upload.example/${index}`,
			uploadName: `clan/channel/${index}_photo.png`
		}));
		jest.mocked(generatePathAttachments).mockResolvedValueOnce(longPrepared);
		const { store, client } = setup();

		const result = await store.dispatch(
			sendMessage({
				...payload,
				content: { t: 'a'.repeat(3900) },
				attachments: Array.from({ length: 8 }, (_, index) => ({ ...attachment, filename: `photo-${index}.png` }))
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(result.payload).toBe(false);
		expect(toast.error).toHaveBeenCalledWith('message:tooLongMessage');
		expect(client.writeChatMessage).not.toHaveBeenCalled();
		expect(client.sendChannelMessageApi).not.toHaveBeenCalled();
		expect(store.getState().messages.channelMessages.channel.ids).toEqual([]);
		expect(store.getState().messages.queueSending).toEqual({});
	});

	it('sends a presign-first message whose upload patch fits even though its full payload with long attachment URLs does not', async () => {
		const longPrepared = Array.from({ length: 8 }, (_, index) => ({
			...prepared,
			filename: `photo-${index}.png`,
			url: `https://cdn.example/${'x'.repeat(180)}-${index}.png`,
			uploadPath: `https://upload.example/${index}`,
			uploadName: `clan/channel/${index}_photo.png`
		}));
		jest.mocked(generatePathAttachments).mockResolvedValueOnce(longPrepared);
		const { store, client } = setup();

		const result = await store.dispatch(
			sendMessage({
				...payload,
				content: { t: 'a'.repeat(3000) },
				attachments: Array.from({ length: 8 }, (_, index) => ({ ...attachment, filename: `photo-${index}.png` }))
			})
		);

		expect(result.payload).toBe(true);
		expect(client.sendChannelMessageApi).toHaveBeenCalledTimes(1);
		expect(toast.error).not.toHaveBeenCalled();
	});

	it.each([
		['a 403 without a message', { status: 403 }],
		['a request timeout', new Error('Request timed out.')]
	])('does not retry an oversized HTTP send after %s and leaves the row failed', async (_label, failure) => {
		const { store, client } = setup();
		client.sendChannelMessageApi.mockRejectedValue(failure);

		const result = await store.dispatch(
			sendMessage({
				...payload,
				content: { t: 'a'.repeat(5000) },
				attachments: []
			})
		);

		expect(result.meta.requestStatus).toBe('rejected');
		expect(client.sendChannelMessageApi).toHaveBeenCalledTimes(1);
		expect(client.writeChatMessage).not.toHaveBeenCalled();
		const channel = store.getState().messages.channelMessages.channel;
		expect(channel?.ids).toHaveLength(1);
		expect(channel?.entities[channel.ids[0] as string]?.isError).toBe(true);
	});

	it('sends a presign-first channel reply with a long quoted message over HTTP when its patch stays under 4 KB', async () => {
		const { store, client } = setup();
		const references = [{ message_ref_id: 'ref-1', content: JSON.stringify({ t: 'q'.repeat(4000) }) }];

		const result = await store.dispatch(
			sendMessage({
				...payload,
				content: { t: 'ok' },
				attachments: [attachment],
				references: references as any
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(result.payload).toBe(true);
		expect(client.sendChannelMessageApi).toHaveBeenCalledTimes(1);
		expect(client.writeChatMessage).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('does not throw when updateToBeTopicMessage targets a channel never loaded', () => {
		const { store } = setup();

		expect(() =>
			store.dispatch(
				messagesActions.updateToBeTopicMessage({
					channelId: 'unopened',
					messageId: 'm1',
					topicId: 't1',
					creatorId: 'u1'
				})
			)
		).not.toThrow();

		expect(store.getState().messages.channelMessages['unopened']).toBeUndefined();
	});

	it('does not throw or mutate existing rows when updateToBeTopicMessage targets an unknown message id', () => {
		const { store } = setup();
		store.dispatch(messagesActions.addOneMessage({ id: '100', channel_id: 'loaded', code: TypeMessage.Chat, content: { t: 'keep' } } as any));

		expect(() =>
			store.dispatch(
				messagesActions.updateToBeTopicMessage({
					channelId: 'loaded',
					messageId: 'unknown',
					topicId: 't1',
					creatorId: 'u1'
				})
			)
		).not.toThrow();

		expect(store.getState().messages.channelMessages['loaded'].ids).toEqual(['100']);
		expect(store.getState().messages.channelMessages['loaded'].entities['100']).toMatchObject({
			code: TypeMessage.Chat,
			content: { t: 'keep' }
		});
	});

	it('updates code and topic fields while preserving other content keys on updateToBeTopicMessage', () => {
		const { store } = setup();
		store.dispatch(
			messagesActions.addOneMessage({
				id: '100',
				channel_id: 'loaded',
				code: TypeMessage.Chat,
				content: { t: 'hello', mk: [{ s: 0, e: 5 }] }
			} as any)
		);

		store.dispatch(
			messagesActions.updateToBeTopicMessage({
				channelId: 'loaded',
				messageId: '100',
				topicId: 'topic-1',
				creatorId: 'user-1'
			})
		);

		const message = store.getState().messages.channelMessages['loaded'].entities['100'];
		expect(message?.code).toBe(9);
		expect(message?.content).toEqual({ t: 'hello', mk: [{ s: 0, e: 5 }], tp: 'topic-1', cid: 'user-1' });
	});

	it('does not throw or create a bucket when ChatRemove targets an unopened topic', () => {
		const { store } = setup();

		expect(() =>
			store.dispatch(
				messagesActions.newMessage({
					id: '100',
					channel_id: 'parent',
					topic_id: 'unopened_topic',
					code: TypeMessage.ChatRemove
				} as any)
			)
		).not.toThrow();

		expect(store.getState().messages.channelMessages['unopened_topic']).toBeUndefined();
	});

	it('does not throw when remove targets a channel never loaded', () => {
		const { store } = setup();

		expect(() => store.dispatch(messagesActions.remove({ channelId: 'never', messageId: 'x' }))).not.toThrow();

		expect(store.getState().messages.channelMessages['never']).toBeUndefined();
	});

	it('keeps content reference unchanged in applyPresignRefresh when no new keys are added', () => {
		const { store } = setup();
		const initialContent = { t: 'pending', presign_finish: ['key-1'], presign_ingest: ['key-1', 'key-2'] };
		store.dispatch(
			messagesActions.addOneMessage({
				id: '950',
				channel_id: 'channel',
				code: 0,
				content: initialContent,
				create_time_seconds: 100
			} as any)
		);

		const beforeRef = store.getState().messages.channelMessages.channel.entities['950']?.content;
		store.dispatch(messagesActions.applyPresignRefresh({ channelId: 'channel', messageId: '950', presignFinish: [] }));
		expect(store.getState().messages.channelMessages.channel.entities['950']?.content).toBe(beforeRef);

		store.dispatch(messagesActions.applyPresignRefresh({ channelId: 'channel', messageId: '950', presignFinish: ['key-1'] }));
		expect(store.getState().messages.channelMessages.channel.entities['950']?.content).toBe(beforeRef);

		store.dispatch(messagesActions.applyPresignRefresh({ channelId: 'channel', messageId: '950', presignFinish: ['key-2'] }));
		const updated = store.getState().messages.channelMessages.channel.entities['950']?.content as { presign_finish?: string[] };
		expect(updated).not.toBe(beforeRef);
		expect(updated?.presign_finish).toEqual(['key-1', 'key-2']);
	});
});

describe('image QR flag', () => {
	const scanWith = (result: Promise<boolean>, found = false) => ({ result, cancel: jest.fn(), hasFound: () => found });

	it('puts is_qr into the presign_finish patch when the scan already found a QR code', async () => {
		jest.mocked(scanImageQr).mockReturnValueOnce(scanWith(Promise.resolve(true), true));
		const { store, client } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);
		expect(client.writeChatMessage.mock.calls[0][5]).not.toHaveProperty('is_qr');
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(1);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toMatchObject({ presign_finish: ['photo'], is_qr: 'true' });
	});

	it('sends a hidden edit with is_qr after the patch when the scan finishes late', async () => {
		const scan = deferred<boolean>();
		jest.mocked(scanImageQr).mockReturnValueOnce(scanWith(scan.promise));
		const { store, client } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(1);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).not.toHaveProperty('is_qr');
		scan.resolve(true);
		await new Promise(setImmediate);
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(2);
		const [, , , , , messageId, content, , , , hideEditted] = client.updateChannelMessage.mock.calls[1];
		expect(messageId).toBe('900');
		expect(JSON.parse(content)).toMatchObject({ presign_finish: ['photo'], is_qr: 'true' });
		expect(hideEditted).toBe(true);
	});

	it('sends no extra edit when the late scan finds nothing', async () => {
		const scan = deferred<boolean>();
		jest.mocked(scanImageQr).mockReturnValueOnce(scanWith(scan.promise));
		const { store, client } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);
		scan.resolve(false);
		await new Promise(setImmediate);
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(1);
	});

	it('flags a topic reply with a hidden edit instead of delaying the send', async () => {
		const scan = deferred<boolean>();
		jest.mocked(scanImageQr).mockReturnValueOnce(scanWith(scan.promise));
		const { store, client } = setup();
		await store.dispatch(handleSendTopic({ ...payload, topicId: 'topic' })).unwrap();
		expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
		expect(client.writeChatMessage.mock.calls[0][5]).not.toHaveProperty('is_qr');
		expect(waitForImageQr).not.toHaveBeenCalled();
		scan.resolve(true);
		await new Promise(setImmediate);
		const [, , channelId, , , messageId, content, , , , hideEditted, topicId, isTopic] = client.updateChannelMessage.mock.calls[0];
		expect({ channelId, messageId, hideEditted, topicId, isTopic }).toEqual({
			channelId: 'channel',
			messageId: '900',
			hideEditted: true,
			topicId: 'topic',
			isTopic: true
		});
		expect(JSON.parse(content)).toMatchObject({ is_qr: 'true' });
	});

	it('flags an anonymous send before it goes out, because anonymous messages cannot be edited', async () => {
		jest.mocked(scanImageQr).mockReturnValueOnce(scanWith(Promise.resolve(true), true));
		jest.mocked(waitForImageQr).mockResolvedValueOnce(true);
		const { store, client } = setup();
		await store.dispatch(sendMessage({ ...payload, anonymous: true })).unwrap();
		await new Promise(setImmediate);
		expect(client.writeChatMessage.mock.calls[0][5]).toMatchObject({ is_qr: 'true' });
		expect(client.updateChannelMessage).not.toHaveBeenCalled();
	});

	it('attaches bk synchronously on outgoing text messages containing bank account info', async () => {
		const { store, client } = setup();
		await store
			.dispatch(
				sendMessage({
					...payload,
					attachments: undefined,
					content: { t: 'tcb stk 1028984042' }
				})
			)
			.unwrap();
		expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
		expect(client.writeChatMessage.mock.calls[0][5]).toMatchObject({
			t: 'tcb stk 1028984042',
			bk: { bin: '970407', acc: '1028984042' }
		});
		expect(client.updateChannelMessage).not.toHaveBeenCalled();
	});

	it('attaches bk alongside is_qr in presign_finish or late hidden edit without blocking send', async () => {
		const vietQrBk = { bin: '970407', acc: '19035883770012', name: 'DANG QUOC VIET' };
		jest.mocked(scanImageQr).mockReturnValueOnce({
			...scanWith(Promise.resolve(true), true),
			getBankTransfer: () => vietQrBk
		});
		const first = setup();
		await first.store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);
		expect(JSON.parse(first.client.updateChannelMessage.mock.calls[0][6])).toMatchObject({
			presign_finish: ['photo'],
			is_qr: 'true',
			bk: vietQrBk
		});

		const lateScan = deferred<boolean>();
		const scanHolder: { bk?: typeof vietQrBk } = {};
		jest.mocked(scanImageQr).mockReturnValueOnce({
			...scanWith(lateScan.promise, false),
			getBankTransfer: () => scanHolder.bk
		});
		const second = setup();
		await second.store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);
		expect(JSON.parse(second.client.updateChannelMessage.mock.calls[0][6])).not.toHaveProperty('bk');
		scanHolder.bk = vietQrBk;
		lateScan.resolve(true);
		await new Promise(setImmediate);
		expect(second.client.updateChannelMessage).toHaveBeenCalledTimes(2);
		expect(JSON.parse(second.client.updateChannelMessage.mock.calls[1][6])).toMatchObject({
			presign_finish: ['photo'],
			is_qr: 'true',
			bk: vietQrBk
		});
	});

	it('lets the VietQR bk from the image replace the bk read from the text', async () => {
		const vietQrBk = { bin: '970436', acc: '0071000123456', name: 'NGUYEN VAN A' };
		jest.mocked(scanImageQr).mockReturnValueOnce({
			...scanWith(Promise.resolve(true), true),
			getBankTransfer: () => vietQrBk
		});
		const { store, client } = setup();
		await store.dispatch(sendMessage({ ...payload, content: { t: 'tcb stk 1028984042' } })).unwrap();
		await new Promise(setImmediate);
		expect(client.writeChatMessage.mock.calls[0][5]).toMatchObject({ bk: { bin: '970407', acc: '1028984042' } });
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(1);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[0][6])).toMatchObject({ is_qr: 'true', bk: vietQrBk });
	});

	it('sends the VietQR bk in a hidden edit when the patch went out with is_qr only', async () => {
		const vietQrBk = { bin: '970407', acc: '19035883770012' };
		const scan = deferred<boolean>();
		const scanHolder: { bk?: typeof vietQrBk } = {};
		jest.mocked(scanImageQr).mockReturnValueOnce({
			...scanWith(scan.promise, true),
			getBankTransfer: () => scanHolder.bk
		});
		const { store, client } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		await new Promise(setImmediate);
		const patchedContent = JSON.parse(client.updateChannelMessage.mock.calls[0][6]);
		expect(patchedContent).toMatchObject({ is_qr: 'true' });
		expect(patchedContent).not.toHaveProperty('bk');
		scanHolder.bk = vietQrBk;
		scan.resolve(true);
		await new Promise(setImmediate);
		expect(client.updateChannelMessage).toHaveBeenCalledTimes(2);
		expect(JSON.parse(client.updateChannelMessage.mock.calls[1][6])).toMatchObject({ is_qr: 'true', bk: vietQrBk });
	});

	it('keeps the VietQR bk from the image when a late OGP preview is attached after the patch', async () => {
		const vietQrBk = { bin: '970436', acc: '0071000123456' };
		jest.mocked(scanImageQr).mockReturnValueOnce({
			...scanWith(Promise.resolve(true), true),
			getBankTransfer: () => vietQrBk
		});
		const prefix = 'tcb stk 1028984042 ';
		const url = 'https://mezon.ai';
		const t = prefix + url;
		const target = { url: `${url}/`, index: 0, channel_id: 'channel' };
		jest.mocked(selectOgpPreview).mockReturnValue(target);
		jest.mocked(fetchOgpPreview).mockResolvedValue({ ...target, image: '', title: 'Mezon' });
		const { store, client } = setup();
		try {
			await store
				.dispatch(sendMessage({ ...payload, content: { t, mk: [{ type: EBacktickType.LINK, s: prefix.length, e: t.length }] } }))
				.unwrap();
			for (let attempt = 0; attempt < 20 && client.updateChannelMessage.mock.calls.length < 2; attempt++) {
				await new Promise(setImmediate);
			}
			expect(client.updateChannelMessage).toHaveBeenCalledTimes(2);
			const withPreview = JSON.parse(client.updateChannelMessage.mock.calls[1][6]);
			expect(withPreview).toMatchObject({ presign_finish: ['photo'], is_qr: 'true', bk: vietQrBk });
			expect(withPreview.mk).toEqual(expect.arrayContaining([expect.objectContaining({ type: EBacktickType.OGP_PREVIEW, url: target.url })]));
		} finally {
			jest.mocked(selectOgpPreview).mockReset();
			jest.mocked(fetchOgpPreview).mockReset();
		}
	});
});

describe('fetchMessages decoration dispatch', () => {
	it('never asks for the decorations of the people who sent the loaded messages', async () => {
		jest.mocked(fetchUserDecorations).mockClear();
		const { store, client } = setup();
		client.listChannelMessages.mockResolvedValueOnce({
			messages: [
				{ id: '1', channel_id: 'channel', sender_id: 'sender-1', create_time_seconds: 10 },
				{ id: '2', channel_id: 'channel', sender_id: 'sender-2', create_time_seconds: 11 }
			],
			last_sent_message: { id: '2', sender_id: 'sender-2', timestamp_seconds: 11 }
		});

		await store.dispatch(fetchMessages({ clanId: 'clan', channelId: 'channel', noCache: true, toPresent: true })).unwrap();

		expect(fetchUserDecorations).not.toHaveBeenCalled();
	});
});

describe('jumping to a message from a notification', () => {
	it.each([
		['a clan channel the inbox labels as a DM', 'clan-b', ChannelStreamMode.STREAM_MODE_DM, '/chat/clans/clan-b/channels/target'],
		['a DM', '0', ChannelStreamMode.STREAM_MODE_DM, '/chat/direct/message/target/4'],
		['a group with a synthetic clan id', '-999001', ChannelStreamMode.STREAM_MODE_GROUP, '/chat/direct/message/target/3']
	])('opens %s at its own route', async (_case, clanId, mode, path) => {
		const { store, client } = setup();
		const target = { ...serverReply(5), channel_id: 'target' };
		client.listChannelMessages.mockResolvedValue({ messages: [target] });
		const navigate = jest.fn();
		await store.dispatch(jumpToMessage({ clanId, channelId: 'target', messageId: target.id, mode, navigate })).unwrap();
		expect(navigate).toHaveBeenCalledWith(path);
	});
});

describe('paging back down to messages that arrived while reading history', () => {
	const args = { clanId: 'clan', channelId: 'channel' };
	const sequenceOf = (id: string) => Number((BigInt(id) >> BigInt(22)) - BigInt(438845456274));
	const msg = (n: number) => ({ ...serverReply(n), channel_id: 'channel', timestamp_seconds: n });
	const page = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(to - i));

	function serve(client: ReturnType<typeof setup>['client'], server: { latest: number }) {
		client.listChannelMessages.mockImplementation(async (_session, _clan, _channel, cursor, direction, limit = 50) => {
			if (!cursor || cursor === '0') return { messages: page(server.latest - limit + 1, server.latest) };
			const sequence = sequenceOf(cursor);
			if (direction === Direction_Mode.AFTER_TIMESTAMP) return { messages: page(sequence, Math.min(sequence + limit - 1, server.latest)) };
			if (direction === Direction_Mode.AROUND_TIMESTAMP) return { messages: page(sequence - 2, sequence + 47) };
			return { messages: page(Math.max(1, sequence - limit), sequence - 1) };
		});
	}

	it('reaches the newest message although the channel list still holds an older last message', async () => {
		const { store, client } = setup();
		const server = { latest: 1000 };
		serve(client, server);
		jest.mocked(selectLastSentMessageId).mockReturnValue(msg(1000) as any);
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		await store.dispatch(jumpToMessage({ ...args, messageId: msg(800).id })).unwrap();
		store.dispatch(messagesActions.setIdMessageToJump(null));
		server.latest = 1003;
		for (const n of [1001, 1002, 1003]) await store.dispatch(addNewMessage({ ...msg(n), isMe: false } as any)).unwrap();

		for (let i = 0; i < 10 && selectHasMoreBottomByChannelId(store.getState() as any, 'channel'); i++) {
			await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
			expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1003).id);
		}
		expect(store.getState().messages.channelViewPortMessageIds.channel.at(-1)).toBe(msg(1003).id);
	});

	it('reaches the newest message in a DM although the DM list still holds an older last message', async () => {
		const { store, client } = setup();
		const dm = { clanId: '0', channelId: 'channel' };
		serve(client, { latest: 1000 });
		jest.mocked(selectDmLastSentMessage).mockReturnValue(msg(820) as any);
		await store.dispatch(fetchMessages({ ...dm, noCache: true, toPresent: true })).unwrap();
		await store.dispatch(jumpToMessage({ ...dm, messageId: msg(800).id })).unwrap();
		store.dispatch(messagesActions.setIdMessageToJump(null));

		for (let i = 0; i < 10 && selectHasMoreBottomByChannelId(store.getState() as any, 'channel'); i++) {
			await store.dispatch(loadMoreMessage({ ...dm, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		}
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1000).id);
		expect(store.getState().messages.channelViewPortMessageIds.channel.at(-1)).toBe(msg(1000).id);
	});

	it.each([
		['no last message', undefined],
		['an older last message', 820]
	])('reaches the newest message in a DM after the server list answers with %s', async (_kind, listed) => {
		const { store, client } = setup();
		const dm = { clanId: '0', channelId: 'channel' };
		serve(client, { latest: 1000 });
		await store.dispatch(fetchMessages({ ...dm, noCache: true, toPresent: true })).unwrap();
		const last = listed ? msg(listed) : undefined;
		jest.mocked(selectDmLastSentMessage).mockReturnValue(last as any);
		store.dispatch(messagesActions.setManyLastMessages([{ ...last, channel_id: 'channel' } as any]));
		await store.dispatch(jumpToMessage({ ...dm, messageId: msg(800).id })).unwrap();
		store.dispatch(messagesActions.setIdMessageToJump(null));

		for (let i = 0; i < 10 && selectHasMoreBottomByChannelId(store.getState() as any, 'channel'); i++) {
			await store.dispatch(loadMoreMessage({ ...dm, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		}
		expect(store.getState().messages.channelViewPortMessageIds.channel.at(-1)).toBe(msg(1000).id);
	});

	it('takes a newer last message from the server list', () => {
		const { store } = setup();
		for (const n of [990, 1000]) {
			store.dispatch(messagesActions.setManyLastMessages([msg(n) as any]));
			expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(n).id);
		}
	});

	it('keeps the live last message when reopening a DM from cache while the DM list holds an older one', async () => {
		const { store, client } = setup();
		const dm = { clanId: '0', channelId: 'channel' };
		serve(client, { latest: 1000 });
		await store.dispatch(fetchMessages({ ...dm, noCache: true, toPresent: true })).unwrap();
		jest.mocked(shouldForceApiCall).mockReturnValue(false);
		jest.mocked(selectDmLastSentMessage).mockReturnValue(msg(820) as any);

		await store.dispatch(fetchMessages({ ...dm })).unwrap();
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1000).id);
	});

	it('uses a newer DM list last message when reopening a DM from cache so missed messages are loaded', async () => {
		const { store, client } = setup();
		const dm = { clanId: '0', channelId: 'channel' };
		const server = { latest: 1000 };
		serve(client, server);
		await store.dispatch(fetchMessages({ ...dm, noCache: true, toPresent: true })).unwrap();
		server.latest = 1010;
		jest.mocked(shouldForceApiCall).mockReturnValue(false);
		jest.mocked(selectDmLastSentMessage).mockReturnValue(msg(1010) as any);

		await store.dispatch(fetchMessages({ ...dm })).unwrap();
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1010).id);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(true);
		jest.mocked(shouldForceApiCall).mockReturnValue(true);
		await store.dispatch(loadMoreMessage({ ...dm, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		expect(store.getState().messages.channelViewPortMessageIds.channel.at(-1)).toBe(msg(1010).id);
	});

	it('does not give a topic the parent channel last message', async () => {
		const { store, client } = setup();
		const reply = (n: number) => ({ ...serverReply(n), channel_id: 'topic', topic_id: 'topic', timestamp_seconds: n });
		jest.mocked(selectLastSentMessageId).mockReturnValue(msg(5000) as any);
		client.listChannelMessages.mockResolvedValueOnce({ messages: [reply(2), reply(1)] });
		await store
			.dispatch(fetchMessages({ ...args, topicId: 'topic', messageId: reply(3).id, direction: Direction_Mode.BEFORE_TIMESTAMP, noCache: true }))
			.unwrap();
		expect(store.getState().messages.lastMessageByChannel.topic?.id).not.toBe(msg(5000).id);
	});

	it('uses the channel-list last message only when the store has none with an id', async () => {
		const { store, client } = setup();
		serve(client, { latest: 1000 });
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		jest.mocked(selectLastSentMessageId).mockReturnValue(msg(990) as any);
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.BEFORE_TIMESTAMP })).unwrap();
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1000).id);
		store.dispatch(messagesActions.setLastMessage({ channel_id: 'channel' } as any));
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.BEFORE_TIMESTAMP })).unwrap();
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(990).id);
	});

	it('does not bring back a deleted channel-list last message after healing', async () => {
		const { store, client } = setup();
		serve(client, { latest: 1000 });
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		jest.mocked(selectLastSentMessageId).mockReturnValue(msg(1001) as any);
		store.dispatch(messagesActions.setLastMessage({ ...msg(1001), channel_id: 'channel' } as any));
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.BEFORE_TIMESTAMP })).unwrap();
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1000).id);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(false);
	});

	it('shows the latest page on its own when the AFTER window cannot cross a run of deleted rows', async () => {
		const { store, client } = setup();
		const exists = (n: number) => (n >= 1 && n <= 100) || (n >= 150 && n <= 500);
		const rows = (from: number, to: number) =>
			Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => to - i)
				.filter(exists)
				.map(msg);
		client.listChannelMessages.mockImplementation(async (_session, _clan, _channel, cursor, direction, limit = 50) => {
			if (!cursor || cursor === '0') return { messages: rows(451, 500) };
			const sequence = sequenceOf(cursor);
			if (direction === Direction_Mode.AFTER_TIMESTAMP) return { messages: rows(sequence, sequence + limit - 1) };
			if (direction === Direction_Mode.AROUND_TIMESTAMP) return { messages: rows(sequence - limit / 2, sequence + limit / 2 - 1) };
			return { messages: rows(sequence - limit, sequence - 1) };
		});
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		await store.dispatch(jumpToMessage({ ...args, messageId: msg(90).id })).unwrap();
		store.dispatch(messagesActions.setIdMessageToJump(null));
		expect(store.getState().messages.channelViewPortMessageIds.channel.at(-1)).toBe(msg(100).id);
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		const viewport = store.getState().messages.channelViewPortMessageIds.channel;
		expect(viewport).not.toContain(msg(100).id);
		expect(viewport.at(-1)).toBe(msg(500).id);
	});

	const removeNewest = async (viewport: number[]) => {
		const { store, client } = setup();
		const server = { latest: 1000 };
		serve(client, server);
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		store.dispatch(messagesActions.setViewportIds({ channelId: 'channel', viewportIds: viewport.map((n) => msg(n).id) }));
		store.dispatch(messagesActions.setViewingOlder({ channelId: 'channel', status: true }));
		server.latest = 999;
		store.dispatch(messagesActions.newMessage({ id: msg(1000).id, channel_id: 'channel', code: TypeMessage.ChatRemove } as any));
		return store;
	};

	it('still reaches the newest message after the last one is deleted while an old part is shown', async () => {
		const store = await removeNewest([951, 952, 953]);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(true);
		for (let i = 0; i < 5 && selectHasMoreBottomByChannelId(store.getState() as any, 'channel'); i++) {
			await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		}
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(false);
		expect(store.getState().messages.channelViewPortMessageIds.channel.at(-1)).toBe(msg(999).id);
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(999).id);
	});

	it('takes the message before the deleted one when the end of the chat is on screen', async () => {
		const store = await removeNewest([998, 999, 1000]);
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(999).id);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(false);
	});

	it.each([true, false])('is at the end of the chat after its only message is deleted (viewing older: %s)', (status) => {
		const { store } = setup();
		store.dispatch(messagesActions.newMessage(msg(1) as any));
		store.dispatch(messagesActions.setViewportIds({ channelId: 'channel', viewportIds: [msg(1).id] }));
		store.dispatch(messagesActions.setViewingOlder({ channelId: 'channel', status }));
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1).id);
		store.dispatch(messagesActions.remove({ channelId: 'channel', messageId: msg(1).id }));
		expect(store.getState().messages.lastMessageByChannel.channel).toBeUndefined();
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(false);
	});

	it('reaches the newest reply of a topic after the last one is deleted while an old part is shown', async () => {
		const { store, client } = setup();
		const reply = (n: number) => ({ ...serverReply(n), topic_id: 'topic', timestamp_seconds: n });
		for (const n of [1, 2, 3]) store.dispatch(messagesActions.newMessage(reply(n) as any));
		store.dispatch(messagesActions.setViewportIds({ channelId: 'topic', viewportIds: [reply(1).id] }));
		store.dispatch(messagesActions.setViewingOlder({ channelId: 'topic', status: true }));
		store.dispatch(messagesActions.remove({ channelId: 'topic', messageId: reply(3).id }));
		client.listChannelMessages.mockResolvedValueOnce({ messages: [reply(2), reply(1)] }).mockResolvedValueOnce({ messages: [reply(2)] });
		for (let i = 0; i < 5 && selectHasMoreBottomByChannelId(store.getState() as any, 'topic'); i++) {
			await store.dispatch(loadMoreMessage({ ...args, topicId: 'topic', direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		}
		expect(client.listChannelMessages).toHaveBeenCalledTimes(2);
		expect(store.getState().messages.channelViewPortMessageIds.topic.at(-1)).toBe(reply(2).id);
		expect(store.getState().messages.lastMessageByChannel.topic?.id).toBe(reply(2).id);
	});

	it('heals a last message the server no longer has once paging reaches the end', async () => {
		const { store, client } = setup();
		serve(client, { latest: 1000 });
		await store.dispatch(fetchMessages({ ...args, noCache: true, toPresent: true })).unwrap();
		store.dispatch(messagesActions.setLastMessage({ ...msg(1001), channel_id: 'channel' } as any));
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(true);
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		expect(store.getState().messages.lastMessageByChannel.channel?.id).toBe(msg(1000).id);
		expect(selectHasMoreBottomByChannelId(store.getState() as any, 'channel')).toBe(false);
		const calls = client.listChannelMessages.mock.calls.length;
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		expect(client.listChannelMessages).toHaveBeenCalledTimes(calls);
	});

	function windowWithFailedSend(lastId: string, local: object = { isError: true, isSending: false }) {
		const { store, client } = setup();
		const failed = { ...msg(0), id: '7533381954785059356', ...local };
		[...page(901, 950), failed].forEach((message) => store.dispatch(messagesActions.addOneMessage(message as any)));
		store.dispatch(
			messagesActions.setViewportIds({
				channelId: 'channel',
				viewportIds: [
					...page(901, 950)
						.reverse()
						.map((m) => m.id),
					failed.id
				]
			})
		);
		store.dispatch(messagesActions.setLastMessage({ ...msg(sequenceOf(lastId)), channel_id: 'channel' } as any));
		return { store, client, failed };
	}

	it.each([
		['failed', { isError: true, isSending: false }],
		['sending', { isSending: true }],
		['ephemeral', { code: TypeMessage.Ephemeral }]
	])('pages forward from the newest server row instead of a %s row', async (_kind, local) => {
		const { store, client } = windowWithFailedSend(msg(1000).id, local);
		client.listChannelMessages.mockResolvedValueOnce({ messages: page(951, 1000) });
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		expect(client.listChannelMessages).toHaveBeenCalledTimes(1);
		expect(client.listChannelMessages.mock.calls[0][3]).toBe(msg(950).id);
	});

	it('does not page forward once the last message is shown above a failed send', async () => {
		const { store, client } = windowWithFailedSend(msg(949).id);
		await store.dispatch(loadMoreMessage({ ...args, direction: Direction_Mode.AFTER_TIMESTAMP })).unwrap();
		expect(client.listChannelMessages).not.toHaveBeenCalled();
	});

	it('marks the newest server row as seen instead of a failed send', () => {
		const { store } = windowWithFailedSend(msg(950).id);
		expect(selectLastMessageViewportByChannelId(store.getState() as any, 'channel')?.id).toBe(msg(950).id);
	});
});

describe('attachment cleanup while viewing older messages', () => {
	it.each([false, true])('releases unused URLs after sending finishes (failure: %s)', async (fail) => {
		const { store, client } = setup();
		store.dispatch(messagesActions.setViewingOlder({ channelId: 'channel', status: true }));
		const pending = deferred<string[]>();
		jest.mocked(getWebUploadedAttachments).mockReturnValue(pending.promise);
		const request = store.dispatch(sendMessage(payload));
		for (let i = 0; i < 100 && !jest.mocked(getWebUploadedAttachments).mock.calls.length; i++) await Promise.resolve();
		expect(getWebUploadedAttachments).toHaveBeenCalledTimes(1);
		expect(revokePreSendAttachmentUrls).not.toHaveBeenCalled();
		if (fail) pending.reject(new Error('upload failed'));
		else pending.resolve(['photo']);
		await request;
		expect(client.writeChatMessage).toHaveBeenCalled();
		expect(revokePreSendAttachmentUrls).toHaveBeenCalledWith(
			expect.objectContaining({ url: 'blob:original', local_source: 'blob:independent-preview' })
		);
	});

	it('releases unused URLs when preparing the send fails before there is a message row', async () => {
		const { store } = setup();
		store.dispatch(messagesActions.setViewingOlder({ channelId: 'channel', status: true }));
		jest.mocked(generatePathAttachments).mockRejectedValue(new Error('presign failed'));
		await store.dispatch(sendMessage(payload));
		expect(revokePreSendAttachmentUrls).toHaveBeenCalledWith(
			expect.objectContaining({ url: 'blob:original', local_source: 'blob:independent-preview' })
		);
	});

	it('keeps a visible message preview alive after the upload completes', async () => {
		const { store } = setup();
		await store.dispatch(sendMessage(payload)).unwrap();
		expect(releasedAttachmentUrls.length).toBeGreaterThan(0);
		for (const { attachment, keep } of releasedAttachmentUrls) {
			if ((attachment as { local_source?: string }).local_source === 'blob:independent-preview')
				expect(keep?.has('blob:independent-preview')).toBe(true);
		}
	});
});

describe('sending with real blob URLs', () => {
	const fileUtils = jest.requireActual<typeof FileUtils>('../../../../utils/src/lib/utils/file');
	const draft = jest.requireActual<typeof AttachmentDraft>('./references.slice');
	let urls: string[];
	let createUrl: jest.SpyInstance;

	beforeEach(() => {
		urls = [];
		const create = URL.createObjectURL.bind(URL);
		createUrl = jest.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
			const url = create(blob);
			urls.push(url);
			return url;
		});
		jest.mocked(createLocalPreviewUrl).mockImplementation(fileUtils.createLocalPreviewUrl);
		jest.mocked(revokePreSendAttachmentUrls).mockImplementation(fileUtils.revokePreSendAttachmentUrls);
		jest.mocked(generatePathAttachments).mockImplementation(async (_client, _session, files) =>
			files.map((file) => ({ ...file, url: prepared.url, uploadPath: prepared.uploadPath, uploadName: prepared.uploadName }))
		);
	});

	afterEach(() => {
		for (const url of urls) {
			fileUtils.forgetLocalPreview(url);
			URL.revokeObjectURL(url);
		}
		createUrl.mockRestore();
		jest.mocked(createLocalPreviewUrl).mockImplementation(() => 'blob:independent-preview');
	});

	function localAttachment() {
		const file = new File(['image bytes'], 'photo.png', { type: 'image/png' });
		return { ...attachment, url: URL.createObjectURL(file), _sourceFile: file };
	}

	async function readable(url: string) {
		return (await fetch(url)).text();
	}

	it.each(['success', 'presign-failure', 'upload-failure'])('releases every blob from an offscreen send on %s', async (outcome) => {
		const { store } = setup();
		const local = localAttachment();
		store.dispatch(messagesActions.setViewingOlder({ channelId: 'channel', status: true }));
		if (outcome === 'presign-failure') jest.mocked(generatePathAttachments).mockRejectedValueOnce(new Error('presign failed'));
		if (outcome === 'upload-failure') jest.mocked(getWebUploadedAttachments).mockRejectedValueOnce(new Error('upload failed'));
		await store.dispatch(sendMessage({ ...payload, attachments: [local] }));
		expect(urls.length).toBe(2);
		for (const url of urls) await expect(readable(url)).rejects.toThrow();
	});

	it('keeps uploads readable after clearing the composer, and keeps the row preview after completion', async () => {
		const { store } = setup();
		const local = localAttachment();
		const prepare = deferred<any[]>();
		jest.mocked(generatePathAttachments).mockReturnValueOnce(prepare.promise);
		let draftState = draft.referencesReducer(
			undefined,
			draft.referencesActions.setAtachmentAfterUpload({ channelId: 'channel', files: [local] })
		);
		const sending = store.dispatch(sendMessage({ ...payload, attachments: [local] }));
		draftState = draft.referencesReducer(draftState, draft.referencesActions.clearAttachmentDraftAfterSend('channel'));
		expect(draftState.attachmentAfterUpload.channel).toBeUndefined();
		await expect(readable(local.url)).resolves.toBe('image bytes');
		prepare.resolve([{ ...local, url: prepared.url, uploadPath: prepared.uploadPath, uploadName: prepared.uploadName }]);
		await sending.unwrap();
		await expect(readable(local.url)).rejects.toThrow();
		const preview = store.getState().messages.channelMessages.channel.entities['900'].attachments?.[0].local_source;
		await expect(readable(preview as string)).resolves.toBe('image bytes');
	});

	it('can retry after a failed presign without losing the original File or leaking the previous preview', async () => {
		const { store } = setup();
		const local = localAttachment();
		jest.mocked(generatePathAttachments).mockRejectedValueOnce(new Error('presign failed'));
		await store.dispatch(sendMessage({ ...payload, attachments: [local] }));
		const [id] = store.getState().messages.channelMessages.channel.ids;
		const failed = store.getState().messages.channelMessages.channel.entities[id];
		await expect(readable(failed.attachments?.[0].local_source as string)).resolves.toBe('image bytes');
		await expect(readable(local.url)).resolves.toBe('image bytes');
		await store.dispatch(resendMessage({ channelId: 'channel', messageId: id as string })).unwrap();
		await expect(readable(failed.attachments?.[0].local_source as string)).rejects.toThrow();
		await expect(readable(local.url)).rejects.toThrow();
		const sent = store.getState().messages.channelMessages.channel.entities['900'];
		await expect(readable(sent.attachments?.[0].local_source as string)).resolves.toBe('image bytes');
		expect(jest.mocked(getWebUploadedAttachments).mock.calls[0][0].attachments[0]).toHaveProperty('_sourceFile', local._sourceFile);
	});

	it.each(['escape', 'empty-list'])('revokes actual draft URLs via %s without touching a different draft', async (action) => {
		const local = localAttachment();
		const keep = localAttachment();
		let state = draft.referencesReducer(undefined, draft.referencesActions.setAtachmentAfterUpload({ channelId: 'channel', files: [local] }));
		state = draft.referencesReducer(state, draft.referencesActions.setAtachmentAfterUpload({ channelId: 'other', files: [keep] }));
		draft.referencesReducer(
			state,
			action === 'escape'
				? draft.referencesActions.clearAttachmentDraft('channel')
				: draft.referencesActions.setAtachmentAfterUpload({ channelId: 'channel', files: [] })
		);
		await expect(readable(local.url)).rejects.toThrow();
		await expect(readable(keep.url)).resolves.toBe('image bytes');
	});
});

describe('selectMessageViewportIdsByChannelId performance and invariants (ASTRA-F1-08)', () => {
	const makeMessage = (seq: number) => ({
		id: String(1000 + seq),
		channel_id: 'channel',
		code: TypeMessage.Chat,
		content: { t: `msg ${seq}` },
		create_time_seconds: seq,
		sender_id: 'user'
	});

	it('resolves the 50-row viewport on live appends without scanning all cached message IDs', async () => {
		const { store } = setup();
		for (let i = 1; i <= 2000; i++) {
			store.dispatch(messagesActions.addOneMessage(makeMessage(i) as never));
		}
		const initialViewport = Array.from({ length: 50 }, (_, idx) => String(1000 + 1951 + idx));
		store.dispatch(messagesActions.setViewportIds({ channelId: 'channel', viewportIds: initialViewport }));

		await store.dispatch(addNewMessage(makeMessage(2001) as never));

		const state = store.getState();
		let idReads = 0;
		const channelData = state.messages.channelMessages.channel;
		const proxiedIds = new Proxy(channelData.ids, {
			get(target, prop, receiver) {
				if (typeof prop === 'string' && /^\d+$/.test(prop)) {
					idReads += 1;
				}
				return Reflect.get(target, prop, receiver);
			}
		});
		const trackedState = {
			...state,
			messages: {
				...state.messages,
				channelMessages: {
					...state.messages.channelMessages,
					channel: {
						...channelData,
						ids: proxiedIds
					}
				}
			}
		};

		const resolved = selectMessageViewportIdsByChannelId(trackedState as never, 'channel');
		expect(idReads).toBe(0);
		expect(resolved).toHaveLength(50);
		expect(resolved[0]).toBe(String(1000 + 1952));
		expect(resolved[49]).toBe(String(1000 + 2001));
	});

	it('preserves raw stored viewport order on pending send -> remote S (< F) -> ACK for read receipts while keeping display order sorted', async () => {
		const ack = deferred<{ message_id: string }>();
		const { store, client } = setup();
		client.writeChatMessage.mockReturnValueOnce(ack.promise);

		store.dispatch(
			messagesActions.addOneMessage({
				id: '100',
				channel_id: 'channel',
				code: TypeMessage.Chat,
				content: { t: 'old' },
				create_time_seconds: 1,
				sender_id: 'peer'
			} as never)
		);
		store.dispatch(messagesActions.setViewportIds({ channelId: 'channel', viewportIds: ['100'] }));

		const request = store.dispatch(sendMessage({ ...payload, attachments: [], content: { t: 'Local upload' } }));
		await new Promise(setImmediate);

		const viewportBeforeRemote = store.getState().messages.channelViewPortMessageIds.channel;
		expect(viewportBeforeRemote).toHaveLength(2);
		const fakeId = viewportBeforeRemote[1];

		await store
			.dispatch(
				addNewMessage({
					id: '200',
					channel_id: 'channel',
					code: TypeMessage.Chat,
					content: { t: 'Remote' },
					create_time_seconds: 2,
					sender_id: 'peer',
					isMe: false
				} as never)
			)
			.unwrap();

		expect(store.getState().messages.channelViewPortMessageIds.channel).toEqual(['100', fakeId, '200']);
		expect(selectLastMessageViewportByChannelId(store.getState() as never, 'channel')?.id).toBe('200');
		expect(selectMessageViewportIdsByChannelId(store.getState() as never, 'channel')).toEqual(['100', '200', fakeId]);

		ack.resolve({ message_id: '300' });
		await request.unwrap();

		expect(store.getState().messages.channelViewPortMessageIds.channel).toEqual(['100', '300', '200']);
		expect(selectMessageViewportIdsByChannelId(store.getState() as never, 'channel')).toEqual(['100', '200', '300']);
	});

	it('preserves raw sliding window eviction parity on full 50-row viewport with delayed older ID followed by new ID', async () => {
		const { store } = setup();
		const initialIds: string[] = [];
		for (let seq = 101; seq <= 150; seq++) {
			const id = String(seq);
			initialIds.push(id);
			store.dispatch(
				messagesActions.addOneMessage({
					id,
					channel_id: 'channel',
					code: TypeMessage.Chat,
					content: { t: `msg ${seq}` },
					create_time_seconds: seq,
					sender_id: 'peer'
				} as never)
			);
		}
		store.dispatch(messagesActions.setViewportIds({ channelId: 'channel', viewportIds: initialIds }));

		await store
			.dispatch(
				addNewMessage({
					id: '100',
					channel_id: 'channel',
					code: TypeMessage.Chat,
					content: { t: 'delayed 100' },
					create_time_seconds: 100,
					sender_id: 'peer',
					isMe: false
				} as never)
			)
			.unwrap();

		const rawAfterDelayed = store.getState().messages.channelViewPortMessageIds.channel;
		expect(rawAfterDelayed).toHaveLength(50);
		expect(rawAfterDelayed[0]).toBe('102');
		expect(rawAfterDelayed.at(-1)).toBe('100');

		const displayAfterDelayed = selectMessageViewportIdsByChannelId(store.getState() as never, 'channel');
		expect(displayAfterDelayed[0]).toBe('100');
		expect(displayAfterDelayed[1]).toBe('102');
		expect(displayAfterDelayed.at(-1)).toBe('150');

		await store
			.dispatch(
				addNewMessage({
					id: '151',
					channel_id: 'channel',
					code: TypeMessage.Chat,
					content: { t: 'new 151' },
					create_time_seconds: 151,
					sender_id: 'peer',
					isMe: false
				} as never)
			)
			.unwrap();

		const rawAfterNew = store.getState().messages.channelViewPortMessageIds.channel;
		expect(rawAfterNew).toHaveLength(50);
		expect(rawAfterNew[0]).toBe('103');
		expect(rawAfterNew.slice(-3)).toEqual(['150', '100', '151']);
		expect(rawAfterNew).toContain('100');
		expect(rawAfterNew).not.toContain('102');

		const displayAfterNew = selectMessageViewportIdsByChannelId(store.getState() as never, 'channel');
		expect(displayAfterNew).toHaveLength(50);
		expect(displayAfterNew[0]).toBe('100');
		expect(displayAfterNew[1]).toBe('103');
		expect(displayAfterNew.at(-1)).toBe('151');
	});

	it('preserves reference stability on unrelated edits, drops stale IDs, deduplicates/orders out-of-order IDs, and keeps empty-viewport tail fallback', () => {
		const { store } = setup();
		for (let i = 1; i <= 120; i++) {
			store.dispatch(messagesActions.addOneMessage(makeMessage(i) as never));
		}

		// Empty viewport falls back to trailing 100 IDs.
		const fallback = selectMessageViewportIdsByChannelId(store.getState() as never, 'channel');
		expect(fallback).toHaveLength(100);
		expect(fallback[0]).toBe(String(1000 + 21));
		expect(fallback[99]).toBe(String(1000 + 120));

		// Ordered valid viewport keeps exact array reference across unrelated message edit.
		const ordered = ['1118', '1119', '1120'];
		store.dispatch(messagesActions.setViewportIds({ channelId: 'channel', viewportIds: ordered }));
		const beforeEdit = selectMessageViewportIdsByChannelId(store.getState() as never, 'channel');
		expect(beforeEdit).toEqual(['1118', '1119', '1120']);

		store.dispatch(
			messagesActions.newMessage({
				...makeMessage(119),
				code: TypeMessage.ChatUpdate,
				content: { t: 'edited' }
			} as never)
		);
		const afterEdit = selectMessageViewportIdsByChannelId(store.getState() as never, 'channel');
		expect(afterEdit).toBe(beforeEdit);

		// Missing, duplicate, and out-of-order IDs are filtered, deduped, and sorted by adapter order.
		store.dispatch(
			messagesActions.setViewportIds({
				channelId: 'channel',
				viewportIds: ['1120', 'missing-id', '1118', '1120', '1119']
			})
		);
		expect(selectMessageViewportIdsByChannelId(store.getState() as never, 'channel')).toEqual(['1118', '1119', '1120']);
	});
});

describe('reply updates on edit and delete (ASTRA-F1-07)', () => {
	const makeMessage = (seq: number, messageRefId?: string) => ({
		id: String(2000 + seq),
		channel_id: 'channel',
		code: TypeMessage.Chat,
		content: { t: `msg ${seq}` },
		create_time_seconds: seq,
		sender_id: 'user',
		...(messageRefId ? { references: [{ message_ref_id: messageRefId, content: '{"t":"original"}' }] } : {})
	});

	it('updates every reply on edit without materializing or filtering the full entity array, and tombstones replies on delete', () => {
		const { store } = setup();
		for (let i = 1; i <= 1000; i++) {
			const refId = i === 700 || i === 800 ? '2500' : undefined;
			store.dispatch(messagesActions.addOneMessage(makeMessage(i, refId) as never));
		}

		let selectAllMapCalls = 0;
		const origMap = Array.prototype.map;
		const mapSpy = jest.spyOn(Array.prototype, 'map').mockImplementation(function (
			this: unknown[],
			callback: (value: unknown, index: number, array: unknown[]) => unknown,
			thisArg?: unknown
		) {
			if (this.length >= 999 && !(new Error().stack ?? '').includes('sorted_state_adapter')) {
				selectAllMapCalls += 1;
			}
			return origMap.call(this, callback as never, thisArg);
		});

		let fullArrayFilterCalls = 0;
		const origFilter = Array.prototype.filter;
		const filterSpy = jest.spyOn(Array.prototype, 'filter').mockImplementation(function (
			this: unknown[],
			predicate: (value: unknown, index: number, array: unknown[]) => unknown,
			thisArg?: unknown
		) {
			if (this.length >= 999) {
				fullArrayFilterCalls += 1;
			}
			return origFilter.call(this, predicate as never, thisArg);
		});

		try {
			store.dispatch(
				messagesActions.newMessage({
					id: '2600',
					channel_id: 'channel',
					code: TypeMessage.ChatUpdate,
					content: { t: 'edited 600' },
					update_time_seconds: 10
				} as never)
			);
			expect(selectAllMapCalls).toBe(0);
			expect(fullArrayFilterCalls).toBe(0);

			store.dispatch(
				messagesActions.newMessage({
					id: '2500',
					channel_id: 'channel',
					code: TypeMessage.ChatUpdate,
					content: { t: 'edited 500' },
					update_time_seconds: 11
				} as never)
			);
			expect(selectAllMapCalls).toBe(0);
			expect(fullArrayFilterCalls).toBe(0);
			const entitiesAfterEdit = store.getState().messages.channelMessages.channel.entities;
			expect(entitiesAfterEdit['2700'].references?.[0]?.content).toBe('{"t":"edited 500"}');
			expect(entitiesAfterEdit['2800'].references?.[0]?.content).toBe('{"t":"edited 500"}');
		} finally {
			mapSpy.mockRestore();
			filterSpy.mockRestore();
		}

		store.dispatch(
			messagesActions.newMessage({
				id: '2500',
				channel_id: 'channel',
				code: TypeMessage.ChatRemove
			} as never)
		);
		const entitiesAfterDelete = store.getState().messages.channelMessages.channel.entities;
		expect(entitiesAfterDelete['2500']).toBeUndefined();
		expect(entitiesAfterDelete['2700'].references?.[0]?.content).toBe('{"t":"Original message was deleted"}');
		expect(entitiesAfterDelete['2700'].references?.[0]?.message_ref_id).toBeUndefined();
		expect(entitiesAfterDelete['2800'].references?.[0]?.content).toBe('{"t":"Original message was deleted"}');
		expect(entitiesAfterDelete['2800'].references?.[0]?.message_ref_id).toBeUndefined();
	});

	it('keeps Immer draft proxy allocations flat when cached channel history grows from 1,000 to 5,000 with fixed reply count', () => {
		const countEditProxies = (totalMessages: number) => {
			const initState = messagesReducer(undefined, { type: '@@INIT' });
			const ids: string[] = [];
			const entities: Record<string, ReturnType<typeof makeMessage>> = {};
			for (let i = 1; i <= totalMessages; i++) {
				const refId = i === 700 || i === 800 ? '2500' : undefined;
				const msg = makeMessage(i, refId);
				ids.push(msg.id);
				entities[msg.id] = msg;
			}
			const baseState = {
				...initState,
				channelMessages: {
					channel: {
						id: 'channel',
						ids,
						entities
					}
				}
			};
			const editAction = messagesActions.newMessage({
				id: '2500',
				channel_id: 'channel',
				code: TypeMessage.ChatUpdate,
				content: { t: 'edited 500' },
				update_time_seconds: 11
			} as never);

			const proxySpy = jest.spyOn(Proxy, 'revocable');
			try {
				const nextState = messagesReducer(baseState as never, editAction);
				return { proxyCount: proxySpy.mock.calls.length, nextState };
			} finally {
				proxySpy.mockRestore();
			}
		};

		const at1000 = countEditProxies(1000);
		const at5000 = countEditProxies(5000);

		expect(at1000.nextState.channelMessages.channel.entities['2700']?.references?.[0]?.content).toBe('{"t":"edited 500"}');
		expect(at1000.nextState.channelMessages.channel.entities['2800']?.references?.[0]?.content).toBe('{"t":"edited 500"}');
		expect(at5000.nextState.channelMessages.channel.entities['2700']?.references?.[0]?.content).toBe('{"t":"edited 500"}');
		expect(at5000.nextState.channelMessages.channel.entities['2800']?.references?.[0]?.content).toBe('{"t":"edited 500"}');

		expect(at5000.proxyCount).toBe(at1000.proxyCount);
		expect(at1000.proxyCount).toBeLessThan(50);
	});

	it('accepts TypeMessage.CalendarEvent in newMessage reducer', () => {
		const initState = messagesReducer(undefined, { type: '@@INIT' });
		const nextState = messagesReducer(
			initState,
			messagesActions.newMessage({
				id: '9001',
				channel_id: 'channel-cal',
				code: TypeMessage.CalendarEvent,
				content: {
					t: 'Mai 9h họp',
					cal: { title: 'Họp', start: 1797904800 }
				},
				create_time_seconds: 1797822000
			} as never)
		);
		expect(nextState.channelMessages['channel-cal'].entities['9001']?.code).toBe(TypeMessage.CalendarEvent);
		expect(nextState.channelMessages['channel-cal'].entities['9001']?.content?.cal).toEqual({
			title: 'Họp',
			start: 1797904800
		});
	});

	it('preserves and updates sender_name and sender_avatar in updateMessageReactions', () => {
		const initState = messagesReducer(undefined, { type: '@@INIT' });
		const baseState = messagesReducer(
			initState,
			messagesActions.addOneMessage({
				id: 'msg-react-1',
				channel_id: 'channel-react',
				code: TypeMessage.Chat,
				content: { t: 'hello' },
				reactions: []
			} as never)
		);

		const afterFirst = messagesReducer(
			baseState,
			messagesActions.updateMessageReactions({
				id: 'r-1',
				channel_id: 'channel-react',
				message_id: 'msg-react-1',
				emoji_id: 'emoji-1',
				emoji: ':+1:',
				sender_id: 'user-1',
				sender_name: 'Alice',
				sender_avatar: 'https://cdn.example/a1.png',
				count: 1,
				action: false
			} as never)
		);

		expect(afterFirst.channelMessages['channel-react'].entities['msg-react-1']?.reactions).toEqual([
			expect.objectContaining({
				emoji_id: 'emoji-1',
				sender_id: 'user-1',
				sender_name: 'Alice',
				sender_avatar: 'https://cdn.example/a1.png',
				count: 1
			})
		]);

		const afterRepeat = messagesReducer(
			afterFirst,
			messagesActions.updateMessageReactions({
				id: 'r-1',
				channel_id: 'channel-react',
				message_id: 'msg-react-1',
				emoji_id: 'emoji-1',
				emoji: ':+1:',
				sender_id: 'user-1',
				sender_name: 'Alice Updated',
				sender_avatar: 'https://cdn.example/a2.png',
				count: 1,
				action: false
			} as never)
		);

		expect(afterRepeat.channelMessages['channel-react'].entities['msg-react-1']?.reactions).toEqual([
			expect.objectContaining({
				emoji_id: 'emoji-1',
				sender_id: 'user-1',
				sender_name: 'Alice Updated',
				sender_avatar: 'https://cdn.example/a2.png',
				count: 2
			})
		]);

		const afterRemove = messagesReducer(
			afterRepeat,
			messagesActions.updateMessageReactions({
				id: 'r-1',
				channel_id: 'channel-react',
				message_id: 'msg-react-1',
				emoji_id: 'emoji-1',
				emoji: ':+1:',
				sender_id: 'user-1',
				count: 0,
				action: true
			} as never)
		);

		expect(afterRemove.channelMessages['channel-react'].entities['msg-react-1']?.reactions).toEqual([
			expect.objectContaining({
				emoji_id: 'emoji-1',
				sender_id: 'user-1',
				count: 0
			})
		]);
	});
});
