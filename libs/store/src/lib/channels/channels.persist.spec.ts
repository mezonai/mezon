import { configureStore } from '@reduxjs/toolkit';
import { persistReducer, persistStore } from 'redux-persist';
import { CHANNELS_FEATURE_KEY, channelsActions, channelsPersistTransform, channelsReducer, selectAppChannelFocus } from './channels.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
		ThreadStatus: { archived: 0, joined: 1, other: 2 },
		ModeResponsive: { MODE_CLAN: 'clan', MODE_DM: 'dm' },
		TypeCheck: { TYPE_TEXT: 1 },
		checkIsThread: () => false,
		isDmOrGroupChannelType: () => false,
		mapChannelToAppEntity: (ch: unknown) => ch
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({
	ChannelType: {
		CHANNEL_TYPE_CHANNEL: 1,
		CHANNEL_TYPE_GROUP: 2,
		CHANNEL_TYPE_DM: 3,
		CHANNEL_TYPE_MEZON_VOICE: 4,
		CHANNEL_TYPE_THREAD: 7,
		CHANNEL_TYPE_APP: 8
	},
	ChannelStreamMode: {
		STREAM_MODE_CHANNEL: 2,
		STREAM_MODE_GROUP: 3,
		STREAM_MODE_DM: 4,
		STREAM_MODE_THREAD: 6
	}
}));
jest.mock('mezon-js-protobuf', () => ({ ClanDescList: {}, ListClanDescRequest: {} }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	ensureSocket: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn(),
	withRetry: jest.fn()
}));
jest.mock('../app/app.slice', () => ({ appActions: {} }));
jest.mock('../categories/categories.slice', () => ({ fetchCategoriesCached: jest.fn(), mapCategoryToEntity: jest.fn() }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: {} }));
jest.mock('../channelmembers/channel.members', () => ({ channelMembersActions: {} }));
jest.mock('../clans/clans.slice', () => ({ selectClansEntities: () => ({}), waitForClanJoin: jest.fn() }));
jest.mock('./channelUser.slice', () => ({
	LIST_CHANNELS_USER_FEATURE_KEY: 'listchannelbyusers',
	listChannelsByUserActions: {},
	selectAllChannelsByUser: () => [],
	selectEntitiesChannelsByUser: () => ({})
}));
jest.mock('./channelmeta.slice', () => ({ channelMetaActions: {}, selectChannelMetaById: () => undefined }));
jest.mock('./channelListBadgeThunks', () => ({ bulkUpdateClanBadgeRender: jest.fn() }));
jest.mock('../messages/messages.slice', () => ({ messagesActions: {}, processQueuedLastSeenMessages: jest.fn() }));
jest.mock('../notificationSetting/notificationSettingChannel.slice', () => ({ notificationSettingActions: {} }));
jest.mock('../policies/overriddenPolicies.slice', () => ({ overriddenPoliciesActions: {} }));
jest.mock('../reactionMessage/reactionMessage.slice', () => ({ reactionActions: {} }));
jest.mock('../threads/threads.slice', () => ({ selectListThreadId: () => ({}), threadsActions: {} }));

const createMemoryStorage = (seed: Map<string, string>) => ({
	getItem: async (key: string) => seed.get(key) ?? null,
	setItem: async (key: string, value: string) => {
		seed.set(key, value);
	},
	removeItem: async (key: string) => {
		seed.delete(key);
	}
});

