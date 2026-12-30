import { isDMStreamMode, isRealClanId } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';

export interface MarkUnreadMessageLike {
	id?: string;
	channel_id?: string;
	clan_id?: string;
	mode?: number;
	isSending?: boolean;
	create_time_seconds?: number;
}

export interface ComputeMarkUnreadParams {
	message?: MarkUnreadMessageLike | null;
	isTopic: boolean;
	activeMode?: number;
	isClanView: boolean;
	currentChannelType?: number;
	ids: readonly string[];
	entities: Record<string, MarkUnreadMessageLike | undefined>;
	existingMetaLastSentTs: number;
	hasMoreTop: boolean;
}

export interface MarkUnreadPayload {
	channelId: string;
	clanId: string;
	mode: number;
	isDM: boolean;
	messageId: string;
	seenMessageId: string;
	seenTimestamp: number;
	unreadCount: number;
	lastSentTimestamp: number;
}

export function resolveMarkUnreadMode(params: {
	message?: Pick<MarkUnreadMessageLike, 'clan_id' | 'mode'> | null;
	activeMode?: number;
	isClanView: boolean;
	currentChannelType?: number;
}): { effectiveMode: number; isDM: boolean; rawClanId: string } {
	const { message, activeMode, isClanView, currentChannelType } = params;
	const rawClanId = message?.clan_id || '0';
	const effectiveMode =
		message?.mode ||
		activeMode ||
		(isClanView
			? currentChannelType === ChannelType.CHANNEL_TYPE_THREAD
				? ChannelStreamMode.STREAM_MODE_THREAD
				: ChannelStreamMode.STREAM_MODE_CHANNEL
			: ChannelStreamMode.STREAM_MODE_DM);
	const isDM = isDMStreamMode(effectiveMode) || !isRealClanId(rawClanId);
	return { effectiveMode, isDM, rawClanId };
}

export function computeMarkUnreadPayload(params: ComputeMarkUnreadParams): MarkUnreadPayload | null {
	const { message, isTopic, activeMode, isClanView, currentChannelType, ids, entities, existingMetaLastSentTs, hasMoreTop } = params;
	if (isTopic || !message?.channel_id || !message?.id || message?.isSending) {
		return null;
	}

	const channelId = message.channel_id;
	const { effectiveMode, isDM, rawClanId } = resolveMarkUnreadMode({
		message,
		activeMode,
		isClanView,
		currentChannelType
	});
	const pos = ids.indexOf(message.id);

	let latestMsgTs = 0;
	for (let i = ids.length - 1; i >= 0; i--) {
		const candidate = entities[ids[i]];
		if (candidate && !candidate.isSending) {
			latestMsgTs = candidate.create_time_seconds ?? 0;
			break;
		}
	}
	const latestTs = Math.max(latestMsgTs, existingMetaLastSentTs, message.create_time_seconds ?? 0);

	let priorMessage: MarkUnreadMessageLike | undefined;
	if (pos > 0) {
		for (let i = pos - 1; i >= 0; i--) {
			const candidate = entities[ids[i]];
			if (candidate && !candidate.isSending) {
				priorMessage = candidate;
				break;
			}
		}
	}

	let seenMessageId: string;
	let rawSeenTs: number;
	if (priorMessage && priorMessage.id) {
		seenMessageId = priorMessage.id;
		rawSeenTs = priorMessage.create_time_seconds ?? 0;
	} else {
		seenMessageId = '0';
		if (hasMoreTop) {
			try {
				const seq = BigInt(message.id) >> BigInt(22);
				if (seq > BigInt(1)) {
					seenMessageId = ((seq - BigInt(1)) << BigInt(22)).toString();
				}
			} catch {
				seenMessageId = '0';
			}
		}
		rawSeenTs = (message.create_time_seconds ?? latestTs) - 1;
	}

	const seenTimestamp = Math.max(0, latestTs > 0 ? Math.min(rawSeenTs, latestTs - 1) : rawSeenTs);
	const tailIds = pos >= 0 ? ids.slice(pos) : [];
	const unreadCount = Math.max(
		1,
		tailIds.filter((id) => {
			const entity = entities[id];
			return entity ? !entity.isSending : true;
		}).length
	);

	return {
		channelId,
		clanId: isDM ? '0' : rawClanId,
		mode: effectiveMode,
		isDM,
		messageId: message.id,
		seenMessageId,
		seenTimestamp,
		unreadCount,
		lastSentTimestamp: latestTs
	};
}
