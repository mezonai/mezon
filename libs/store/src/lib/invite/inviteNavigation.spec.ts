import { configureStore } from '@reduxjs/toolkit';
import { ChannelType } from 'mezon-js';
import type { ChannelsEntity } from '../channels/channels.slice';
import { CHANNELS_FEATURE_KEY, channelsActions, channelsReducer } from '../channels/channels.slice';
import type { ClansEntity } from '../clans/clans.slice';
import { CLANS_FEATURE_KEY, clansActions, clansReducer } from '../clans/clans.slice';
import type { RootState } from '../store';
import { resolveAcceptedInvitePath, resolveClanInvitePath, selectPublicWelcomeChannelId } from './inviteNavigation';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual('../../../../utils/src/lib/utils/chatInviteData'),
		...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
		ThreadStatus: { archived: 0, joined: 1, other: 2 },
		ModeResponsive: { MODE_CLAN: 'clan', MODE_DM: 'dm' },
		LIMIT_CLAN_ITEM: 100,
		FOR_1_HOUR_SEC: 3600,
		ONE_MILISECONDS: 1000,
		CLAN_PRO_PLAN_ITEM_TYPE: 1
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({
	ChannelType: {
		CHANNEL_TYPE_CHANNEL: 1,
		CHANNEL_TYPE_GROUP: 2,
		CHANNEL_TYPE_DM: 3,
		CHANNEL_TYPE_MEZON_VOICE: 4,
		CHANNEL_TYPE_THREAD: 7
	},
	ChannelStreamMode: {
		STREAM_MODE_CHANNEL: 2,
		STREAM_MODE_GROUP: 3,
		STREAM_MODE_DM: 4,
		STREAM_MODE_THREAD: 6
	}
}));
jest.mock('mezon-js-protobuf', () => ({ ClanDescList: {}, ListClanDescRequest: {} }));
jest.mock('mmn-client-js', () => ({ ETransferType: {} }));
jest.mock('react-redux', () => ({ batch: (fn: () => void) => fn() }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() } }));
jest.mock('../helpers', () => ({
	ensureClient: jest.fn(),
	ensureSession: jest.fn(),
	ensureSocket: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn(),
	withRetry: jest.fn()
}));
jest.mock('../app/app.slice', () => ({ appActions: {} }));
jest.mock('../application/adminAPI.slice', () => ({ callApiAdmin: jest.fn() }));
jest.mock('../avatarOverride/avatarOverride', () => ({ setUserAvatarOverride: jest.fn() }));
jest.mock('../account/account.slice', () => ({ accountActions: {} }));
jest.mock('../categories/categories.slice', () => ({ fetchCategoriesCached: jest.fn(), mapCategoryToEntity: jest.fn() }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: {} }));
jest.mock('../channelmembers/channel.members', () => ({ channelMembersActions: {} }));
jest.mock('../channels/channelUser.slice', () => ({
	LIST_CHANNELS_USER_FEATURE_KEY: 'listchannelbyusers',
	listChannelsByUserActions: {},
	selectAllChannelsByUser: () => [],
	selectEntitiesChannelsByUser: () => ({})
}));
jest.mock('../channels/channelmeta.slice', () => ({ channelMetaActions: {}, selectChannelMetaById: () => undefined }));
jest.mock('../channels/channelListBadgeThunks', () => ({ bulkUpdateClanBadgeRender: jest.fn() }));
jest.mock('../clanMembers/clan.members', () => ({ fetchClanMembersWithStatus: jest.fn(), usersClanActions: {} }));
jest.mock('../emojiSuggestion/emojiSuggestion.slice', () => ({ emojiSuggestionSlice: { reducer: () => ({}) } }));
jest.mock('../eventManagement/eventManagement.slice', () => ({ eventManagementActions: {} }));
jest.mock('../messages/messages.slice', () => ({ messagesActions: {}, processQueuedLastSeenMessages: jest.fn() }));
jest.mock('../notificationSetting/notificationSettingChannel.slice', () => ({ notificationSettingActions: {} }));
jest.mock('../notificationSetting/notificationSettingClan.slice', () => ({ defaultNotificationActions: {} }));
jest.mock('../policies/overriddenPolicies.slice', () => ({ overriddenPoliciesActions: {} }));
jest.mock('../policies/policies.slice', () => ({ policiesActions: {} }));
jest.mock('../reactionMessage/reactionMessage.slice', () => ({ reactionActions: {} }));
jest.mock('../roleclan/roleclan.slice', () => ({ rolesClanActions: {} }));
jest.mock('../settingSticker/settingSticker.slice', () => ({ settingClanStickerSlice: { reducer: () => ({}) }, soundEffectActions: {} }));
jest.mock('../stream/usersStream.slice', () => ({ usersStreamActions: {} }));
jest.mock('../threads/threads.slice', () => ({ selectListThreadId: () => ({}), threadsActions: {} }));
jest.mock('../voice/voice.slice', () => ({ voiceActions: {} }));
jest.mock('../wallet/wallet.slice', () => ({ walletActions: {} }));

