export interface DmRewindEchoState {
	channelmeta?: {
		dmEntities?: {
			entities?: Record<
				string,
				{
					count_mess_unread?: number;
					lastSeenMessageId?: string;
					lastSeenTimestamp?: number;
					lastSentTimestamp?: number;
				}
			>;
		};
	};
	direct?: {
		entities?: Record<
			string,
			{
				count_mess_unread?: number;
				last_seen_message?: { id?: string; timestamp_seconds?: number };
				last_sent_message?: { id?: string; timestamp_seconds?: number };
			}
		>;
	};
}

export function resolveLastSeenEventTimestamp(event: { message_id?: string; timestamp_seconds?: number }): number | undefined {
	const { message_id, timestamp_seconds } = event;
	const isExplicitZeroMsg = message_id === '0' || message_id === '';
	return typeof timestamp_seconds === 'number' && (timestamp_seconds > 0 || isExplicitZeroMsg) ? timestamp_seconds : undefined;
}

function normalizeLastSeenMessageId(id: string | undefined): string | undefined {
	if (id === undefined) return undefined;
	return id === '' ? '0' : id;
}

export function isMatchingDmRewindEcho(
	state: DmRewindEchoState,
	event: { channel_id?: string; message_id?: string; timestamp_seconds?: number }
): boolean {
	const channelId = event.channel_id;
	if (!channelId) return false;

	const dmMeta = state.channelmeta?.dmEntities?.entities?.[channelId];
	const directEntity = state.direct?.entities?.[channelId];

	const unreadCount = Math.max(dmMeta?.count_mess_unread ?? 0, directEntity?.count_mess_unread ?? 0);
	if (unreadCount <= 0) return false;

	const lastSentTs = Math.max(Number(dmMeta?.lastSentTimestamp ?? 0) || 0, Number(directEntity?.last_sent_message?.timestamp_seconds ?? 0) || 0);
	if (lastSentTs <= 0) return false;

	const lastSeenTs = dmMeta?.lastSeenTimestamp !== undefined ? dmMeta.lastSeenTimestamp : directEntity?.last_seen_message?.timestamp_seconds;
	if (lastSeenTs === undefined || !(Math.floor(lastSeenTs) < Math.floor(lastSentTs))) return false;

	const currentSeenMsgId = normalizeLastSeenMessageId(dmMeta?.lastSeenMessageId ?? directEntity?.last_seen_message?.id);
	const eventMsgId = normalizeLastSeenMessageId(event.message_id);
	if (currentSeenMsgId === undefined || eventMsgId === undefined || currentSeenMsgId !== eventMsgId) {
		return false;
	}

	const eventTs = resolveLastSeenEventTimestamp(event);
	return eventTs === undefined || Math.floor(eventTs) <= Math.floor(lastSeenTs);
}
