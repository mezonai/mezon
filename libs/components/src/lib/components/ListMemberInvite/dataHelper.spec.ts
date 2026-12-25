import { expect, it, jest } from '@jest/globals';
import { processUserData } from './dataHelper';

jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3 } }));

it('offers a friend but not a person who is still hidden', () => {
	const friends = [
		{ id: 'ann', user: { id: 'ann', username: 'ann' } },
		{ id: 'bob', user: { id: 'bob', username: '', display_name: 'Hidden user' } }
	] as Parameters<typeof processUserData>[2];

	expect(processUserData([], [], friends).map((user) => user.id)).toEqual(['ann']);
});
