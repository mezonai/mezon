import { expect, it, jest } from '@jest/globals';
import type { IChannel } from '@mezon/utils';
import { listChannelsByUserActions, listchannelsByUserReducer } from './channelUser.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({}));
jest.mock('../cache-metadata', () => ({}));
jest.mock('../helpers', () => ({}));

it.each([
	listChannelsByUserActions.remove('1'),
	listChannelsByUserActions.bulkRemove(['1']),
	listChannelsByUserActions.removeByClanId({ clanId: 'clan-1' })
])('forgets the fetched detail of a channel the reader is no longer in (%o)', (action) => {
	const known = ['1', '2'].reduce(
		(state, channelId) =>
			listchannelsByUserReducer(
				state,
				listChannelsByUserActions.setChannelDetail({ channelId, detail: { id: channelId, clan_id: `clan-${channelId}` } as IChannel })
			),
		listchannelsByUserReducer(undefined, { type: 'init' })
	);
	expect(Object.keys(listchannelsByUserReducer(known, action).channelDetails)).toEqual(['2']);
});
