import { ID_MENTION_HERE, TypeMessage, isDMStreamMode, isRealClanId } from '@mezon/utils';
import type { ApiMessageMention, ChannelMessage } from 'mezon-js';
import { safeJSONParse } from 'mezon-js';
import { Subject, asyncScheduler, merge, type Subscription } from 'rxjs';
import { buffer, debounceTime, filter, groupBy, last, map, mergeMap, throttleTime } from 'rxjs/operators';
import { listChannelsByUserActions } from '../channels/channelUser.slice';
import { channelMetaActions } from '../channels/channelmeta.slice';
import { selectMemberByIdAndClanId } from '../clanMembers/clan.members';
import { clansActions, serverClanBadgeDelta } from '../clans/clans.slice';
import { directMetaActions } from '../direct/direct.slice';
import { selectLatestMessageId } from '../messages/messages.slice';
import type { AppDispatch, RootState } from '../store';
import { topicsActions } from '../topicDiscussion/topicDiscussions.slice';

import EventEmitter from 'events';

type ChannelResetEvent = {
	type: 'CHANNEL_RESET';
	clanId: string;
	channelId: string;
	badgeCount?: number;
	timestamp?: number;
	messageId?: string;
	lastSentTimestamp?: number;
	preserveBadge?: boolean;
};

type TopicResetEvent = {
	type: 'TOPIC_RESET';
	clanId: string;
	channelId: string;
	badgeCount?: number;
	timestamp?: number;
	messageId?: string;
	preserveBadge?: boolean;
};

type ChannelIncrementEvent = {
	type: 'CHANNEL_INCREMENT';
	clanId: string;
	channelId: string;
	count: number;
	createdAt: number;
};

type ChannelDecrementEvent = {
	type: 'CHANNEL_DECREMENT';
	clanId: string;
	channelId: string;
	count: number;
};

type DmResetEvent = {
	type: 'DM_RESET';
	channelId: string;
	timestamp?: number;
	messageId?: string;
	unreadCount?: number;
	lastSentTimestamp?: number;
	isMarkUnread?: boolean;
};

type DmIncrementEvent = {
	type: 'DM_INCREMENT';
	channelId: string;
	count: number;
	isMention?: boolean;
};

type ClanSyncEvent = {
	type: 'CLAN_SYNC';
	clanId: string;
};

type ClanServerSyncEvent = {
	type: 'CLAN_SERVER_SYNC';
	clanId: string;
};

type MarkAsReadClanEvent = {
	type: 'MARK_AS_READ_CLAN';
	clanId: string;
	channelIds: string[];
	channelUpdates: Array<{ channelId: string; messageId?: string }>;
};

type MarkAsReadCategoryEvent = {
	type: 'MARK_AS_READ_CATEGORY';
	clanId: string;
	categoryId: string;
	channelIds: string[];
	channelUpdates: Array<{ channelId: string; messageId?: string }>;
};

type MarkAsReadChannelEvent = {
	type: 'MARK_AS_READ_CHANNEL';
	clanId: string;
	channelId: string;
	channelIds: string[];
	channelUpdates: Array<{ channelId: string; messageId?: string }>;
	channels: Array<{ channelId: string; count: number }>;
};

type BadgeEvent =
	| ChannelResetEvent
	| TopicResetEvent
	| ChannelIncrementEvent
	| ChannelDecrementEvent
	| DmResetEvent
	| DmIncrementEvent
	| ClanSyncEvent
	| ClanServerSyncEvent
	| MarkAsReadClanEvent
	| MarkAsReadCategoryEvent
	| MarkAsReadChannelEvent;

const DEDUP_WINDOW = 3000;
const BATCH_INTERVAL = 50;
const MAX_CACHE_SIZE = 500;
type TopicBadge = { clanId: string; parentChannelId: string; count: number; messageId?: string };

export enum EventName {
	INCREASE_BADGE_TOPIC = 'increase_badge_topic'
}

class BadgeService extends EventEmitter {
	private events$ = new Subject<BadgeEvent>();
	private subscription: Subscription | null = null;
	private dispatch: AppDispatch | null = null;
	private getState: (() => RootState) | null = null;
	private processedResets = new Map<string, { messageId: string; timestamp?: number; at: number }>();
	private lastResetAt = new Map<string, number>();
	private processedBadgeMessageIds = new Set<string>();
	private topicBadgesByParent = new Map<string, number>();
	private topicParentMap = new Map<string, TopicBadge>();
	private isInitialized = false;

