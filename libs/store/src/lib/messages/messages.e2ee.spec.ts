import { KeyStore, KeyStoreError, MessageCrypt, PublicKeyMaterial } from '@mezon/utils';
import { configureStore } from '@reduxjs/toolkit';
import { ChannelStreamMode } from 'mezon-js';
import { e2eeReducer } from '../e2ee/e2ee.slice';
import { fetchMessages, mapMessageChannelToEntityAction, messagesReducer, sendMessage } from './messages.slice';

const mockSelectDirectById = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/e2ee'),
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	...jest.requireActual('../../../../utils/src/lib/utils/bankTransfer'),
	...jest.requireActual('../../../../utils/src/lib/utils/socketErrors'),
	mergePresignFinishContent: jest.requireActual('../../../../utils/src/lib/utils/presignFinish').mergePresignFinishContent,
	presignedUrlExpiry: jest.requireActual('../../../../transport/src/lib/ingest').presignedUrlExpiry,
	TypeMessage: { Chat: 0, ChatUpdate: 1, ChatRemove: 2, Ephemeral: 12, CalendarEvent: 20 },
	EMessageCode: { FIRST_MESSAGE: 4 },
	Direction_Mode: { BEFORE_TIMESTAMP: 3, AFTER_TIMESTAMP: 1, AROUND_TIMESTAMP: 2 },
	LIMIT_MESSAGE: 50,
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
jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }));
jest.mock('../account/account.slice', () => ({ selectAllAccount: () => ({ user: { id: 'bob' } }) }));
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
	selectDmLastSentMessage: () => undefined,
	selectLastSentMessageId: () => undefined
}));
jest.mock('../channels/channels.slice', () => ({
	selectShowScrollDownButton: () => false,
	channelsActions: { setScrollDownVisibility: (payload: unknown) => ({ type: 'test/scrollDown', payload }) }
}));
jest.mock('../clanProfile/clanProfile.slice', () => ({ selectUserClanProfileByClanID: () => () => undefined }));
jest.mock('../clans/clans.slice', () => ({ selectClanExists: () => () => true }));
jest.mock('../direct/direct.slice', () => ({
	selectDirectById: (state: unknown, id: string) => mockSelectDirectById(state, id),
	selectDirectMessageEntities: () => ({})
}));
jest.mock('../threads/threads.slice', () => ({}));
jest.mock('../helpers', () => ({
	getMezonCtx: ({ extra }: { extra: { mezon: unknown } }) => extra.mezon,
	ensureSession: jest.fn(async (mezon: unknown) => mezon),
	ensureSocket: jest.fn(async (mezon: unknown) => mezon),
	withRetry: (request: (session: unknown) => unknown) => request({})
}));
jest.mock('./ogpPreview', () => ({ fetchOgpPreview: jest.fn() }));
jest.mock('./references.slice', () => ({
	selectOgpData: () => undefined,
	selectOgpPreview: () => undefined,
	referencesActions: { clearOgpData: () => ({ type: 'test/clearOgp' }) }
}));

const memoryKeys = new Map<string, CryptoKeyPair>();

function createMemoryKeyStore(): KeyStore {
	return {
		db: {} as IDBDatabase,
		objectStoreName: 'keys',
		async saveKey(name: string, key: CryptoKeyPair, erase = false) {
			if (!erase && memoryKeys.has(name)) {
				throw new Error('key already exists');
			}
			memoryKeys.set(name, key);
			return null;
		},
		async loadKey(name: string) {
			const val = memoryKeys.get(name);
			if (!val) {
				throw new KeyStoreError('unknown key');
			}
			return val;
		},
		async deleteKey(name: string) {
			memoryKeys.delete(name);
		},
		async close() {
			return null;
		}
	} as unknown as KeyStore;
}