describe('channelsPersistTransform', () => {
	it('clears restored appFocused and appChannelsListShowOnPopUp on rehydrate while preserving channels and currentChannelId', async () => {
		const savedApp = {
			app_id: 'capp-1',
			channel_id: 'ch-app-1',
			clan_id: 'clan-1',
			app_name: 'Standup Poll',
			app_url: 'https://cdn.mezon.ai/apps/poll.mza'
		};
		const persistedByClans = {
			'clan-1': {
				entities: {
					ids: ['ch-1'],
					entities: {
						'ch-1': { id: 'ch-1', channel_id: 'ch-1', clan_id: 'clan-1', channel_label: 'general' }
					}
				},
				currentChannelId: 'ch-1',
				selectedChannelId: 'ch-1',
				currentVoiceChannelId: '0',
				idChannelSelected: { 'clan-1': 'ch-1' },
				modeResponsive: 'clan',
				previousChannels: [],
				appChannelsList: {},
				appChannelsListShowOnPopUp: [savedApp],
				fetchChannelSuccess: true,
				favoriteChannels: [],
				buzzState: {},
				appFocused: { 'ch-app-1': savedApp },
				showScrollDownButton: {}
			}
		};
		const rawPersistPayload = {
			byClans: JSON.stringify(persistedByClans),
			loadingStatus: JSON.stringify('loaded'),
			socketStatus: JSON.stringify('loaded'),
			_persist: JSON.stringify({ version: -1, rehydrated: true })
		};
		const seed = new Map<string, string>([['persist:channels', JSON.stringify(rawPersistPayload)]]);
		const storage = createMemoryStorage(seed);

		const store = configureStore({
			reducer: {
				clans: () => ({ currentClanId: 'clan-1' }),
				[CHANNELS_FEATURE_KEY]: persistReducer(
					{
						key: 'channels',
						storage,
						blacklist: ['request', 'previousChannels', 'showScrollDownButton', 'scrollPosition'],
						transforms: [channelsPersistTransform],
						timeout: 0
					},
					channelsReducer
				)
			},
			middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false })
		});

		const persistor = await new Promise<ReturnType<typeof persistStore>>((resolve) => {
			const p = persistStore(store, undefined, () => resolve(p));
		});

		try {
			const state = store.getState() as unknown as Parameters<typeof selectAppChannelFocus>[0];
			expect(selectAppChannelFocus(state)).toBeUndefined();
			expect(state.channels.byClans['clan-1'].appFocused).toEqual({});
			expect(state.channels.byClans['clan-1'].appChannelsListShowOnPopUp).toEqual([]);
			expect(state.channels.byClans['clan-1'].fetchChannelSuccess).toBe(false);
			expect(state.channels.byClans['clan-1'].currentChannelId).toBe('ch-1');
			expect(state.channels.byClans['clan-1'].entities.ids).toEqual(['ch-1']);

			store.dispatch(
				channelsActions.setAppChannelsListShowOnPopUp({
					clanId: 'clan-1',
					channelId: 'ch-app-1',
					appChannel: savedApp
				})
			);
			expect(selectAppChannelFocus(store.getState() as unknown as Parameters<typeof selectAppChannelFocus>[0])).toEqual(savedApp);

			await persistor.flush();
			const writtenRaw = JSON.parse(seed.get('persist:channels') ?? '{}') as Record<string, string>;
			const writtenByClans = JSON.parse(writtenRaw.byClans ?? '{}') as typeof persistedByClans;
			expect(writtenByClans['clan-1'].appFocused).toEqual({});
			expect(writtenByClans['clan-1'].appChannelsListShowOnPopUp).toEqual([]);

			store.dispatch({ type: 'auth/setLogout' });
			expect(selectAppChannelFocus(store.getState() as unknown as Parameters<typeof selectAppChannelFocus>[0])).toBeUndefined();
			expect(store.getState().channels.byClans['clan-1'].appFocused).toEqual({});
			expect(store.getState().channels.byClans['clan-1'].appChannelsListShowOnPopUp).toEqual([]);
		} finally {
			persistor.pause();
		}
	});

	it('does not resurrect another popup on close and clears appFocused when switching clans', () => {
		const appA = {
			app_id: 'capp-a',
			channel_id: 'ch-a',
			clan_id: 'clan-1',
			app_name: 'App A',
			app_url: 'https://cdn.mezon.ai/apps/a.mza'
		};
		const appB = {
			app_id: 'capp-b',
			channel_id: 'ch-b',
			clan_id: 'clan-1',
			app_name: 'App B',
			app_url: 'https://cdn.mezon.ai/apps/b.mza'
		};

		const store = configureStore({
			reducer: {
				clans: (state = { currentClanId: 'clan-1' }, action: { type: string; payload?: string }) =>
					action.type === 'clans/setCurrentClanId' ? { currentClanId: action.payload ?? '' } : state,
				[CHANNELS_FEATURE_KEY]: channelsReducer
			},
			middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false })
		});

		store.dispatch(
			channelsActions.setAppChannelsListShowOnPopUp({
				clanId: 'clan-1',
				channelId: 'ch-a',
				appChannel: appA
			})
		);
		store.dispatch(
			channelsActions.setAppChannelsListShowOnPopUp({
				clanId: 'clan-1',
				channelId: 'ch-b',
				appChannel: appB
			})
		);
		expect(selectAppChannelFocus(store.getState() as unknown as Parameters<typeof selectAppChannelFocus>[0])).toEqual(appB);

		// Closing ch-b clears appFocused cleanly without resurrecting ch-a
		store.dispatch(
			channelsActions.removeAppChannelsListShowOnPopUp({
				clanId: 'clan-1',
				channelId: 'ch-b'
			})
		);
		expect(selectAppChannelFocus(store.getState() as unknown as Parameters<typeof selectAppChannelFocus>[0])).toBeUndefined();
		expect(store.getState().channels.byClans['clan-1'].appFocused).toEqual({});

		// Open ch-a again, then switch clan -> previous clan modal state cleared
		store.dispatch(
			channelsActions.setAppChannelsListShowOnPopUp({
				clanId: 'clan-1',
				channelId: 'ch-a',
				appChannel: appA
			})
		);
		store.dispatch({ type: 'clans/setCurrentClanId', payload: 'clan-2' });
		expect(store.getState().channels.byClans['clan-1'].appFocused).toEqual({});
		expect(store.getState().channels.byClans['clan-1'].appChannelsListShowOnPopUp).toEqual([]);
	});
});
