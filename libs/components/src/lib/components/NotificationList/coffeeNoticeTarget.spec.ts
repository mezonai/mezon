import { describe, expect, it, jest } from '@jest/globals';
import type { INotification } from '@mezon/utils';
import { getCoffeeNoticeTarget } from './coffeeNoticeTarget';

jest.mock(
	'@mezon/utils',
	() => ({
		NotificationCategory: { MENTIONS: 1, MESSAGES: 2, FOR_YOU: 3 },
		NotificationCode: { TRANSFER_FUND: -13 },
		normalizeClanId: (id?: string) => (id && !id.startsWith('-') ? id : '0')
	}),
	{ virtual: true }
);

const notice = (fields: Record<string, unknown>) => ({ id: 'n1', category: 3, code: -13, ...fields }) as unknown as INotification;

describe('getCoffeeNoticeTarget', () => {
	it('reads the clan, channel and message from the content', () => {
		const target = getCoffeeNoticeTarget(notice({ content: { clan_id: 'c1', channel_id: 'ch1', message_id: 'm1' } }));
		expect(target).toEqual({ clanId: 'c1', channelId: 'ch1', messageId: 'm1' });
	});

	it.each([
		['t1', 't1'],
		['0', undefined]
	])('reads topic id %s as %s', (topic_id, topicId) => {
		const target = getCoffeeNoticeTarget(notice({ content: { clan_id: 'c1', channel_id: 'ch1', message_id: 'm1', topic_id } }));
		expect(target?.topicId).toBe(topicId);
	});

	it('treats a synthetic clan id as a direct message', () => {
		const target = getCoffeeNoticeTarget(notice({ content: { clan_id: '-999001', channel_id: 'dm1', message_id: 'm1' } }));
		expect(target).toEqual({ clanId: '0', channelId: 'dm1', messageId: 'm1' });
	});

	it.each([
		['a fund transfer or an old coffee notice', { content: { channel_id: '0', message_id: '0' } }],
		['another code', { code: -2, content: { channel_id: 'ch1', message_id: 'm1' } }],
		['another category', { category: 2, content: { channel_id: 'ch1', message_id: 'm1' } }],
		['no content', {}]
	])('gives nothing for %s', (_name, fields) => {
		expect(getCoffeeNoticeTarget(notice(fields))).toBeUndefined();
	});
});
