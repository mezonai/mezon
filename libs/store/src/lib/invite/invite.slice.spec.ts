import { captureSentryError } from '@mezon/logger';
import { createClient } from '@mezon/transport';
import { configureStore } from '@reduxjs/toolkit';
import { ensureSession } from '../helpers';
import {
	INVITE_FEATURE_KEY,
	initialInviteState,
	inviteActions,
	inviteReducer,
	selectInviteById,
	selectInviteLoadingById,
	selectIsInviteInvalidById
} from './invite.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock(
	'@mezon/translations',
	() => ({
		__esModule: true,
		default: { t: (key: string) => key }
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ createClient: jest.fn() }), { virtual: true });
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	getMezonCtx: jest.fn()
}));

const ensureSessionMock = ensureSession as jest.Mock;
const captureSentryErrorMock = captureSentryError as jest.Mock;
const createClientMock = createClient as jest.Mock;

describe('inviteSlice inviteUser join_pending handling', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('resolves when server returns join_pending with clan_id and marks cached invite as pending', async () => {
		const inviteUserApi = jest.fn().mockResolvedValue({
			clan_id: '100',
			channel_id: '200',
			join_pending: true
		});
		ensureSessionMock.mockResolvedValue({ client: { inviteUser: inviteUserApi }, session: {} });

		const store = configureStore({
			reducer: { [INVITE_FEATURE_KEY]: inviteReducer },
			preloadedState: {
				[INVITE_FEATURE_KEY]: inviteReducer(
					initialInviteState,
					inviteActions.add({
						id: 'inv-1',
						clan_id: '100',
						channel_id: '200',
						clan_name: 'Test Clan',
						clan_logo: '',
						member_count: 5,
						banner: '',
						community_banner: '',
						is_community: false
					})
				)
			}
		});

		const result = await store.dispatch(inviteActions.inviteUser({ inviteId: 'inv-1' })).unwrap();

		expect(result).toEqual({ clan_id: '100', channel_id: '200', join_pending: true });
		expect(selectInviteById('inv-1')(store.getState())?.join_pending).toBe(true);
		expect(captureSentryErrorMock).not.toHaveBeenCalled();
	});

	it('resolves when server returns join_pending without clan_id', async () => {
		const inviteUserApi = jest.fn().mockResolvedValue({ join_pending: true });
		ensureSessionMock.mockResolvedValue({ client: { inviteUser: inviteUserApi }, session: {} });

		const store = configureStore({
			reducer: { [INVITE_FEATURE_KEY]: inviteReducer }
		});

		const result = await store.dispatch(inviteActions.inviteUser({ inviteId: 'inv-2' })).unwrap();

		expect(result).toEqual({ join_pending: true });
		expect(captureSentryErrorMock).not.toHaveBeenCalled();
	});

	it('rejects when response has neither clan_id nor join_pending', async () => {
		const inviteUserApi = jest.fn().mockResolvedValue({});
		ensureSessionMock.mockResolvedValue({ client: { inviteUser: inviteUserApi }, session: {} });

		const store = configureStore({
			reducer: { [INVITE_FEATURE_KEY]: inviteReducer }
		});

		const action = await store.dispatch(inviteActions.inviteUser({ inviteId: 'inv-3' }));

		expect(action.meta.requestStatus).toBe('rejected');
		expect(action.payload).toBe('common:cannotJoinClan');
		expect(captureSentryErrorMock).toHaveBeenCalledWith('common:cannotJoinClan', 'invite/inviteUser');
	});
});

describe('inviteSlice getLinkInvite invalid vs transient error handling', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it.each([
		['404 response', { status: 404 }],
		['400 response', { status: 400 }],
		['500 invite not found', { status: 500, clone: () => ({ text: async () => '{"code":2,"message":"invite not found"}' }) }],
		['500 link invite has expired', { status: 500, clone: () => ({ text: async () => '{"code":2,"message":"link invite has expired"}' }) }]
	])('marks invite invalid on %s', async (_label, errorObj) => {
		createClientMock.mockReturnValue({ getLinkInvite: jest.fn().mockRejectedValue(errorObj) });
		const store = configureStore({ reducer: { [INVITE_FEATURE_KEY]: inviteReducer } });

		const action = await store.dispatch(inviteActions.getLinkInvite({ inviteId: 'bad-id' }));

		expect((action.meta as { error?: { toast?: boolean } }).error).toEqual({ toast: false });
		expect(selectInviteLoadingById('bad-id')(store.getState())).toBe('error');
		expect(selectIsInviteInvalidById('bad-id')(store.getState())).toBe(true);
	});

	it.each([
		['503 response', { status: 503 }],
		['500 generic backend error', { status: 500, clone: () => ({ text: async () => '{"code":2,"message":"Error while trying to get clan"}' }) }],
		['offline network error', new TypeError('Failed to fetch')]
	])('does not mark invite invalid on transient %s', async (_label, errorObj) => {
		createClientMock.mockReturnValue({ getLinkInvite: jest.fn().mockRejectedValue(errorObj) });
		const store = configureStore({ reducer: { [INVITE_FEATURE_KEY]: inviteReducer } });

		const action = await store.dispatch(inviteActions.getLinkInvite({ inviteId: 'transient-id' }));

		expect((action.meta as { error?: { toast?: boolean } }).error).toEqual({ toast: false });
		expect(selectInviteLoadingById('transient-id')(store.getState())).toBe('error');
		expect(selectIsInviteInvalidById('transient-id')(store.getState())).toBe(false);
	});

	it('marks invite invalid when fulfilled with empty or zero clan_id and valid otherwise', async () => {
		createClientMock.mockReturnValue({
			getLinkInvite: jest.fn().mockResolvedValueOnce({ clan_id: '0' }).mockResolvedValueOnce({ clan_id: '12345', clan_name: 'Valid Clan' })
		});
		const store = configureStore({ reducer: { [INVITE_FEATURE_KEY]: inviteReducer } });

		await store.dispatch(inviteActions.getLinkInvite({ inviteId: 'zero-clan' }));
		expect(selectIsInviteInvalidById('zero-clan')(store.getState())).toBe(true);

		await store.dispatch(inviteActions.getLinkInvite({ inviteId: 'valid-clan' }));
		expect(selectIsInviteInvalidById('valid-clan')(store.getState())).toBe(false);
	});
});