const makeClan = (id: string, welcomeChannelId?: string): ClansEntity => ({
	id,
	clan_id: id,
	clan_name: `Clan ${id}`,
	welcome_channel_id: welcomeChannelId
});

const makeChannel = (id: string, clanId: string, overrides: Partial<ChannelsEntity> = {}): ChannelsEntity => ({
	id,
	channel_id: id,
	clan_id: clanId,
	channel_label: `channel-${id}`,
	type: ChannelType.CHANNEL_TYPE_CHANNEL,
	channel_private: 0,
	parent_id: '0',
	active: 1,
	...overrides
});

const createTestStore = () =>
	configureStore({
		reducer: {
			[CLANS_FEATURE_KEY]: clansReducer,
			[CHANNELS_FEATURE_KEY]: channelsReducer
		}
	});

function mockFetchSpies(getClans: () => ClansEntity[], getChannels: (clanId: string) => ChannelsEntity[]) {
	const fetchClansPendingType = clansActions.fetchClans.pending.type;
	const fetchClansFulfilledType = clansActions.fetchClans.fulfilled.type;
	const fetchChannelsPendingType = channelsActions.fetchChannels.pending.type;
	const fetchChannelsFulfilledType = channelsActions.fetchChannels.fulfilled.type;

	const fetchClansSpy = jest.spyOn(clansActions, 'fetchClans').mockImplementation((() => (dispatch: any) => {
		dispatch({ type: fetchClansPendingType, meta: { arg: {} } });
		const payload = { clans: getClans(), fromCache: false };
		dispatch({ type: fetchClansFulfilledType, payload });
		return Object.assign(Promise.resolve(payload), { unwrap: async () => payload });
	}) as any);

	const fetchChannelsSpy = jest.spyOn(channelsActions, 'fetchChannels').mockImplementation((({ clanId }: { clanId: string }) =>
		(dispatch: any) => {
			dispatch({ type: fetchChannelsPendingType, meta: { arg: { clanId } } });
			const payload = { clanId, channels: getChannels(clanId), fromCache: false };
			dispatch({ type: fetchChannelsFulfilledType, payload });
			return Object.assign(Promise.resolve(payload), { unwrap: async () => payload });
		}) as any);

	return { fetchClansSpy, fetchChannelsSpy };
}

