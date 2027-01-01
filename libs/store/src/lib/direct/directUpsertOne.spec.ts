import { configureStore } from '@reduxjs/toolkit';
import type * as DirectSliceModule from './direct.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/transport', () => ({}), { virtual: true });
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	ActiveDm: { OPEN_DM: 1 }
}));
jest.mock('react-toastify', () => ({ toast: jest.fn() }));
jest.mock('mezon-js', () => ({
	ChannelType: { CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3 },
	ChannelStreamMode: { STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4 }
}));
jest.mock('../account/account.slice', () => ({ selectAllAccount: () => undefined }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: {} }));
jest.mock('../channelmembers/AllUsersChannelByAddChannel.slice', () => ({ userChannelsActions: {} }));
jest.mock('../channels/channelmeta.slice', () => ({ channelMetaActions: {} }));
jest.mock('../channels/channels.slice', () => ({ channelsActions: {} }));
jest.mock('../clans/clans.slice', () => ({ joinClan: () => ({ type: 'clans/joinClan' }), listChannelBadgeCount: () => ({ type: 'clans/badge' }) }));
jest.mock('../decorations/decorations.slice', () => ({ fetchUnknownUserDecorations: () => ({ type: 'decorations/fetch' }) }));
jest.mock('../helpers', () => ({ getMezonCtx: () => ({}), ensureSession: async () => ({}), withRetry: (fn: () => unknown) => fn() }));
jest.mock('../messages/messages.slice', () => ({ messagesActions: {} }));

const load = () => {
	let slice!: typeof DirectSliceModule;
	jest.isolateModules(() => {
		slice = require('./direct.slice');
	});
	const store = configureStore({ reducer: { direct: slice.directReducer } });
	return { slice, store };
};

it('defaults or preserves channel_id when directActions.upsertOne omits it', () => {
	const { slice, store } = load();

	store.dispatch(
		slice.directActions.upsertOne({
			id: 'dm-self',
			channel_label: 'Nguyen Tran Nhan',
			type: 3,
			active: 1
		})
	);
	expect(store.getState().direct.entities['dm-self']?.channel_id).toBe('dm-self');
	expect(store.getState().direct.entities['dm-self']?.clan_id).toBe('0');

	store.dispatch(
		slice.directActions.upsertOne({
			id: 'dm-existing',
			channel_id: 'ch-existing',
			channel_label: 'Existing DM',
			type: 3,
			active: 1
		})
	);
	store.dispatch(
		slice.directActions.upsertOne({
			id: 'dm-existing',
			active: 1
		})
	);
	expect(store.getState().direct.entities['dm-existing']?.channel_id).toBe('ch-existing');
});

it('changes the picture of a direct message once when the same profile event comes from several clans', () => {
	const { slice, store } = load();
	const dm = { id: 'dm', type: 3, user_ids: ['peer'], avatars: ['old.png'], display_names: ['Bot'], channel_label: 'Bot' };
	const event = { dmId: 'dm', user_id: 'peer', avatar: 'new.png', display_name: 'New bot' };
	const current = () => store.getState().direct.entities['dm'];
	store.dispatch(slice.directActions.upsertOne(dm));
	store.dispatch(slice.directActions.updateMemberDMGroup(event));
	const changed = current();
	expect(changed).toEqual(expect.objectContaining({ avatars: ['new.png'], display_names: ['New bot'], channel_label: 'New bot' }));
	store.dispatch(slice.directActions.updateMemberDMGroup(event));
	expect(current()).toBe(changed);
});

it.each([
	['two user ids with one avatar', { user_ids: ['self', 'peer'], display_names: ['Bot'], channel_label: 'Bot' }],
	['username label and empty display name', { user_ids: ['peer'], display_names: [''], usernames: ['bot_user'], channel_label: 'bot_user' }]
])('updates a 1-1 direct message once (%s) and keeps channel_avatar', (_, fields) => {
	const { slice, store } = load();
	const dm = { id: 'dm', type: 3, avatars: ['old.png'], channel_avatar: '/assets/images/avatar-group.png', ...fields };
	const event = { dmId: 'dm', user_id: 'peer', avatar: 'new.png', display_name: 'New bot' };
	const current = () => store.getState().direct.entities['dm'];
	store.dispatch(slice.directActions.upsertOne(dm));
	store.dispatch(slice.directActions.updateMemberDMGroup(event));
	const changed = current();
	expect(changed).toEqual(
		expect.objectContaining({ avatars: ['new.png'], display_names: ['New bot'], channel_label: 'New bot', channel_avatar: dm.channel_avatar })
	);
	store.dispatch(slice.directActions.updateMemberDMGroup(event));
	expect(current()).toBe(changed);
});

it.each([[['bob']], [['self', 'bob']]])(
	'knows the other person of a one-to-one chat (%o) by the name an update brought, not by the one of a group',
	(user_ids) => {
		const { slice, store } = load();
		const person = { user_ids, usernames: ['bob'], display_names: ['OldBob'], avatars: ['old.png'], active: 1 };
		store.dispatch(slice.directActions.upsertOne({ ...person, id: 'group-1', type: 2 }));
		store.dispatch(slice.directActions.upsertOne({ ...person, id: 'dm-1', type: 3 }));
		store.dispatch(slice.directActions.upsertOne({ ...person, id: 'group-2', type: 2 }));
		store.dispatch(slice.directActions.updateMemberDMGroup({ dmId: 'dm-1', user_id: 'bob', avatar: 'new.png', display_name: 'NewBob' }));

		const state = store.getState() as unknown as Parameters<typeof slice.selectDirectPeer>[0];
		const peer = slice.selectDirectPeer(state, 'bob');
		expect(peer).toEqual({ id: 'bob', username: 'bob', display_name: 'NewBob', avatar_url: 'new.png' });
		expect(slice.selectDirectPeer(state, 'bob')).toBe(peer);
		expect(slice.selectDirectPeer(state, 'alice')).toBeUndefined();
	}
);
