import { configureStore } from '@reduxjs/toolkit';
import { createTransform, persistReducer, persistStore } from 'redux-persist';
import type { ChannelsState } from './channels.slice';
import { CHANNELS_FEATURE_KEY, channelsActions, channelsReducer, selectAppChannelFocus } from './channels.slice';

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

describe('channels persistence and logout cleanup', () => {
	it('does not restore stale byClans through origin/develop channelsTransform and wipes state on auth/setLogout', async () => {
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
					ids: ['ch-priv-1'],
					entities: {
						'ch-priv-1': {
							id: 'ch-priv-1',
							channel_id: 'ch-priv-1',
							clan_id: 'clan-1',
							channel_label: 'secret-room',
							channel_private: 1
						}
					}
				},
				currentChannelId: 'ch-priv-1',
				selectedChannelId: 'ch-priv-1',
				currentVoiceChannelId: '0',
				idChannelSelected: { 'clan-1': 'ch-priv-1' },
				modeResponsive: 'clan',
				previousChannels: [],
				appChannelsList: {},
				appChannelsListShowOnPopUp: [savedApp],
				fetchChannelSuccess: true,
				favoriteChannels: [],
				buzzState: {},
				isOpenCreateNewChannel: true,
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

		const channelsTransform = createTransform(
			(inboundState: ChannelsState) => inboundState,
			(outboundState: ChannelsState) => ({
				...outboundState,
				byClans: Object.fromEntries(
					Object.entries(outboundState.byClans).map(([clanId, clan]) => [
						clanId,
						{
							...clan,
							fetchChannelSuccess: false
						}
					])
				)
			})
		);

		const store = configureStore({
			reducer: {
				clans: () => ({ currentClanId: 'clan-1' }),
				[CHANNELS_FEATURE_KEY]: persistReducer(
					{
						key: 'channels',
						storage,
						blacklist: ['request', 'previousChannels', 'showScrollDownButton', 'scrollPosition'],
						transforms: [channelsTransform],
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
			const rehydratedState = store.getState() as unknown as Parameters<typeof selectAppChannelFocus>[0] & {
				channels: ChannelsState;
			};
			expect(rehydratedState.channels.byClans).toEqual({});
			expect(selectAppChannelFocus(rehydratedState)).toBeUndefined();

			store.dispatch(channelsActions.openCreateNewModalChannel({ clanId: 'clan-1', isOpen: true }));
			store.dispatch(
				channelsActions.upsertOne({
					clanId: 'clan-1',
					channel: {
						id: 'ch-priv-2',
						channel_id: 'ch-priv-2',
						clan_id: 'clan-1',
						channel_label: 'vip-channel',
						channel_private: 1
					} as never
				})
			);
			store.dispatch(
				channelsActions.setAppChannelsListShowOnPopUp({
					clanId: 'clan-1',
					channelId: 'ch-app-1',
					appChannel: savedApp
				})
			);
			store.dispatch(channelsActions.fetchListFavoriteChannel.pending('req-1', { clanId: 'clan-1' }));
			store.dispatch(channelsActions.joinChannel.pending('req-2', { clanId: 'clan-1', channelId: 'ch-priv-2' }));

			expect(store.getState().channels.byClans['clan-1']?.entities.ids).toEqual(['ch-priv-2']);
			expect(store.getState().channels.byClans['clan-1']?.isOpenCreateNewChannel).toBe(true);
			expect(store.getState().channels.loadingStatus).toBe('loading');
			expect(store.getState().channels.socketStatus).toBe('loading');
			expect(selectAppChannelFocus(store.getState() as unknown as Parameters<typeof selectAppChannelFocus>[0])).toEqual(savedApp);

			store.dispatch({ type: 'auth/setLogout' });
			expect(store.getState().channels.byClans).toEqual({});
			expect(store.getState().channels.loadingStatus).toBe('not loaded');
			expect(store.getState().channels.socketStatus).toBe('not loaded');
			expect(selectAppChannelFocus(store.getState() as unknown as Parameters<typeof selectAppChannelFocus>[0])).toBeUndefined();
		} finally {
			persistor.pause();
		}
	});

	it('does not resurrect another popup on close, resets popups via resetAppChannelsListShowOnPopUp, and clears appFocused when switching clans', () => {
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

		// resetAppChannelsListShowOnPopUp clears both popup list and appFocused
		store.dispatch(
			channelsActions.setAppChannelsListShowOnPopUp({
				clanId: 'clan-1',
				channelId: 'ch-a',
				appChannel: appA
			})
		);
		store.dispatch(channelsActions.resetAppChannelsListShowOnPopUp({ clanId: 'clan-1' }));
		expect(store.getState().channels.byClans['clan-1'].appChannelsListShowOnPopUp).toEqual([]);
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