describe('inviteNavigation', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('selectPublicWelcomeChannelId accepts only public non-archived clan channels', () => {
		const store = createTestStore();
		const clanId = 'clan-1';

		store.dispatch(clansActions.add(makeClan(clanId, 'ch-public')));
		store.dispatch({
			type: channelsActions.fetchChannels.fulfilled.type,
			payload: {
				clanId,
				channels: [
					makeChannel('ch-public', clanId),
					makeChannel('ch-private', clanId, { channel_private: 1 }),
					makeChannel('ch-archived-thread', clanId, { type: ChannelType.CHANNEL_TYPE_THREAD, active: 0 }),
					makeChannel('ch-active-thread', clanId, { type: ChannelType.CHANNEL_TYPE_THREAD, active: 1 }),
					makeChannel('ch-child-thread', clanId, { parent_id: 'ch-public' }),
					makeChannel('ch-archived-state', clanId),
					makeChannel('ch-dm', clanId, { type: ChannelType.CHANNEL_TYPE_DM }),
					makeChannel('ch-wrong-clan', 'clan-other')
				],
				fromCache: false
			}
		});
		store.dispatch({
			type: channelsActions.applyChannelArchiveState.pending.type,
			meta: { arg: { clanId, channelId: 'ch-archived-state', isArchive: true } }
		});

		expect(selectPublicWelcomeChannelId(store.getState() as unknown as RootState, clanId)).toBe('ch-public');

		for (const welcomeChannelId of [
			'0',
			undefined,
			'ch-missing',
			'ch-private',
			'ch-archived-thread',
			'ch-active-thread',
			'ch-child-thread',
			'ch-archived-state',
			'ch-dm',
			'ch-wrong-clan'
		]) {
			store.dispatch({
				type: clansActions.fetchClans.fulfilled.type,
				payload: { clans: [makeClan(clanId, welcomeChannelId)], fromCache: false }
			});
			expect(selectPublicWelcomeChannelId(store.getState() as unknown as RootState, clanId)).toBeNull();
		}
		expect(selectPublicWelcomeChannelId(store.getState() as unknown as RootState, '0')).toBeNull();
	});

	it('initializes byClans when fetchChannels runs for an unvisited clan', () => {
		const store = createTestStore();
		const clanId = 'clan-new';

		store.dispatch({
			type: channelsActions.fetchChannels.pending.type,
			meta: { arg: { clanId } }
		});
		expect(store.getState()[CHANNELS_FEATURE_KEY].byClans[clanId]).toBeDefined();

		const storeDirect = createTestStore();
		storeDirect.dispatch({
			type: channelsActions.fetchChannels.fulfilled.type,
			payload: { clanId, channels: [makeChannel('ch-1', clanId)], fromCache: false }
		});
		expect(storeDirect.getState()[CHANNELS_FEATURE_KEY].byClans[clanId].fetchChannelSuccess).toBe(true);
		expect(storeDirect.getState()[CHANNELS_FEATURE_KEY].byClans[clanId].entities.ids).toEqual(['ch-1']);
	});

	it('routes channel_id "0" and legacy public invites to public welcome channel or member-safety', async () => {
		const store = createTestStore();
		const clanId = 'clan-1';
		let serverClans: ClansEntity[] = [makeClan(clanId, 'ch-welcome')];
		let serverChannels: ChannelsEntity[] = [makeChannel('ch-welcome', clanId)];

		const { fetchClansSpy, fetchChannelsSpy } = mockFetchSpies(
			() => serverClans,
			() => serverChannels
		);

		// Public welcome channel for channel_id: '0'
		const publicPath = await store.dispatch(
			resolveAcceptedInvitePath({
				invite: { clan_id: clanId, channel_id: '0', channel_label: '' },
				accepted: { clan_id: clanId, channel_id: '0' }
			}) as any
		);
		expect(publicPath.payload).toBe('/chat/clans/clan-1/channels/ch-welcome');
		expect(fetchClansSpy).toHaveBeenCalledWith({ noCache: true });
		expect(fetchChannelsSpy).toHaveBeenCalledWith({ clanId, noCache: true });

		// Legacy public-channel invite (non-empty channel_label) resolves to public welcome channel too
		const legacyPath = await store.dispatch(
			resolveAcceptedInvitePath({
				invite: { clan_id: clanId, channel_id: 'old-ch', channel_label: 'general' },
				accepted: { clan_id: clanId, channel_id: 'old-ch' }
			}) as any
		);
		expect(legacyPath.payload).toBe('/chat/clans/clan-1/channels/ch-welcome');

		// Private welcome channel falls back to member-safety
		serverChannels = [makeChannel('ch-welcome', clanId, { channel_private: 1 })];
		const privateWelcomePath = await store.dispatch(
			resolveAcceptedInvitePath({
				invite: null,
				accepted: { clan_id: clanId, channel_id: '0' }
			}) as any
		);
		expect(privateWelcomePath.payload).toBe('/chat/clans/clan-1/member-safety');

		// Clan with welcome_channel_id '0' skips fetchChannels and lands on member-safety
		fetchChannelsSpy.mockClear();
		serverClans = [makeClan(clanId, '0')];
		const noWelcomePath = await store.dispatch(
			resolveAcceptedInvitePath({
				invite: null,
				accepted: { clan_id: clanId, channel_id: '0' }
			}) as any
		);
		expect(noWelcomePath.payload).toBe('/chat/clans/clan-1/member-safety');
		expect(fetchChannelsSpy).not.toHaveBeenCalled();

		// Private channel invite lands directly in invited channel without waiting on fetchChannels
		fetchClansSpy.mockClear();
		const channelInvitePath = await store.dispatch(
			resolveAcceptedInvitePath({
				invite: { clan_id: clanId, channel_id: 'priv-99', channel_label: '' },
				accepted: { clan_id: clanId, channel_id: 'priv-99' }
			}) as any
		);
		expect(channelInvitePath.payload).toBe('/chat/clans/clan-1/channels/priv-99');
		expect(fetchClansSpy).toHaveBeenCalledWith({ noCache: true });
		expect(fetchChannelsSpy).not.toHaveBeenCalled();

		// Fetch error degrades gracefully to member-safety
		fetchClansSpy.mockImplementationOnce((() => () => ({
			unwrap: async () => {
				throw new Error('network');
			}
		})) as any);
		const errorFallback = await store.dispatch(
			resolveAcceptedInvitePath({
				invite: null,
				accepted: { clan_id: clanId, channel_id: '0' }
			}) as any
		);
		expect(errorFallback.payload).toBe('/chat/clans/clan-1/member-safety');
	});

	it('resolveClanInvitePath reuses loaded clan/channel state and fetches missing channels when favorites only marked success', async () => {
		const store = createTestStore();
		const clanId = 'clan-2';

		const { fetchClansSpy, fetchChannelsSpy } = mockFetchSpies(
			() => [makeClan(clanId, 'ch-2')],
			(targetClanId) => [makeChannel('ch-2', targetClanId)]
		);

		// Clan in store but channels only had favorite-channel success flag -> fetches channels only
		store.dispatch(clansActions.add(makeClan(clanId, 'ch-2')));
		store.dispatch({
			type: channelsActions.fetchListFavoriteChannel.fulfilled.type,
			payload: { clanId, channel_ids: ['fav-1'], fromCache: false }
		});
		const fromFavoritesOnly = await store.dispatch(resolveClanInvitePath({ clanId }) as any);
		expect(fromFavoritesOnly.payload).toBe('/chat/clans/clan-2/channels/ch-2');
		expect(fetchClansSpy).not.toHaveBeenCalled();
		expect(fetchChannelsSpy).toHaveBeenCalledWith({ clanId, noCache: true });

		// Both clan and channels now cached -> no additional network fetches
		fetchChannelsSpy.mockClear();
		const fromCache = await store.dispatch(resolveClanInvitePath({ clanId }) as any);
		expect(fromCache.payload).toBe('/chat/clans/clan-2/channels/ch-2');
		expect(fetchClansSpy).not.toHaveBeenCalled();
		expect(fetchChannelsSpy).not.toHaveBeenCalled();

		// Unloaded clan & channels -> fetches both
		const storeFresh = createTestStore();
		const fromScratch = await storeFresh.dispatch(resolveClanInvitePath({ clanId }) as any);
		expect(fromScratch.payload).toBe('/chat/clans/clan-2/channels/ch-2');
		expect(fetchClansSpy).toHaveBeenCalledWith({ noCache: true });
		expect(fetchChannelsSpy).toHaveBeenCalledWith({ clanId, noCache: true });
	});
});
