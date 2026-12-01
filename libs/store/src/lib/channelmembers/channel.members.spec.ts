import type { ChannelPresenceEvent } from 'mezon-js';
import { CHANNEL_MEMBERS_FEATURE_KEY, channelMembersActions, fetchChannelMembersPresence } from './channel.members';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({ EOverriddenPermission: { sendMessage: 'sendMessage' } }));
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_CHANNEL: 1 } }));
jest.mock('../account/account.slice', () => ({ accountActions: {}, selectAllAccount: jest.fn() }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: {} }));
jest.mock('../clanMembers/clan.members', () => ({
	USERS_CLANS_FEATURE_KEY: 'usersClan',
	selectAllUserClans: jest.fn(),
	selectEntitesUserClans: jest.fn(),
	selectOnlineUserIdsSet: jest.fn(),
	usersClanActions: {}
}));
jest.mock('../direct/direct.slice', () => ({ selectDirectMessageEntities: jest.fn() }));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	ensureSocket: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn()
}));
jest.mock('../notificationSetting/notificationSettingChannel.slice', () => ({ notificationSettingActions: {} }));
jest.mock('../policies/overriddenPolicies.slice', () => ({ selectMaxPermissionForChannel: jest.fn() }));
jest.mock('./AllUsersChannelByAddChannel.slice', () => ({ selectMemberByGroupId: jest.fn() }));

const CHANNEL = 'channel-1';

const presence = (userId: string): ChannelPresenceEvent =>
	({ channel_id: CHANNEL, joins: [{ user_id: userId, is_mobile: false }], leaves: [] }) as unknown as ChannelPresenceEvent;

const runPresence = async (userId: string, ids?: string[]) => {
	const dispatch = jest.fn((action) => action);
	const getState = () => ({
		[CHANNEL_MEMBERS_FEATURE_KEY]: { memberChannels: ids ? { [CHANNEL]: { id: CHANNEL, ids, entities: {} } } : {} }
	});
	await fetchChannelMembersPresence(presence(userId))(dispatch, getState, undefined);
	return dispatch.mock.calls.map(([action]) => action.type);
};

describe('fetchChannelMembersPresence', () => {
	it('adds a new joiner to a loaded member list and marks them online', async () => {
		const types = await runPresence('newcomer', ['first', 'second']);
		expect(types).toContain(channelMembersActions.addNewMember.type);
		expect(types).toContain(channelMembersActions.setStatusUser.type);
	});

	it('adds a joiner when the channel member list is not loaded yet', async () => {
		const types = await runPresence('newcomer');
		expect(types).toContain(channelMembersActions.addNewMember.type);
	});

	it('skips a joiner who is already a member, wherever they sit in the list', async () => {
		expect(await runPresence('first', ['first', 'second'])).not.toContain(channelMembersActions.addNewMember.type);
		expect(await runPresence('second', ['first', 'second'])).not.toContain(channelMembersActions.addNewMember.type);
	});
});