function setupStore(pubKeyMap: Record<string, { encr: string; sign: string }>) {
	const client = {
		writeChatMessage: jest.fn().mockResolvedValue({ message_id: '900' }),
		sendChannelMessage: jest.fn(),
		sendChannelMessageApi: jest.fn().mockResolvedValue({ message_id: '901' }),
		updateChannelMessage: jest.fn().mockResolvedValue({}),
		listChannelMessages: jest.fn(),
		getPubKeys: jest.fn().mockImplementation(async (_session: unknown, userIds: string[]) => ({
			pub_keys: userIds.filter((id) => pubKeyMap[id]).map((id) => ({ user_id: id, PK: pubKeyMap[id] }))
		}))
	};
	const mezon = { client, clientRef: { current: client }, sessionRef: { current: {} }, session: {} };
	const store = configureStore({
		reducer: {
			messages: messagesReducer,
			e2ee: e2eeReducer,
			direct: () => ({
				currentDirectMessageId: 'dm-other',
				entities: {
					'dm-target': { id: 'dm-target', channel_id: 'dm-target', e2ee: 1, user_ids: ['alice', 'bob'] },
					'dm-other': { id: 'dm-other', channel_id: 'dm-other', e2ee: 1, user_ids: ['mallory', 'bob'] }
				}
			}),
			channels: () => ({ byClans: {} }),
			clans: () => ({ currentClanId: '0' })
		},
		middleware: (defaults) => defaults({ thunk: { extraArgument: { mezon } }, serializableCheck: false })
	});
	return { store, client };
}

