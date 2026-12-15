import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { captureSentryError } from '@mezon/logger';
import type { Middleware } from '@reduxjs/toolkit';
import { configureStore } from '@reduxjs/toolkit';
import { CLANS_FEATURE_KEY, clansReducer, listClanBadgeCount, serverClanBadgeDelta, syncClanBadgeFromServer } from './clans.slice';

const mockListClanBadgeCount = jest.fn<() => Promise<unknown>>();
const mockEnsureSession = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockFetchDataWithSocketFallback =
	jest.fn<(mezon: { session: unknown }, req: unknown, fallback: (session: unknown) => Promise<unknown>) => Promise<unknown>>();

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
jest.mock('../account/account.slice', () => ({ accountActions: {} }));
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
	ensureSession: (...args: unknown[]) => mockEnsureSession(...args),
	ensureClient: jest.fn(),
	fetchDataWithSocketFallback: (mezon: { session: unknown }, req: unknown, fallback: (session: unknown) => Promise<unknown>) =>
		mockFetchDataWithSocketFallback(mezon, req, fallback)
}));

const createStoreWithTracking = () => {
	const dispatchedTypes: string[] = [];
	const trackingMiddleware: Middleware = () => (next) => (action) => {
		if (typeof action === 'object' && action !== null && 'type' in action && typeof action.type === 'string') {
			dispatchedTypes.push(action.type);
		}
		return next(action);
	};

	const store = configureStore({
		reducer: { [CLANS_FEATURE_KEY]: clansReducer },
		middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(trackingMiddleware)
	});

	return { store, dispatchedTypes };
};

beforeEach(() => {
	jest.clearAllMocks();
	mockEnsureSession.mockImplementation(async () => ({
		client: { listClanBadgeCount: mockListClanBadgeCount },
		session: { token: 't', session_id: 's' }
	}));
	mockFetchDataWithSocketFallback.mockImplementation(
		async (mezon: { session: unknown }, _req: unknown, fallback: (session: unknown) => Promise<unknown>) => fallback(mezon.session)
	);
});

describe('syncClanBadgeFromServer', () => {
	it('returns the server badge of the clan and dispatches nothing to the clan state', async () => {
		const { store, dispatchedTypes } = createStoreWithTracking();
		store.dispatch(listClanBadgeCount.fulfilled([{ clan_id: 'clan-1', badge: 2, has_unread: true }], 'req-init', undefined));
		dispatchedTypes.length = 0;
		mockListClanBadgeCount.mockResolvedValue({ list_badge: [{ clan_id: 'clan-1', badge: 0, has_unread: false }] });

		const result = await store.dispatch(syncClanBadgeFromServer({ clanId: 'clan-1' }));

		expect(result.payload).toBe(0);
		expect(dispatchedTypes).not.toContain('clans/updateClanBadgeCount');
		expect(store.getState()[CLANS_FEATURE_KEY].clanUnreadStates.entities['clan-1']?.badge).toBe(2);
	});

	it('returns null when the clan is missing from list_badge, because the socket answers [] on a listclandescs cache miss', async () => {
		const { store } = createStoreWithTracking();
		mockListClanBadgeCount.mockResolvedValue({ list_badge: [] });

		const result = await store.dispatch(syncClanBadgeFromServer({ clanId: 'clan-1' }));

		expect(result.payload).toBeNull();
	});

	it('returns null and reports to Sentry when the API throws', async () => {
		const { store } = createStoreWithTracking();
		const apiError = new Error('network failure');
		mockListClanBadgeCount.mockRejectedValue(apiError);

		const result = await store.dispatch(syncClanBadgeFromServer({ clanId: 'clan-1' }));

		expect(result.payload).toBeNull();
		expect(captureSentryError).toHaveBeenCalledWith(apiError, 'clans/syncClanBadgeFromServer');
	});
});

describe('serverClanBadgeDelta', () => {
	it('lowers a phantom clan badge to the server value', () => {
		expect(serverClanBadgeDelta(0, 1, 0)).toBe(-1);
		expect(serverClanBadgeDelta(1, 3, 0)).toBe(-2);
	});

	it('never raises the badge, so a stale or early server snapshot cannot resurrect a cleared badge', () => {
		expect(serverClanBadgeDelta(2, 0, 0)).toBe(0);
		expect(serverClanBadgeDelta(2, 2, 0)).toBe(0);
	});

	it('never lowers below what the loaded channels still hold, so a live mention the server has not counted yet is kept', () => {
		expect(serverClanBadgeDelta(0, 2, 1)).toBe(-1);
		expect(serverClanBadgeDelta(0, 1, 1)).toBe(0);
	});

	it('does nothing when the server value is unknown', () => {
		expect(serverClanBadgeDelta(null, 3, 0)).toBe(0);
	});
});
