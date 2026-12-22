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
