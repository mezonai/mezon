import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Middleware } from '@reduxjs/toolkit';
import { configureStore } from '@reduxjs/toolkit';
import type { ClanUpdatedEvent } from 'mezon-js';
import { accountActions, accountReducer } from '../account/account.slice';
import { ensureClient, fetchDataWithSocketFallback } from '../helpers';
import { CLANS_FEATURE_KEY, clansActions, clansReducer, mapClanToEntity, selectCurrentClanProPlan, updateClan } from './clans.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	FOR_1_HOUR_SEC: 3600,
	LIMIT_CLAN_ITEM: 50,
	ONE_MILISECONDS: 1
}));
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_CHANNEL: 1 } }));
jest.mock('mezon-js-protobuf', () => ({ ClanDescList: {}, ListClanDescRequest: {} }));
jest.mock('mmn-client-js', () => ({ ETransferType: {} }));
jest.mock('react-redux', () => ({ batch: (fn: () => void) => fn() }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: jest.fn() }));
jest.mock('../auth/auth.slice', () => ({ authActions: {} }));
jest.mock('../app/setting.slice', () => ({ settingActions: {} }));
jest.mock('../decorations/decorations.slice', () => ({ fetchUserDecorations: jest.fn() }));
jest.mock('../application/adminAPI.slice', () => ({ callApiAdmin: jest.fn() }));
jest.mock('../avatarOverride/avatarOverride', () => ({ setUserAvatarOverride: jest.fn() }));
jest.mock('../channels/channelmeta.slice', () => ({ channelMetaActions: {} }));
jest.mock('../channels/channels.slice', () => ({ channelsActions: {} }));
jest.mock('../clanMembers/clan.members', () => ({ usersClanActions: {}, fetchClanMembersWithStatus: jest.fn() }));
jest.mock('../emojiSuggestion/emojiSuggestion.slice', () => ({ emojiSuggestionSlice: {} }));
jest.mock('../eventManagement/eventManagement.slice', () => ({ eventManagementActions: {} }));
jest.mock('../messages/messages.slice', () => ({ messagesActions: {}, processQueuedLastSeenMessages: jest.fn() }));
jest.mock('../notificationSetting/notificationSettingChannel.slice', () => ({ notificationSettingActions: {} }));
jest.mock('../notificationSetting/notificationSettingClan.slice', () => ({ defaultNotificationActions: {} }));
jest.mock('../policies/policies.slice', () => ({ policiesActions: {} }));
jest.mock('../roleclan/roleclan.slice', () => ({ rolesClanActions: {} }));
jest.mock('../settingSticker/settingSticker.slice', () => ({ settingClanStickerSlice: {}, soundEffectActions: {} }));
jest.mock('../stream/usersStream.slice', () => ({ usersStreamActions: {} }));
jest.mock('../voice/voice.slice', () => ({ voiceActions: {} }));
jest.mock('../wallet/wallet.slice', () => ({ walletActions: {} }));
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSocket: jest.fn(),
	ensureSession: jest.fn(),
	ensureClient: jest.fn(),
	fetchDataWithSocketFallback: jest.fn()
}));

const createClansStore = () => configureStore({ reducer: { [CLANS_FEATURE_KEY]: clansReducer } });

describe('profile save errors', () => {
	it.each([undefined, '', 'cover.png'])('only enables the global error for a save without a banner change (%s)', async (banner) => {
		const updateAccount = jest.fn<() => Promise<boolean>>().mockRejectedValueOnce(undefined);
		jest.mocked(ensureClient).mockReturnValueOnce({ client: { updateAccount }, session: {} } as never);
		const action = await createClansStore().dispatch(
			clansActions.updateUser({ avatar_url: '', display_name: 'Alice', about_me: 'new bio', dob: 0, banner })
		);
		expect(updateAccount).toHaveBeenCalledTimes(1);
		expect(action.payload).toBeNull();
		expect(action.meta).toMatchObject({ requestStatus: 'rejected', error: { toast: banner === undefined } });
	});
});

