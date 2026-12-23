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

export interface ChannelRewindEchoState {
	channelmeta?: {
		entities?: Record<
			string,
			{
				lastSeenMessageId?: string;
				lastSeenTimestamp?: number;
				lastSentTimestamp?: number;
			}
		>;
		manuallyUnreadChannelIds?: Record<string, string>;
		manualUnreadMarkerIds?: Record<string, string>;
	};
}

export interface LastSeenUpdatedEventLike {
	clan_id?: string;
	channel_id?: string;
	message_id?: string;
	timestamp_seconds?: number;
}

export interface ApplyLastSeenUpdatedDeps {
	state: DmRewindEchoState & ChannelRewindEchoState;
	event: LastSeenUpdatedEventLike;
	isDM: boolean;
	getChannelBadgeCount: (channelId: string) => number;
	needsClanServerSync: (clanId: string, channelId: string, channelBadge: number) => boolean;
	isChannelViewing?: (channelId: string) => boolean;
	clearManuallyUnread: (channelId: string) => void;
	resetChannel: (params: { clanId: string; channelId: string; badgeCount?: number; timestamp?: number; messageId?: string }) => void;
	syncClanFromServer: (clanId: string) => void;
	resetDm: (channelId: string, timestamp?: number, messageId?: string) => void;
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

export function isMatchingChannelRewindEcho(
	state: ChannelRewindEchoState,
	event: { channel_id?: string; message_id?: string; timestamp_seconds?: number }
): boolean {
	const channelId = event.channel_id;
	if (!channelId || (!state.channelmeta?.manuallyUnreadChannelIds?.[channelId] && !state.channelmeta?.manualUnreadMarkerIds?.[channelId])) {
		return false;
	}

	const channelMeta = state.channelmeta.entities?.[channelId];
	if (!channelMeta) return false;

	const lastSentTs = Number(channelMeta.lastSentTimestamp ?? 0) || 0;
	if (lastSentTs <= 0) return false;

	const lastSeenTs = channelMeta.lastSeenTimestamp;
	if (lastSeenTs === undefined || !(Math.floor(lastSeenTs) < Math.floor(lastSentTs))) {
		return false;
	}

	const currentSeenMsgId = normalizeLastSeenMessageId(channelMeta.lastSeenMessageId);
	const eventMsgId = normalizeLastSeenMessageId(event.message_id);
	if (currentSeenMsgId === undefined || eventMsgId === undefined || currentSeenMsgId !== eventMsgId) {
		return false;
	}

	const eventTs = resolveLastSeenEventTimestamp(event);
	return eventTs === undefined || Math.floor(eventTs) <= Math.floor(lastSeenTs);
}

export function applyLastSeenUpdatedEvent(deps: ApplyLastSeenUpdatedDeps): void {
	const {
		state,
		event,
		isDM,
		getChannelBadgeCount,
		needsClanServerSync,
		isChannelViewing,
		clearManuallyUnread,
		resetChannel,
		syncClanFromServer,
		resetDm
	} = deps;
	const channelId = event.channel_id;
	if (!channelId) return;

	const shouldClearManualUnread = (id: string) =>
		Boolean(state.channelmeta?.manuallyUnreadChannelIds?.[id]) ||
		(Boolean(state.channelmeta?.manualUnreadMarkerIds?.[id]) && !(isChannelViewing?.(id) ?? false));

	const clanId = event.clan_id ?? '';
	const messageId = event.message_id;
	const eventTimestamp = resolveLastSeenEventTimestamp(event);

	if (!isDM) {
		if (isMatchingChannelRewindEcho(state, event)) {
			return;
		}
		if (shouldClearManualUnread(channelId)) {
			clearManuallyUnread(channelId);
		}
		const channelBadge = getChannelBadgeCount(channelId);
		const needsServerSync = needsClanServerSync(clanId, channelId, channelBadge);
		resetChannel({
			clanId,
			channelId,
			badgeCount: channelBadge,
			timestamp: eventTimestamp,
			messageId
		});
		if (needsServerSync) {
			syncClanFromServer(clanId);
		}
		return;
	}

	if (!isMatchingDmRewindEcho(state, event)) {
		if (shouldClearManualUnread(channelId)) {
			clearManuallyUnread(channelId);
		}
		resetDm(channelId, eventTimestamp, messageId);
	}
}