describe('messages slice E2EE integration', () => {
	let openSpy: jest.SpyInstance;
	let alicePub: { encr: string; sign: string };
	let bobPub: { encr: string; sign: string };
	let malloryPub: { encr: string; sign: string };

	beforeEach(async () => {
		memoryKeys.clear();
		jest.clearAllMocks();
		openSpy = jest.spyOn(KeyStore, 'open').mockImplementation(async () => createMemoryKeyStore());
		alicePub = (await MessageCrypt.initializeKeys('alice')) as { encr: string; sign: string };
		bobPub = (await MessageCrypt.initializeKeys('bob')) as { encr: string; sign: string };
		malloryPub = (await MessageCrypt.initializeKeys('mallory')) as { encr: string; sign: string };
		mockSelectDirectById.mockImplementation((state: { direct: { entities: Record<string, unknown> } }, id: string) => state.direct.entities[id]);
	});

	afterEach(() => {
		openSpy.mockRestore();
	});

	it('encrypts sendMessage using target channelId recipients instead of currently focused DM', async () => {
		const { store, client } = setupStore({
			alice: alicePub,
			bob: bobPub,
			mallory: malloryPub
		});

		const result = await store.dispatch(
			sendMessage({
				clanId: '0',
				channelId: 'dm-target',
				senderId: 'bob',
				mode: ChannelStreamMode.STREAM_MODE_DM,
				isPublic: false,
				content: { t: 'only for alice' }
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(client.getPubKeys).toHaveBeenCalledWith(expect.anything(), ['alice']);
		expect(client.writeChatMessage).toHaveBeenCalledTimes(1);

		const sentContent = client.writeChatMessage.mock.calls[0][5] as { t: string; e2ee: number };
		expect(sentContent.e2ee).toBe(1);
		expect(sentContent.t).not.toBe('only for alice');

		const bobKey = await PublicKeyMaterial.fromJsonable(bobPub, true);
		expect(await MessageCrypt.decryptMessage(sentContent.t, 'alice', bobKey, 'bob')).toBe('only for alice');
		await expect(MessageCrypt.decryptMessage(sentContent.t, 'mallory', bobKey, 'bob')).rejects.toThrow();
	});

	it('never leaks plaintext bk metadata on E2EE messages containing bank account numbers', async () => {
		const { store, client } = setupStore({
			alice: alicePub,
			bob: bobPub,
			mallory: malloryPub
		});

		const result = await store.dispatch(
			sendMessage({
				clanId: '0',
				channelId: 'dm-target',
				senderId: 'bob',
				mode: ChannelStreamMode.STREAM_MODE_DM,
				isPublic: false,
				content: { t: 'tcb stk 1028984042' }
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		const sentContent = client.writeChatMessage.mock.calls[0][5] as Record<string, unknown>;
		expect(sentContent.e2ee).toBe(1);
		expect(sentContent).not.toHaveProperty('bk');
	});

	it('rejects E2EE sendMessage without leaking plaintext when target DM participants lack public keys', async () => {
		const { store, client } = setupStore({
			bob: bobPub,
			mallory: malloryPub
		});

		const result = await store.dispatch(
			sendMessage({
				clanId: '0',
				channelId: 'dm-target',
				senderId: 'bob',
				mode: ChannelStreamMode.STREAM_MODE_DM,
				isPublic: false,
				content: { t: 'must not leak' }
			})
		);

		expect(result.meta.requestStatus).toBe('rejected');
		expect(client.getPubKeys).toHaveBeenCalledWith(expect.anything(), ['alice']);
		expect(client.writeChatMessage).not.toHaveBeenCalled();
		expect(client.sendChannelMessageApi).not.toHaveBeenCalled();
	});

	it('verifies sender public key on realtime E2EE message and locks forged payloads', async () => {
		const { store, client } = setupStore({
			alice: alicePub,
			bob: bobPub,
			mallory: malloryPub
		});
		const bobKey = await PublicKeyMaterial.fromJsonable(bobPub, true);

		const validCipher = await MessageCrypt.encryptMessage('authentic hello', [bobKey], 'alice');
		const forgedCipher = await MessageCrypt.encryptMessage('forged hello', [bobKey], 'mallory');

		const validEntity = await store
			.dispatch(
				mapMessageChannelToEntityAction({
					message: {
						id: 'm1',
						clan_id: '0',
						channel_id: 'dm-target',
						sender_id: 'alice',
						mode: ChannelStreamMode.STREAM_MODE_DM,
						content: { t: validCipher, e2ee: 1 }
					} as never,
					lock: true
				})
			)
			.unwrap();

		expect(client.getPubKeys).toHaveBeenCalledWith(expect.anything(), ['alice']);
		expect(validEntity.content?.t).toBe('authentic hello');

		const forgedEntity = await store
			.dispatch(
				mapMessageChannelToEntityAction({
					message: {
						id: 'm2',
						clan_id: '0',
						channel_id: 'dm-target',
						sender_id: 'alice',
						mode: ChannelStreamMode.STREAM_MODE_DM,
						content: { t: forgedCipher, e2ee: 1 }
					} as never,
					lock: true
				})
			)
			.unwrap();

		expect(forgedEntity.content?.t).toBe('🔒');
	});

	it('resolves sender public keys in fetchMessages and locks forged DM messages', async () => {
		const { store, client } = setupStore({
			alice: alicePub,
			bob: bobPub
		});
		const aliceKey = await PublicKeyMaterial.fromJsonable(alicePub, true);
		const bobKey = await PublicKeyMaterial.fromJsonable(bobPub, true);

		const fromAlice = await MessageCrypt.encryptMessage('hi from alice', [bobKey], 'alice');
		const fromBob = await MessageCrypt.encryptMessage('reply from bob', [aliceKey], 'bob');
		const forgedFromAlice = await MessageCrypt.encryptMessage('impersonated alice', [bobKey], 'mallory');

		client.listChannelMessages.mockResolvedValue({
			messages: [
				{
					id: '101',
					clan_id: '0',
					channel_id: 'dm-target',
					sender_id: 'alice',
					mode: ChannelStreamMode.STREAM_MODE_DM,
					content: { t: fromAlice, e2ee: 1 }
				},
				{
					id: '102',
					clan_id: '0',
					channel_id: 'dm-target',
					sender_id: 'bob',
					mode: ChannelStreamMode.STREAM_MODE_DM,
					content: { t: fromBob, e2ee: 1 }
				},
				{
					id: '103',
					clan_id: '0',
					channel_id: 'dm-target',
					sender_id: 'alice',
					mode: ChannelStreamMode.STREAM_MODE_DM,
					content: { t: forgedFromAlice, e2ee: 1 }
				}
			]
		});

		const result = await store
			.dispatch(
				fetchMessages({
					clanId: '0',
					channelId: 'dm-target',
					noCache: true
				})
			)
			.unwrap();

		expect(client.getPubKeys).toHaveBeenCalledWith(expect.anything(), ['alice']);
		expect(result?.messages.map((m) => m.content?.t)).toEqual(['hi from alice', 'reply from bob', '🔒']);
	});

	it('strips cal metadata and keeps code as TypeMessage.Chat when E2EE is enabled', async () => {
		const { store, client } = setupStore({
			alice: alicePub,
			bob: bobPub
		});

		const result = await store.dispatch(
			sendMessage({
				clanId: '0',
				channelId: 'dm-target',
				senderId: 'bob',
				mode: ChannelStreamMode.STREAM_MODE_DM,
				isPublic: false,
				code: 20,
				content: {
					t: 'Mai 9h họp nhé',
					cal: {
						title: 'Họp',
						start: 1797904800,
						s: 0,
						e: 6
					}
				}
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(client.writeChatMessage).toHaveBeenCalledTimes(1);
		const sentContent = client.writeChatMessage.mock.calls[0][5] as Record<string, unknown>;
		const sentCode = client.writeChatMessage.mock.calls[0][12];
		expect(sentContent.cal).toBeUndefined();
		expect(sentContent.e2ee).toBe(1);
		expect(sentCode).toBe(0);
	});
});