describe('selectCurrentClanProPlan', () => {
	it('returns true when the current clan entity has pro_plan: true', () => {
		const store = createClansStore();
		const proClan = mapClanToEntity({ clan_id: 'clan-pro', clan_name: 'Pro Clan', pro_plan: true } as never);
		store.dispatch(clansActions.add(proClan));
		store.dispatch(clansActions.setCurrentClanId('clan-pro'));

		expect(selectCurrentClanProPlan(store.getState())).toBe(true);
	});

	it('returns false when pro_plan is false or absent', () => {
		const store = createClansStore();
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-false', clan_name: 'False', pro_plan: false } as never)));
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-absent', clan_name: 'Absent' } as never)));

		store.dispatch(clansActions.setCurrentClanId('clan-false'));
		expect(selectCurrentClanProPlan(store.getState())).toBe(false);

		store.dispatch(clansActions.setCurrentClanId('clan-absent'));
		expect(selectCurrentClanProPlan(store.getState())).toBe(false);
	});

	it('returns false when there is no current clan or the current clan is missing', () => {
		const store = createClansStore();
		expect(selectCurrentClanProPlan(store.getState())).toBe(false);

		store.dispatch(clansActions.setCurrentClanId('missing-clan'));
		expect(selectCurrentClanProPlan(store.getState())).toBe(false);

		store.dispatch(clansActions.setCurrentClanId('0'));
		expect(selectCurrentClanProPlan(store.getState())).toBe(false);
	});

	it('follows the active clan when switching between Pro and non-Pro clans', () => {
		const store = createClansStore();
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-1', clan_name: 'One', pro_plan: true } as never)));
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-2', clan_name: 'Two', pro_plan: false } as never)));

		store.dispatch(clansActions.setCurrentClanId('clan-1'));
		expect(selectCurrentClanProPlan(store.getState())).toBe(true);

		store.dispatch(clansActions.setCurrentClanId('clan-2'));
		expect(selectCurrentClanProPlan(store.getState())).toBe(false);
	});

	it('keeps pro_plan: true on an existing Pro clan when clansActions.update runs without pro_plan', () => {
		const store = createClansStore();
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-pro', clan_name: 'Pro Clan', pro_plan: true } as never)));
		store.dispatch(clansActions.setCurrentClanId('clan-pro'));

		store.dispatch(
			clansActions.update({
				dataUpdate: {
					clan_id: 'clan-pro',
					clan_name: 'Renamed Pro Clan',
					logo: '',
					banner: '',
					status: 1,
					is_onboarding: false,
					welcome_channel_id: '0',
					onboarding_banner: '',
					about: '',
					prevent_anonymous: false
				}
			})
		);

		const updatedClan = store.getState()[CLANS_FEATURE_KEY].entities['clan-pro'] as { clan_name?: string; pro_plan?: boolean } | undefined;
		expect(updatedClan?.clan_name).toBe('Renamed Pro Clan');
		expect(updatedClan?.pro_plan).toBe(true);
		expect(selectCurrentClanProPlan(store.getState())).toBe(true);
	});
});

describe('clansActions.update frame', () => {
	it('applies frame from ClanUpdatedEvent, keeps it when omitted and never takes pro_plan from the event', () => {
		const store = createClansStore();
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-1', clan_name: 'One', pro_plan: false, frame: 0 } as never)));

		store.dispatch(
			clansActions.update({
				dataUpdate: {
					clan_id: 'clan-1',
					clan_name: 'One',
					logo: '',
					banner: '',
					status: 1,
					is_onboarding: false,
					welcome_channel_id: '0',
					onboarding_banner: '',
					about: '',
					prevent_anonymous: false,
					pro_plan: true,
					frame: 5
				}
			})
		);

		let clan = store.getState()[CLANS_FEATURE_KEY].entities['clan-1'];
		expect(clan?.pro_plan).toBe(false);
		expect(clan?.frame).toBe(5);

		store.dispatch(
			clansActions.update({
				dataUpdate: {
					clan_id: 'clan-1',
					clan_name: 'One Renamed',
					logo: '',
					banner: '',
					status: 1,
					is_onboarding: false,
					welcome_channel_id: '0',
					onboarding_banner: '',
					about: '',
					prevent_anonymous: false
				}
			})
		);

		clan = store.getState()[CLANS_FEATURE_KEY].entities['clan-1'];
		expect(clan?.pro_plan).toBe(false);
		expect(clan?.frame).toBe(5);

		store.dispatch(
			clansActions.update({
				dataUpdate: {
					clan_id: 'clan-1',
					clan_name: 'One',
					logo: '',
					banner: '',
					status: 1,
					is_onboarding: false,
					welcome_channel_id: '0',
					onboarding_banner: '',
					about: '',
					prevent_anonymous: false,
					pro_plan: false,
					frame: 0
				}
			})
		);

		clan = store.getState()[CLANS_FEATURE_KEY].entities['clan-1'];
		expect(clan?.pro_plan).toBe(false);
		expect(clan?.frame).toBe(0);
	});

	it('updates frame on updateClan.fulfilled when request.frame is defined', () => {
		const store = createClansStore();
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-1', clan_name: 'One', pro_plan: true, frame: 2 } as never)));

		store.dispatch(updateClan.fulfilled({}, 'req-1', { clan_id: 'clan-1', request: { clan_name: 'One', frame: 9 } }));
		expect(store.getState()[CLANS_FEATURE_KEY].entities['clan-1']?.frame).toBe(9);

		store.dispatch(updateClan.fulfilled({}, 'req-2', { clan_id: 'clan-1', request: { clan_name: 'One Updated' } }));
		expect(store.getState()[CLANS_FEATURE_KEY].entities['clan-1']?.frame).toBe(9);

		store.dispatch(updateClan.fulfilled({}, 'req-3', { clan_id: 'clan-1', request: { clan_name: 'One', frame: 0 } }));
		expect(store.getState()[CLANS_FEATURE_KEY].entities['clan-1']?.frame).toBe(0);
	});

	it('syncs is_community when community slice actions fulfill', () => {
		const store = createClansStore();
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-1', clan_name: 'One', is_community: false } as never)));

		store.dispatch({ type: 'comunity/updateCommunity/fulfilled', payload: { clan_id: 'clan-1', enabled: true } });
		expect(store.getState()[CLANS_FEATURE_KEY].entities['clan-1']?.is_community).toBe(true);

		store.dispatch({ type: 'comunity/updateCommunityStatus/fulfilled', payload: { clan_id: 'clan-1', enabled: false } });
		expect(store.getState()[CLANS_FEATURE_KEY].entities['clan-1']?.is_community).toBe(false);

		store.dispatch({ type: 'comunity/updateCommunityShortUrl/fulfilled', payload: { clan_id: 'clan-1', short_url: 'one' } });
		expect(store.getState()[CLANS_FEATURE_KEY].entities['clan-1']?.is_community).toBe(true);

		store.dispatch({ type: 'comunity/getCommunityInfo/fulfilled', payload: { clan_id: 'clan-1', isCommunityEnabled: false } });
		expect(store.getState()[CLANS_FEATURE_KEY].entities['clan-1']?.is_community).toBe(false);
	});
});

