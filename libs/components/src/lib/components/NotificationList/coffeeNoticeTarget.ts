import type { INotification } from '@mezon/utils';
import { NotificationCategory, NotificationCode, normalizeClanId } from '@mezon/utils';

export type CoffeeNoticeTarget = {
	clanId: string;
	channelId: string;
	messageId: string;
	topicId?: string;
};

export const getCoffeeNoticeTarget = ({ category, code, content }: INotification): CoffeeNoticeTarget | undefined => {
	if (category !== NotificationCategory.FOR_YOU || code !== NotificationCode.TRANSFER_FUND) return undefined;
	const { clan_id, channel_id, message_id, topic_id } = content ?? {};
	if (!channel_id || channel_id === '0' || !message_id || message_id === '0') return undefined;
	const topicId = topic_id && topic_id !== '0' ? topic_id : undefined;
	return { clanId: normalizeClanId(clan_id), channelId: channel_id, messageId: message_id, topicId };
};