	init(dispatch: AppDispatch, getState: () => RootState) {
		if (this.isInitialized) {
			this.destroy();
		}
		this.dispatch = dispatch;
		this.getState = getState;
		this.isInitialized = true;
		this.setupPipelines();
	}

	destroy() {
		this.subscription?.unsubscribe();
		this.subscription = null;
		this.processedResets.clear();
		this.lastResetAt.clear();
		this.processedBadgeMessageIds.clear();
		const clearedTopics = this.clearTopicBadges();
		this.isInitialized = false;
		this.dispatch = null;
		this.getState = null;
		this.notifyClearedTopics(clearedTopics);
	}

	onReconnect() {
		this.processedResets.clear();
		this.lastResetAt.clear();
		this.processedBadgeMessageIds.clear();
		this.notifyClearedTopics(this.clearTopicBadges());
	}

	resetChannel(params: {
		clanId: string;
		channelId: string;
		badgeCount?: number;
		timestamp?: number;
		messageId?: string;
		isTopic?: boolean;
		lastSentTimestamp?: number;
		preserveBadge?: boolean;
	}) {
		if (!params.preserveBadge) {
			this.lastResetAt.set(params.channelId, Date.now());
		}
		const { isTopic, ...rest } = params;
		if (isTopic) {
			this.events$.next({ type: 'TOPIC_RESET', ...rest });
		} else {
			this.events$.next({ type: 'CHANNEL_RESET', ...rest });
		}
	}

	incrementChannel(clanId: string, channelId: string, count = 1) {
		if (!channelId || channelId === '0') return;

		this.events$.next({ type: 'CHANNEL_INCREMENT', clanId, channelId, count, createdAt: Date.now() });
	}

	incrementChannelIfMentioned(message: ChannelMessage, currentUserId: string): boolean {
		const state = this.getState?.();
		if (
			!state ||
			isDMStreamMode(message.mode) ||
			!isRealClanId(message.clan_id) ||
			!message.message_id ||
			!message.channel_id ||
			message.channel_id === '0'
		)
			return false;
		if (!this.isMessageMentionOrReply(state, message, currentUserId)) return false;

		if (message.topic_id && message.topic_id !== '0') {
			return this.incrementChannelForTopic(message.clan_id, message.channel_id, message.topic_id, message.message_id);
		}

		const badgeKey = `${message.channel_id}_${message.message_id}`;
		if (this.processedBadgeMessageIds.has(badgeKey)) {
			return false;
		}

		this.processedBadgeMessageIds.add(badgeKey);
		this.cleanupProcessedMessageIds();
		this.incrementChannel(message.clan_id, message.channel_id, 1);
		return true;
	}