describe('clansActions.applyClanUpdatedEvent', () => {
	const clan = { clan_id: 'clan-1', clan_name: 'One', prevent_anonymous: true, welcome_channel_id: 'channel-1' };
	// Both backend implementations include the stored flag in system-message events.
	const systemMessageEvent: ClanUpdatedEvent = {
		clan_id: clan.clan_id,
		clan_name: clan.clan_name,
		logo: '',
		banner: '',
		status: 0,
		is_onboarding: false,
		welcome_channel_id: 'channel-2',
		onboarding_banner: '',
		about: '',
		prevent_anonymous: true
	};

	const setup = (preventAnonymous = true, withChannels = true) => {
		const actions: string[] = [];
		const trackActions: Middleware = () => (next) => (action) => {
			actions.push((action as { type: string }).type);
			return next(action);
		};
		const store = configureStore({
			reducer: {
				[CLANS_FEATURE_KEY]: clansReducer,
				account: accountReducer,
				channels: (
					state = {
						byClans: withChannels
							? {
									[clan.clan_id]: {
										currentChannelId: 'current-channel',
										entities: {
											ids: ['channel-1', 'thread-1'],
											entities: {
												'channel-1': { id: 'channel-1', clan_id: clan.clan_id },
												'thread-1': { id: 'thread-1', clan_id: clan.clan_id, parent_id: 'channel-1' }
											}
										}
									}
								}
							: {}
					}
				) => state,
				listchannelbyusers: (
					state = {
						entities: withChannels
							? {
									'cached-channel': { id: 'cached-channel', clan_id: clan.clan_id },
									'other-channel': { id: 'other-channel', clan_id: 'clan-2' },
									'dm-1': { id: 'dm-1', clan_id: '0' }
								}
							: {}
					}
				) => state
			},
			middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(trackActions)
		});
		store.dispatch(clansActions.add(mapClanToEntity({ ...clan, prevent_anonymous: preventAnonymous })));
		store.dispatch(clansActions.setCurrentClanId(clan.clan_id));
		for (const channelId of ['channel-1', 'thread-1', 'current-channel', 'cached-channel', 'other-channel', 'dm-1', 'unknown-channel']) {
			store.dispatch(accountActions.setAnonymousMode(channelId));
		}
		store.dispatch(accountActions.setTopicAnonymousMode());
		return { store, actions };
	};

	beforeEach(() => {
		jest.clearAllMocks();
		jest.mocked(fetchDataWithSocketFallback).mockReset();
	});

	it('keeps the stored anonymous restriction when system messages change, without a success toast', async () => {
		const { store, actions } = setup();
		await store.dispatch(clansActions.applyClanUpdatedEvent(systemMessageEvent));

		expect(store.getState().clans.entities[clan.clan_id]).toMatchObject({ prevent_anonymous: true, welcome_channel_id: 'channel-2' });
		expect(fetchDataWithSocketFallback).not.toHaveBeenCalled();
		expect(actions.some((type) => type.startsWith('toasts/'))).toBe(false);
	});

	it('keeps the latest realtime state without starting a request that could overwrite it', async () => {
		const { store } = setup();
		const disable = store.dispatch(clansActions.applyClanUpdatedEvent({ ...systemMessageEvent, prevent_anonymous: false }));
		expect(store.getState().clans.entities[clan.clan_id]?.prevent_anonymous).toBe(false);
		const enable = store.dispatch(clansActions.applyClanUpdatedEvent(systemMessageEvent));
		expect(store.getState().clans.entities[clan.clan_id]?.prevent_anonymous).toBe(true);
		await Promise.all([disable, enable]);

		expect(store.getState().clans.entities[clan.clan_id]?.prevent_anonymous).toBe(true);
		expect(fetchDataWithSocketFallback).not.toHaveBeenCalled();
	});

	it('keeps other clans and the list loading status when one clan changes', async () => {
		const { store } = setup();
		store.dispatch(clansActions.add(mapClanToEntity({ clan_id: 'clan-2', clan_name: 'Other clan' })));
		const previousClan = store.getState().clans.entities['clan-2'];
		const previousLoadingStatus = store.getState().clans.loadingStatus;
		jest.mocked(fetchDataWithSocketFallback).mockResolvedValue({ clandesc: [clan] });

		await store.dispatch(clansActions.applyClanUpdatedEvent({ ...systemMessageEvent, prevent_anonymous: false }));

		expect(store.getState().clans.entities['clan-2']).toBe(previousClan);
		expect(store.getState().clans.loadingStatus).toBe(previousLoadingStatus);
		expect(fetchDataWithSocketFallback).not.toHaveBeenCalled();
	});

	it('applies a real disable immediately without depending on another request or showing a success toast', async () => {
		const { store, actions } = setup();
		const previousAccount = store.getState().account;
		jest.mocked(fetchDataWithSocketFallback).mockRejectedValue({ message: 'Network error' });
		const update = store.dispatch(clansActions.applyClanUpdatedEvent({ ...systemMessageEvent, prevent_anonymous: false }));
		expect(store.getState().clans.entities[clan.clan_id]?.prevent_anonymous).toBe(false);
		await update;

		expect(fetchDataWithSocketFallback).not.toHaveBeenCalled();
		expect(store.getState().account).toBe(previousAccount);
		expect(actions.some((type) => type.startsWith('toasts/'))).toBe(false);
	});

	it.each([true, false])('clears anonymous channel and thread modes only in the updated clan (active clan: %s)', async (active) => {
		const { store, actions } = setup(false);
		if (!active) store.dispatch(clansActions.setCurrentClanId('another-clan'));

		await store.dispatch(clansActions.applyClanUpdatedEvent(systemMessageEvent)).unwrap();

		expect(store.getState().clans.entities[clan.clan_id]?.prevent_anonymous).toBe(true);
		expect(store.getState().account.anonymousMode).toEqual({ 'other-channel': true, 'dm-1': true, 'unknown-channel': true });
		expect(store.getState().account.topicAnonymousMode).toBe(!active);
		expect(fetchDataWithSocketFallback).not.toHaveBeenCalled();
		expect(actions.some((type) => type.startsWith('toasts/'))).toBe(false);

		await store.dispatch(clansActions.applyClanUpdatedEvent({ ...systemMessageEvent, prevent_anonymous: false })).unwrap();
		expect(store.getState().account.anonymousMode).toEqual({ 'other-channel': true, 'dm-1': true, 'unknown-channel': true });
	});

	it.each([true, false])('resets topic mode only for the active clan even when no channels are cached (active clan: %s)', async (active) => {
		const { store } = setup(false, false);
		if (!active) store.dispatch(clansActions.setCurrentClanId('clan-2'));
		const previousAnonymousMode = store.getState().account.anonymousMode;

		await store.dispatch(clansActions.applyClanUpdatedEvent(systemMessageEvent)).unwrap();

		expect(store.getState().account.anonymousMode).toEqual(previousAnonymousMode);
		expect(store.getState().account.topicAnonymousMode).toBe(!active);
	});

	it('ignores events without a clan id', async () => {
		const { store } = setup();
		const previousState = store.getState();
		await store.dispatch(clansActions.applyClanUpdatedEvent({ ...systemMessageEvent, clan_id: '' }));

		expect(store.getState()).toBe(previousState);
		expect(fetchDataWithSocketFallback).not.toHaveBeenCalled();
		expect(store.getState().account).toBe(previousState.account);
	});
});
