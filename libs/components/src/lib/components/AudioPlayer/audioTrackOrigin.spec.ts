import { describe, expect, it, jest } from '@jest/globals';
import type { AudioTrack, RootState } from '@mezon/store';
import { withAudioTrackOrigin } from './audioTrackOrigin';

jest.mock(
	'@mezon/store',
	() => ({
		selectChannelById: (state: { channels: Record<string, unknown> }, id: string) => state.channels[id] ?? null,
		selectCurrentChannelId: (state: { openChannelId: string }) => state.openChannelId,
		selectDirectById: (state: { directs: Record<string, unknown> }, id: string) => state.directs[id],
		selectMemberClanByUserId: (state: { members: Record<string, unknown> }, id: string) => state.members[id],
		selectMemberGroupByUserId: (state: { group: Record<string, unknown> }, channelId: string, id: string) => state.group[`${channelId}/${id}`]
	}),
	{ virtual: true }
);

const state = {
	openChannelId: 't1',
	channels: {
		c1: { id: 'c1', channel_label: 'music-room', clan_id: 'clan1', parent_id: '0' },
		t1: { id: 't1', channel_label: 'thread', clan_id: 'clan1', parent_id: '7' }
	},
	directs: { d1: { channel_label: 'Alice' }, g1: { usernames: ['bob', 'carol'] } },
	members: { u1: { clan_nick: 'Nick', user: { display_name: 'Name', username: 'user' } }, u2: { user: { username: 'user2' } } },
	group: { 'd1/u3': { user: { display_name: 'Dan' } } }
} as unknown as RootState;

const track = (extra: Partial<AudioTrack>): AudioTrack => ({ id: 'x', url: 'u', messageId: 'm1', kind: 'voice', ...extra });

describe('withAudioTrackOrigin', () => {
	it('names the channel, its clan and the parent of a thread', () => {
		expect(withAudioTrackOrigin(state, track({ channelId: 'c1' }))).toMatchObject({
			place: '# music-room',
			clanId: 'clan1',
			channelIds: ['c1']
		});
		expect(withAudioTrackOrigin(state, track({ channelId: 't1' }))).toMatchObject({
			place: '# thread',
			clanId: 'clan1',
			channelIds: ['t1', '7']
		});
	});

	it('names the open channel for a message of a topic, which carries the id of the topic as its channel', () => {
		expect(withAudioTrackOrigin(state, track({ channelId: 'topic1', topicId: 'topic1' }))).toMatchObject({
			channelId: 'topic1',
			place: '# thread',
			clanId: 'clan1',
			channelIds: ['t1', '7']
		});
	});

	it('names a direct message by its people', () => {
		expect(withAudioTrackOrigin(state, track({ channelId: 'd1' }))).toMatchObject({ place: 'Alice' });
		expect(withAudioTrackOrigin(state, track({ channelId: 'g1' }))).toMatchObject({ place: 'bob, carol' });
	});

	it('keeps the name on the message, and looks the sender up when only the id is known', () => {
		expect(withAudioTrackOrigin(state, track({ channelId: 'c1', senderId: 'u1', senderName: 'On the message' })).senderName).toBe(
			'On the message'
		);
		expect(withAudioTrackOrigin(state, track({ channelId: 'c1', senderId: 'u1' })).senderName).toBe('Nick');
		expect(withAudioTrackOrigin(state, track({ channelId: 'c1', senderId: 'u2' })).senderName).toBe('user2');
		expect(withAudioTrackOrigin(state, track({ channelId: 'd1', senderId: 'u3' })).senderName).toBe('Dan');
	});

	it('keeps what it knew when the channel is no longer in the store, and leaves unsent files alone', () => {
		const known = track({ channelId: 'gone', place: '# old', clanId: 'clan9' });
		expect(withAudioTrackOrigin(state, known)).toMatchObject({ place: '# old', clanId: 'clan9' });
		const unsent = track({ messageId: undefined, channelId: 'c1' });
		expect(withAudioTrackOrigin(state, unsent)).toBe(unsent);
	});
});