	incrementChannelForTopic(clanId: string, parentChannelId: string, topicId: string, messageId?: string) {
		const dispatch = this.dispatch;
		if (!dispatch || !parentChannelId || parentChannelId === '0' || !topicId || topicId === '0') return false;

		if (messageId) {
			const badgeKey = `topic_${topicId}_${messageId}`;
			if (this.processedBadgeMessageIds.has(badgeKey)) {
				return false;
			}
			this.processedBadgeMessageIds.add(badgeKey);
			this.cleanupProcessedMessageIds();
		}

		const current = this.topicBadgesByParent.get(parentChannelId) ?? 0;
		const topicBadge = this.topicParentMap.get(topicId)?.count ?? 0;
		this.topicParentMap.set(topicId, { clanId, parentChannelId, count: topicBadge + 1, messageId });
		this.topicBadgesByParent.set(parentChannelId, current + 1);

		// Keep topic, parent and clan counts in sync before a listener can mark the topic as read.
		dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId: topicId, count: 1 }));
		dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId: parentChannelId, count: 1 }));
		dispatch(listChannelsByUserActions.updateChannelBadgeCount({ channelId: parentChannelId, count: 1 }));
		dispatch(clansActions.updateClanBadgeCount({ clanId, count: 1 }));
		this.emit(EventName.INCREASE_BADGE_TOPIC, { topicId, count: 1, channelId: parentChannelId });
		return true;
	}

	incrementChannelFromNotification(clanId: string, channelId: string, messageId?: string) {
		if (!channelId || channelId === '0') return;

		const badgeKey = messageId && messageId !== '0' ? `${channelId}_${messageId}` : '';
		if (!badgeKey || this.processedBadgeMessageIds.has(badgeKey)) {
			return;
		}
		if (badgeKey) {
			this.processedBadgeMessageIds.add(badgeKey);
			this.cleanupProcessedMessageIds();
		}
		this.incrementChannel(clanId, channelId, 1);
	}

	incrementChannelFromNotificationForTopic(clanId: string, parentChannelId: string, topicId: string, messageId?: string) {
		if (!messageId || messageId === '0') return;
		this.incrementChannelForTopic(clanId, parentChannelId, topicId, messageId);
	}

	decrementChannel(clanId: string, channelId: string, count = 1) {
		this.events$.next({ type: 'CHANNEL_DECREMENT', clanId, channelId, count });
	}

	resetDm(channelId: string, timestamp?: number, messageId?: string, unreadCount?: number, lastSentTimestamp?: number, isMarkUnread?: boolean) {
		this.events$.next({ type: 'DM_RESET', channelId, timestamp, messageId, unreadCount, lastSentTimestamp, isMarkUnread });
	}

	incrementDm(channelId: string, count = 1, isMention = false) {
		this.events$.next({ type: 'DM_INCREMENT', channelId, count, isMention });
	}

	markAsReadClan(clanId: string, channelIds: string[], channelUpdates: Array<{ channelId: string; messageId?: string }>) {
		const now = Date.now();
		for (const id of channelIds) this.lastResetAt.set(id, now);
		this.events$.next({ type: 'MARK_AS_READ_CLAN', clanId, channelIds, channelUpdates });
	}

	markAsReadCategory(clanId: string, categoryId: string, channelIds: string[], channelUpdates: Array<{ channelId: string; messageId?: string }>) {
		const now = Date.now();
		for (const id of channelIds) this.lastResetAt.set(id, now);
		this.events$.next({ type: 'MARK_AS_READ_CATEGORY', clanId, categoryId, channelIds, channelUpdates });
	}

	markAsReadChannel(
		clanId: string,
		channelId: string,
		channelIds: string[],
		channelUpdates: Array<{ channelId: string; messageId?: string }>,
		channels: Array<{ channelId: string; count: number }>
	) {
		const now = Date.now();
		for (const id of channelIds) this.lastResetAt.set(id, now);
		this.events$.next({ type: 'MARK_AS_READ_CHANNEL', clanId, channelId, channelIds, channelUpdates, channels });
	}

	syncClanBadge(clanId: string) {
		this.events$.next({ type: 'CLAN_SYNC', clanId });
	}

	wasResetRecently(channelId: string, withinMs: number): boolean {
		const resetAt = this.lastResetAt.get(channelId);
		return resetAt !== undefined && Date.now() - resetAt < withinMs;
	}

	syncClanFromServer(clanId: string) {
		if (!isRealClanId(clanId)) return;
		this.events$.next({ type: 'CLAN_SERVER_SYNC', clanId });
	}

	handleMessageDeleted(message: ChannelMessage, userId: string) {
		if (!message || message?.code !== TypeMessage.ChatRemove || message.sender_id === userId) {
			return;
		}
		const state = this.getState?.();
		if (!state) return;

		const messageTimestamp =
			message.update_time_seconds && message.update_time_seconds > 0 ? message.update_time_seconds : message.create_time_seconds || 0;

		if (isDMStreamMode(message.mode) || !isRealClanId(message.clan_id)) {
			this.handleDmMessageDeleted(state, message, messageTimestamp);
		} else {
			this.handleChannelMessageDeleted(state, message, messageTimestamp, userId);
		}
	}

	private setupPipelines() {
		const channelResets$ = this.events$.pipe(
			filter((e): e is ChannelResetEvent => e.type === 'CHANNEL_RESET'),
			filter((e) => !this.isDuplicateReset(e))
		);

		const topicResets$ = this.events$.pipe(filter((e): e is TopicResetEvent => e.type === 'TOPIC_RESET'));

		const channelIncrementEvents$ = this.events$.pipe(filter((e): e is ChannelIncrementEvent => e.type === 'CHANNEL_INCREMENT'));
		const channelIncrements$ = channelIncrementEvents$.pipe(
			buffer(channelIncrementEvents$.pipe(throttleTime(BATCH_INTERVAL, asyncScheduler, { leading: false, trailing: true }))),
			filter((batch) => batch.length > 0),
			map((batch) => this.aggregateIncrements(batch))
		);

		const channelDecrements$ = this.events$.pipe(filter((e): e is ChannelDecrementEvent => e.type === 'CHANNEL_DECREMENT'));

		const dmResets$ = this.events$.pipe(filter((e): e is DmResetEvent => e.type === 'DM_RESET'));

		const dmIncrements$ = this.events$.pipe(filter((e): e is DmIncrementEvent => e.type === 'DM_INCREMENT'));

		const clanSyncEvents$ = this.events$.pipe(filter((e): e is ClanSyncEvent => e.type === 'CLAN_SYNC'));
		const clanSyncs$ = clanSyncEvents$.pipe(
			buffer(clanSyncEvents$.pipe(throttleTime(500, asyncScheduler, { leading: false, trailing: true }))),
			mergeMap((batch) => new Set(batch.map((e) => e.clanId)))
		);

		const clanServerSyncs$ = this.events$.pipe(
			filter((e): e is ClanServerSyncEvent => e.type === 'CLAN_SERVER_SYNC'),
			groupBy((e) => e.clanId, { duration: (group$) => group$.pipe(debounceTime(1000)) }),
			mergeMap((group$) => group$.pipe(last()))
		);

		const markAsReadEvents$ = this.events$.pipe(
			filter(
				(e): e is MarkAsReadClanEvent | MarkAsReadCategoryEvent | MarkAsReadChannelEvent =>
					e.type === 'MARK_AS_READ_CLAN' || e.type === 'MARK_AS_READ_CATEGORY' || e.type === 'MARK_AS_READ_CHANNEL'
			)
		);

		this.subscription = merge(
			channelResets$.pipe(map((e) => () => this.executeChannelReset(e))),
			topicResets$.pipe(map((e) => () => this.executeTopicReset(e))),
			channelIncrements$.pipe(map((aggregated) => () => this.executeChannelIncrements(aggregated))),
			channelDecrements$.pipe(map((e) => () => this.executeChannelDecrement(e))),
			dmResets$.pipe(map((e) => () => this.executeDmReset(e))),
			dmIncrements$.pipe(map((e) => () => this.executeDmIncrement(e))),
			clanSyncs$.pipe(map((clanId) => () => this.executeClanSync(clanId))),
			clanServerSyncs$.pipe(map((e) => () => this.executeClanServerSync(e.clanId))),
			markAsReadEvents$.pipe(map((e) => () => this.executeMarkAsRead(e)))
		).subscribe((execute) => {
			try {
				execute();
			} catch (error) {
				console.error('[BadgeService] Error processing event:', error);
			}
		});
	}

	private executeChannelReset(event: ChannelResetEvent) {
		const dispatch = this.dispatch;
		const state = this.getState?.();
		if (!dispatch || !state) return;

		const { clanId, channelId, messageId, timestamp } = event;
		const now = timestamp !== undefined ? timestamp : Date.now() / 1000;

		if (!event.preserveBadge) {
			const currentChannelBadge = this.getChannelBadgeCount(state, clanId, channelId);
			const currentClanBadge = state.clans?.clanUnreadStates?.entities?.[clanId]?.badge ?? 0;
			const topicBadgeCount = this.topicBadgesByParent.get(channelId) ?? 0;

			if (topicBadgeCount > 0) {
				const ownBadge = Math.max(0, currentChannelBadge - topicBadgeCount);
				if (ownBadge > 0) {
					dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId, count: -ownBadge }));
					dispatch(listChannelsByUserActions.updateChannelBadgeCount({ channelId, count: -ownBadge }));
					if (currentClanBadge > 0) {
						const actualDecrement = Math.min(ownBadge, currentClanBadge);
						dispatch(clansActions.updateClanBadgeCount({ clanId, count: -actualDecrement }));
					}
				}
			} else {
				const effectiveBadgeCount = currentChannelBadge || event.badgeCount || 0;

				dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId, count: 0, isReset: true }));
				dispatch(listChannelsByUserActions.resetBadgeCount({ channelId }));

				if (effectiveBadgeCount > 0 && currentClanBadge > 0) {
					const actualDecrement = Math.min(effectiveBadgeCount, currentClanBadge);
					const isFullReset = actualDecrement >= currentClanBadge;
					dispatch(clansActions.updateClanBadgeCount({ clanId, count: -actualDecrement, isReset: isFullReset }));
				}
			}
		}

		dispatch(
			channelMetaActions.setChannelLastSeenTimestamp({
				channelId,
				timestamp: now,
				messageId,
				clanId,
				lastSentTimestamp: event.lastSentTimestamp
			})
		);
		dispatch(listChannelsByUserActions.updateLastSeenTime({ channelId, timestamp: now }));
		const effectiveLastSent = Math.max(state.channelmeta?.entities?.[channelId]?.lastSentTimestamp ?? 0, event.lastSentTimestamp ?? 0);
		if (effectiveLastSent > Math.floor(now) && isRealClanId(clanId)) {
			dispatch(clansActions.setHasUnreadMessage({ clanId, hasUnread: true }));
		}
		this.markResetProcessed(channelId, messageId, now);
	}

	private executeTopicReset(event: TopicResetEvent) {
		const dispatch = this.dispatch;
		const state = this.getState?.();
		if (!dispatch || !state) return;

		const { clanId, channelId: topicId, messageId, timestamp } = event;
		const now = timestamp !== undefined ? timestamp : Date.now() / 1000;

		const topicParent = this.topicParentMap.get(topicId);
		if (!event.preserveBadge && topicParent) {
			this.clearTopicBadges(([id]) => id === topicId);
			const { clanId: parentClanId, parentChannelId } = topicParent;
			const decrement = topicParent.count;
			dispatch(channelMetaActions.updateChannelBadgeCount({ clanId: parentClanId, channelId: topicId, count: -decrement }));
			dispatch(channelMetaActions.updateChannelBadgeCount({ clanId: parentClanId, channelId: parentChannelId, count: -decrement }));
			dispatch(listChannelsByUserActions.updateChannelBadgeCount({ channelId: parentChannelId, count: -decrement }));
			dispatch(clansActions.updateClanBadgeCount({ clanId: parentClanId, count: -decrement, isReset: false }));
		}

		dispatch(topicsActions.markTopicRead({ topicId }));
		dispatch(channelMetaActions.setChannelLastSeenTimestamp({ channelId: topicId, timestamp: now, messageId, clanId }));
		dispatch(listChannelsByUserActions.updateLastSeenTime({ channelId: topicId, timestamp: now }));
		this.markResetProcessed(topicId, messageId, now);
		if (!event.preserveBadge && topicParent) this.notifyClearedTopics([[topicId, topicParent]]);
	}

	private executeChannelIncrements(aggregated: Map<string, { clanId: string; channelId: string; totalCount: number }>) {
		const dispatch = this.dispatch;
		if (!dispatch) return;

		for (const [, { clanId, channelId, totalCount }] of aggregated) {
			if (totalCount <= 0) continue;
			dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId, count: totalCount }));
			dispatch(listChannelsByUserActions.updateChannelBadgeCount({ channelId, count: totalCount }));
			if (isRealClanId(clanId)) {
				dispatch(clansActions.updateClanBadgeCount({ clanId, count: totalCount }));
			}
		}
	}

	private executeChannelDecrement(event: ChannelDecrementEvent) {
		const dispatch = this.dispatch;
		const state = this.getState?.();
		if (!dispatch || !state) return;

		const { clanId, channelId, count } = event;
		const currentClanBadge = isRealClanId(clanId) ? (state.clans?.clanUnreadStates?.entities?.[clanId]?.badge ?? 0) : 0;

		dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId, count: -count }));
		dispatch(listChannelsByUserActions.updateChannelBadgeCount({ channelId, count: -count }));
		if (isRealClanId(clanId) && currentClanBadge > 0) {
			dispatch(clansActions.updateClanBadgeCount({ clanId, count: -count }));
		}
	}

	private executeDmReset(event: DmResetEvent) {
		const dispatch = this.dispatch;
		const state = this.getState?.();
		if (!dispatch || !state) return;

		const { channelId, timestamp } = event;
		const now = timestamp !== undefined ? timestamp : Date.now() / 1000;

		dispatch(listChannelsByUserActions.resetBadgeCount({ channelId }));
		const latestMessageId = selectLatestMessageId(state, channelId);
		const effectiveMessageId = event.messageId !== undefined ? event.messageId : latestMessageId;
		dispatch(
			channelMetaActions.setDirectLastSeenTimestamp({
				channelId,
				timestamp: now,
				messageId: effectiveMessageId,
				unreadCount: event.unreadCount,
				lastSentTimestamp: event.lastSentTimestamp,
				isMarkUnread: event.isMarkUnread
			})
		);
		if (effectiveMessageId !== undefined) {
			dispatch(
				directMetaActions.setDirectLastSeenMessage({
					channelId,
					messageId: effectiveMessageId,
					timestamp: now,
					unreadCount: event.unreadCount,
					lastSentTimestamp: event.lastSentTimestamp ?? state.channelmeta?.dmEntities?.entities?.[channelId]?.lastSentTimestamp,
					isMarkUnread: event.isMarkUnread
				})
			);
		}
	}

	private executeDmIncrement(event: DmIncrementEvent) {
		const dispatch = this.dispatch;
		if (!dispatch) return;
		dispatch(directMetaActions.setCountMessUnread({ channelId: event.channelId, count: event.count, isMention: event.isMention }));
		dispatch(channelMetaActions.updateChannelBadgeCount({ clanId: '0', channelId: event.channelId, count: event.count }));
		dispatch(channelMetaActions.setDirectLastSentTimestamp({ channelId: event.channelId, timestamp: Date.now() / 1000 }));
	}

	private executeMarkAsRead(event: MarkAsReadClanEvent | MarkAsReadCategoryEvent | MarkAsReadChannelEvent) {
		const dispatch = this.dispatch;
		if (!dispatch) return;

		const channelIds = new Set(event.channelIds);
		if (event.type === 'MARK_AS_READ_CHANNEL') channelIds.add(event.channelId);
		const clearedTopics = this.clearTopicBadges(
			([, topic]) => topic.clanId === event.clanId && (event.type === 'MARK_AS_READ_CLAN' || channelIds.has(topic.parentChannelId))
		);
		for (const [, topic] of clearedTopics) channelIds.add(topic.parentChannelId);
		const badgeTotal = this.sumChannelBadges(event.clanId, [...channelIds]);
		const topicUpdates = clearedTopics.map(([topicId, topic]) => ({ channelId: topicId, messageId: topic.messageId }));
		for (const [topicId] of clearedTopics) {
			channelIds.add(topicId);
			this.lastResetAt.set(topicId, Date.now());
		}

		for (const id of channelIds) {
			dispatch(channelMetaActions.setChannelManuallyUnread({ channelId: id, messageId: null }));
		}
		dispatch(channelMetaActions.setChannelsLastSeenTimestamp([...event.channelUpdates, ...topicUpdates]));
		dispatch(channelMetaActions.resetChannelsCount({ channelIds: [...channelIds] }));
		dispatch(listChannelsByUserActions.markAsReadChannel([...channelIds]));

		switch (event.type) {
			case 'MARK_AS_READ_CLAN':
				dispatch(clansActions.updateClanBadgeCount({ clanId: event.clanId, count: 0, isReset: true }));
				break;

			case 'MARK_AS_READ_CHANNEL':
			case 'MARK_AS_READ_CATEGORY': {
				if (badgeTotal > 0) {
					const currentClanBadge = this.getState?.()?.clans?.clanUnreadStates?.entities?.[event.clanId]?.badge ?? 0;
					const decrement = Math.min(badgeTotal, currentClanBadge);
					dispatch(clansActions.updateClanBadgeCount({ clanId: event.clanId, count: -decrement, isReset: decrement >= currentClanBadge }));
				}

				break;
			}
		}
		if (event.type === 'MARK_AS_READ_CHANNEL') {
			dispatch(clansActions.updateHasUnreadBasedOnChannels({ clanId: event.clanId }));
		}
		this.notifyClearedTopics(clearedTopics);
	}

	private clearTopicBadges(matches: (entry: [string, TopicBadge]) => boolean = () => true) {
		const clearedTopics = [...this.topicParentMap.entries()].filter(matches);
		for (const [topicId, topic] of clearedTopics) {
			this.topicParentMap.delete(topicId);
			const remaining = (this.topicBadgesByParent.get(topic.parentChannelId) ?? 0) - topic.count;
			if (remaining > 0) {
				this.topicBadgesByParent.set(topic.parentChannelId, remaining);
			} else {
				this.topicBadgesByParent.delete(topic.parentChannelId);
			}
		}
		return clearedTopics;
	}

	private notifyClearedTopics(topics: Array<[string, TopicBadge]>) {
		for (const [topicId, topic] of topics) {
			this.emit(EventName.INCREASE_BADGE_TOPIC, { topicId, count: -topic.count, channelId: topic.parentChannelId });
		}
	}

	private executeClanSync(clanId: string) {
		const state = this.getState?.();
		const dispatch = this.dispatch;
		if (!state || !dispatch) return;

		const channelEntities = state.channelmeta?.entities;
		const channelsIdsInClan = state.channels?.byClans?.[clanId]?.entities.ids;

		if (!channelEntities || !channelsIdsInClan?.length) return;

		const totalChannelBadge = channelsIdsInClan.reduce((sum, channelId) => {
			const ch = channelEntities[channelId];
			if (!ch) return sum;
			return sum + (ch.count_mess_unread ?? 0);
		}, 0);
		const currentClanBadge = state.clans?.clanUnreadStates?.entities?.[clanId]?.badge ?? 0;

		if (totalChannelBadge !== currentClanBadge) {
			dispatch(clansActions.setClanBadgeCount({ clanId, badgeCount: totalChannelBadge }));
		}
	}

	private executeClanServerSync(clanId: string) {
		const dispatch = this.dispatch;
		if (!dispatch || !isRealClanId(clanId)) return;
		void dispatch(clansActions.syncClanBadgeFromServer({ clanId }))
			.unwrap()
			.then((server) => this.applyServerClanBadge(clanId, server))
			.catch(() => undefined);
	}

	private applyServerClanBadge(clanId: string, server: number | null) {
		const dispatch = this.dispatch;
		const state = this.getState?.();
		if (!dispatch || !state) return;
		const current = state.clans?.clanUnreadStates?.entities?.[clanId]?.badge ?? 0;
		const delta = serverClanBadgeDelta(server, current, this.localClanBadge(state, clanId));
		if (delta < 0) {
			dispatch(clansActions.updateClanBadgeCount({ clanId, count: delta }));
		}
	}

	private localClanBadge(state: RootState, clanId: string): number {
		const entities = state.channelmeta?.entities ?? {};
		let total = 0;
		for (const id in entities) {
			const entity = entities[id];
			if (entity?.clanId === clanId) total += entity.count_mess_unread ?? 0;
		}
		return Math.max(0, total - this.getAllTopicNotiClan(clanId));
	}

	private isDuplicateReset(event: ChannelResetEvent): boolean {
		const state = this.getState?.();
		if (!state) return false;

		const currentBadge = this.getChannelBadgeCount(state, event.clanId, event.channelId);

		if (currentBadge > 0) return false;

		const last = this.processedResets.get(event.channelId);
		if (!last || Date.now() - last.at >= DEDUP_WINDOW) return false;

		const msgId = event.messageId ?? '';
		const eventTs = event.timestamp !== undefined ? Math.floor(event.timestamp) : undefined;
		if (last.messageId !== msgId) return false;
		if (eventTs !== undefined && last.timestamp !== eventTs) return false;

		const ch = state.channelmeta?.entities?.[event.channelId];
		if (ch) {
			if (eventTs !== undefined && ch.lastSeenTimestamp !== eventTs) return false;
			if (event.messageId !== undefined && ch.lastSeenMessageId !== event.messageId) return false;
		}

		return true;
	}

	private markResetProcessed(channelId: string, messageId?: string, timestamp?: number) {
		this.processedResets.set(channelId, {
			messageId: messageId ?? '',
			timestamp: timestamp !== undefined ? Math.floor(timestamp) : undefined,
			at: Date.now()
		});

		if (this.processedResets.size > MAX_CACHE_SIZE) {
			const entries = Array.from(this.processedResets.entries());
			entries.sort((a, b) => a[1].at - b[1].at);
			const toRemove = entries.slice(0, entries.length - MAX_CACHE_SIZE / 2);
			for (const [k] of toRemove) {
				this.processedResets.delete(k);
			}
		}
	}

	private cleanupProcessedMessageIds() {
		if (this.processedBadgeMessageIds.size > MAX_CACHE_SIZE) {
			const iterator = this.processedBadgeMessageIds.values();
			const removeCount = this.processedBadgeMessageIds.size - MAX_CACHE_SIZE / 2;
			for (let i = 0; i < removeCount; i++) {
				const val = iterator.next().value;
				if (val) this.processedBadgeMessageIds.delete(val);
			}
		}
	}

	private aggregateIncrements(batch: ChannelIncrementEvent[]): Map<string, { clanId: string; channelId: string; totalCount: number }> {
		const aggregated = new Map<string, { clanId: string; channelId: string; totalCount: number }>();
		for (const event of batch) {
			const resetTime = this.lastResetAt.get(event.channelId);
			if (resetTime && event.createdAt < resetTime) {
				continue;
			}
			const key = `${event.clanId}-${event.channelId}`;
			const existing = aggregated.get(key);
			if (existing) {
				existing.totalCount += event.count;
			} else {
				aggregated.set(key, { clanId: event.clanId, channelId: event.channelId, totalCount: event.count });
			}
		}
		return aggregated;
	}

	private getChannelBadgeCount(state: RootState, clanId: string, channelId: string): number {
		return state?.channelmeta?.entities?.[channelId]?.count_mess_unread ?? 0;
	}

	private sumChannelBadges(clanId: string, channelIds: string[]): number {
		const state = this.getState?.();
		if (!state) return 0;
		const channelEntities = state.channelmeta.entities;
		if (!channelEntities) return 0;
		return channelIds.reduce((sum, id) => {
			const entity = channelEntities[id];
			return sum + (entity?.count_mess_unread ?? 0);
		}, 0);
	}

	private handleDmMessageDeleted(state: RootState, message: ChannelMessage, messageTimestamp: number) {
		const dmMeta = state.direct?.entities?.[message.channel_id];
		const lastSeenTimestamp = Number(dmMeta?.last_seen_message?.timestamp_seconds ?? Number.NaN);
		if (
			dmMeta &&
			!Number.isNaN(lastSeenTimestamp) &&
			messageTimestamp > lastSeenTimestamp &&
			dmMeta.count_mess_unread !== undefined &&
			dmMeta.count_mess_unread > 0
		) {
			this.dispatch?.(directMetaActions.setCountMessUnread({ channelId: message.channel_id, count: -1 }));
		}
	}

	private handleChannelMessageDeleted(state: RootState, message: ChannelMessage, messageTimestamp: number, userId: string) {
		const channelMeta = state.channelmeta?.entities?.[message.channel_id];
		const clanId = message.clan_id || '';
		const lastSeenTimestamp = channelMeta?.lastSeenTimestamp;

		const shouldDecrease =
			lastSeenTimestamp &&
			messageTimestamp > lastSeenTimestamp &&
			(channelMeta.count_mess_unread || 0) > 0 &&
			this.isMessageMentionOrReply(state, message, userId);

		if (shouldDecrease && (channelMeta?.count_mess_unread || 0) > 0) {
			this.decrementChannel(clanId, message.channel_id, 1);
		}
	}

	private isMessageMentionOrReply(state: RootState, msg: ChannelMessage, currentUserId: string): boolean {
		const currentClanUser = selectMemberByIdAndClanId(state, msg.clan_id ?? '', currentUserId);

		let mentions: ApiMessageMention[] | undefined;
		if (Array.isArray(msg?.mentions)) {
			mentions = msg.mentions as unknown as ApiMessageMention[];
		} else if (typeof msg?.mentions === 'string') {
			mentions = safeJSONParse(msg.mentions) as ApiMessageMention[] | undefined;
		}

		const includesHere = mentions?.some((m) => m?.user_id === ID_MENTION_HERE) ?? false;
		const includesUser = mentions?.some((mention) => mention?.user_id === currentUserId) ?? false;
		const includesRole = mentions?.some((item) => (currentClanUser?.role_id as string | undefined)?.includes(item?.role_id as string)) ?? false;

		const isReply = msg.references?.some((ref) => ref.message_sender_id === currentUserId) ?? false;
		return includesHere || includesUser || includesRole || isReply;
	}

	public getTopicBadge(topicId: string) {
		return this.topicParentMap.get(topicId)?.count || 0;
	}
	public getAllTopicNotiClan(clanId: string) {
		let total = 0;

		for (const value of this.topicParentMap.values()) {
			if (value.clanId === clanId) {
				total += value.count;
			}
		}
		return total;
	}

	public getTopicInChannel(channelId: string) {
		if (!this.topicParentMap) return null;

		let totalCount = 0;
		let firstTopicId: string | null = null;

		for (const [key, value] of this.topicParentMap.entries()) {
			if (value.parentChannelId === channelId) {
				if (firstTopicId === null) firstTopicId = key;
				totalCount += value.count;
			}
		}

		if (firstTopicId === null) return null;

		return {
			topicId: firstTopicId,
			totalCount
		};
	}
}

export const badgeService = new BadgeService();
