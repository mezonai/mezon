import { describe, expect, it, jest } from '@jest/globals';
import { computeMarkUnreadPayload } from './markUnread';

jest.mock(
	'@mezon/utils',
	() => ({
		isDMStreamMode: (mode?: number) => mode === 3 || mode === 4,
		isRealClanId: (clanId?: string) => Boolean(clanId && clanId !== '0')
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4, STREAM_MODE_THREAD: 6 },
	ChannelType: { CHANNEL_TYPE_THREAD: 7 }
}));

describe('computeMarkUnreadPayload', () => {
	it('returns null inside a topic or for sending/incomplete messages', () => {
		expect(
			computeMarkUnreadPayload({
				message: { id: '100', channel_id: 'ch-1', clan_id: 'clan-1', mode: 2, create_time_seconds: 200 },
				isTopic: true,
				isClanView: true,
				ids: ['100'],
				entities: { '100': { id: '100', create_time_seconds: 200 } },
				existingMetaLastSentTs: 200,
				hasMoreTop: false
			})
		).toBeNull();

		expect(
			computeMarkUnreadPayload({
				message: { id: '100', channel_id: 'ch-1', clan_id: 'clan-1', isSending: true },
				isTopic: false,
				isClanView: true,
				ids: ['100'],
				entities: {},
				existingMetaLastSentTs: 0,
				hasMoreTop: false
			})
		).toBeNull();
	});

	it('uses prior non-sending message and clamps seenTimestamp below latest same-second messages', () => {
		const result = computeMarkUnreadPayload({
			message: { id: '300', channel_id: 'ch-1', clan_id: 'clan-1', mode: 2, create_time_seconds: 500 },
			isTopic: false,
			isClanView: true,
			ids: ['100', '200', '300', '400'],
			entities: {
				'100': { id: '100', create_time_seconds: 500 },
				'200': { id: '200', isSending: true, create_time_seconds: 500 },
				'300': { id: '300', create_time_seconds: 500 },
				'400': { id: '400', isSending: true, create_time_seconds: 600 }
			},
			existingMetaLastSentTs: 500,
			hasMoreTop: false
		});

		expect(result).toEqual({
			channelId: 'ch-1',
			clanId: 'clan-1',
			mode: 2,
			isDM: false,
			messageId: '300',
			seenMessageId: '100',
			seenTimestamp: 499,
			unreadCount: 1,
			lastSentTimestamp: 500
		});
	});

	it('produces seenMessageId 0 for the very first message when hasMoreTop is false even if isFirst is absent', () => {
		const firstId = (BigInt(500) << BigInt(22)).toString();
		const secondId = (BigInt(501) << BigInt(22)).toString();
		const result = computeMarkUnreadPayload({
			message: { id: firstId, channel_id: 'ch-1', clan_id: 'clan-1', mode: 2, create_time_seconds: 500 },
			isTopic: false,
			isClanView: true,
			ids: [firstId, secondId],
			entities: {
				[firstId]: { id: firstId, create_time_seconds: 500 },
				[secondId]: { id: secondId, create_time_seconds: 600 }
			},
			existingMetaLastSentTs: 600,
			hasMoreTop: false
		});

		expect(result?.seenMessageId).toBe('0');
		expect(result?.seenTimestamp).toBe(499);
		expect(result?.unreadCount).toBe(2);
		expect(result?.lastSentTimestamp).toBe(600);
	});

	it('computes seq - 1 << 22 for the oldest loaded message when hasMoreTop is true', () => {
		const msgId = (BigInt(42) << BigInt(22)).toString();
		const expectedSeenId = (BigInt(41) << BigInt(22)).toString();
		const result = computeMarkUnreadPayload({
			message: { id: msgId, channel_id: 'ch-1', clan_id: 'clan-1', mode: 2, create_time_seconds: 500 },
			isTopic: false,
			isClanView: true,
			ids: [msgId],
			entities: { [msgId]: { id: msgId, create_time_seconds: 500 } },
			existingMetaLastSentTs: 500,
			hasMoreTop: true
		});

		expect(result?.seenMessageId).toBe(expectedSeenId);
		expect(result?.seenTimestamp).toBe(499);
		expect(result?.unreadCount).toBe(1);
	});

	it('normalizes clanId to 0 and computes unreadCount >= 1 for DM mode', () => {
		const result = computeMarkUnreadPayload({
			message: { id: '200', channel_id: 'dm-1', clan_id: '-123', mode: 4, create_time_seconds: 300 },
			isTopic: false,
			isClanView: false,
			ids: ['100', '200', '300'],
			entities: {
				'100': { id: '100', create_time_seconds: 100 },
				'200': { id: '200', create_time_seconds: 200 },
				'300': { id: '300', create_time_seconds: 300 }
			},
			existingMetaLastSentTs: 300,
			hasMoreTop: false
		});

		expect(result).toEqual({
			channelId: 'dm-1',
			clanId: '0',
			mode: 4,
			isDM: true,
			messageId: '200',
			seenMessageId: '100',
			seenTimestamp: 100,
			unreadCount: 2,
			lastSentTimestamp: 300
		});
	});
});
