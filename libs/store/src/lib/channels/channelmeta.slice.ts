import type { LoadingStatus } from '@mezon/utils';
import { isDmOrGroupChannelType, isRealClanId, normalizeClanId } from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type { ApiChannelDescription, ApiChannelMessageHeader, ChannelMessage } from 'mezon-js';
import { ChannelType } from 'mezon-js';
import { selectAllAccount } from '../account/account.slice';
export const CHANNELMETA_FEATURE_KEY = 'channelmeta';

export const enableMute = 0;

export interface ChannelMetaEntity {
	id: string; // Primary ID
	lastSeenTimestamp: number;
	lastSentTimestamp: number;
	clanId: string;
	isMute: boolean;
	senderId: string;
	lastSeenMessageId?: string;
	count_mess_unread?: number;
	last_sent_message?: ApiChannelMessageHeader;
}

function extractChannelMeta(channel: ApiChannelDescription & { id?: string }, clanId: string): ChannelMetaEntity {
	return {
		id: channel.id || channel.channel_id || '0',
		lastSeenTimestamp:
			Number.isNaN(channel.last_seen_message?.timestamp_seconds) || !channel.last_seen_message?.timestamp_seconds
				? 0
				: channel.last_seen_message?.timestamp_seconds,
		lastSentTimestamp:
			Number.isNaN(channel.last_sent_message?.timestamp_seconds) || !channel.last_sent_message?.timestamp_seconds
				? 0
				: channel.last_sent_message?.timestamp_seconds,
		clanId: isDmOrGroupChannelType(channel.type) ? '0' : normalizeClanId(clanId || channel.clan_id),
		isMute: channel.is_mute ?? false,
		senderId: channel.last_sent_message?.sender_id ?? '0',
		count_mess_unread: channel?.count_mess_unread ?? 0,
		last_sent_message: channel?.last_sent_message
	};
}

const mapMessageToConversation = (message: ChannelMessage): ApiChannelMessageHeader => {
	return {
		...message,
		timestamp_seconds: message?.create_time_seconds
	};
};

export interface ChannelMetaState extends EntityState<ChannelMetaEntity, string> {
	loadingStatus: LoadingStatus;
	error?: string | null;
	lastSentChannelId?: string;
	dmEntities: EntityState<ChannelMetaEntity, string>;
	manuallyUnreadChannelIds?: Record<string, string>;
	manualUnreadMarkerIds?: Record<string, string>;
}

const channelMetaAdapter = createEntityAdapter({
	selectId: (channel: ChannelMetaEntity) => channel.id
});
const dmMetaAdapter = createEntityAdapter<ChannelMetaEntity>({
	sortComparer: (a, b) => (b.lastSentTimestamp || 0) - (a.lastSentTimestamp || 0)
});

export const initialChannelMetaState: ChannelMetaState = channelMetaAdapter.getInitialState({
	loadingStatus: 'not loaded',
	error: null,
	dmEntities: dmMetaAdapter.getInitialState({}),
	manuallyUnreadChannelIds: {},
	manualUnreadMarkerIds: {}
});

export const channelMetaSlice = createSlice({
	name: CHANNELMETA_FEATURE_KEY,
	initialState: initialChannelMetaState,
	reducers: {
		add: channelMetaAdapter.addOne,
		upsertOne: channelMetaAdapter.upsertOne,
		setChannelManuallyUnread: (state, action: PayloadAction<{ channelId: string; messageId?: string | null; keepMarker?: boolean }>) => {
			if (!state.manuallyUnreadChannelIds) {
				state.manuallyUnreadChannelIds = {};
			}
			if (!state.manualUnreadMarkerIds) {
				state.manualUnreadMarkerIds = {};
			}
			const { channelId, messageId, keepMarker = false } = action.payload;
			if (messageId) {
				state.manuallyUnreadChannelIds[channelId] = messageId;
				state.manualUnreadMarkerIds[channelId] = messageId;
			} else {
				delete state.manuallyUnreadChannelIds[channelId];
				if (!keepMarker) {
					delete state.manualUnreadMarkerIds[channelId];
				}
			}
		},
		clearManualUnreadMarker: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			if (!state.manuallyUnreadChannelIds?.[channelId] && state.manualUnreadMarkerIds && channelId in state.manualUnreadMarkerIds) {
				delete state.manualUnreadMarkerIds[channelId];
			}
		},
		setChannelLastSentTimestamp: (state, action: PayloadAction<{ channelId: string; timestamp: number; senderId: string; clanId: string }>) => {
			if (!isRealClanId(action.payload.clanId)) {
				dmMetaAdapter.updateOne(state.dmEntities, {
					id: action.payload.channelId,
					changes: {
						lastSentTimestamp: Math.floor(action.payload.timestamp)
					}
				});
				return;
			}
			channelMetaAdapter.updateOne(state, {
				id: action.payload.channelId,
				changes: {
					lastSentTimestamp: Math.floor(action.payload.timestamp)
				}
			});
		},
		setChannelLastSeenTimestamp: (
			state,
			action: PayloadAction<{ channelId: string; timestamp: number; messageId?: string; clanId: string; lastSentTimestamp?: number }>
		) => {
			const { channelId, timestamp, messageId, clanId, lastSentTimestamp } = action.payload;
			const channel = state?.entities[channelId];
			const flooredLastSent = lastSentTimestamp !== undefined ? Math.floor(lastSentTimestamp) : undefined;
			if (channel) {
				channelMetaAdapter.updateOne(state, {
					id: channelId,
					changes: {
						lastSeenTimestamp: Math.floor(timestamp),
						...(messageId !== undefined && { lastSeenMessageId: messageId }),
						...(flooredLastSent !== undefined &&
							flooredLastSent > (channel.lastSentTimestamp ?? 0) && { lastSentTimestamp: flooredLastSent })
					}
				});
			} else {
				channelMetaAdapter.upsertOne(state, {
					id: channelId,
					clanId: normalizeClanId(clanId),
					isMute: false,
					lastSeenMessageId: messageId,
					senderId: '0',
					lastSentTimestamp: flooredLastSent ?? 0,
					lastSeenTimestamp: Math.floor(timestamp)
				});
			}
		},
		setChannelsLastSeenTimestamp: (state, action: PayloadAction<Array<{ channelId: string; messageId?: string }>>) => {
			const timestamp = Date.now() / 1000;
			const updates = action.payload.map(({ channelId, messageId }) => ({
				id: channelId,
				changes: {
					lastSeenTimestamp: Math.floor(timestamp),
					...(messageId && { lastSeenMessageId: messageId })
				}
			}));
			channelMetaAdapter.updateMany(state, updates);
		},
		updateBulkChannelMetadata: (state, action: PayloadAction<{ data: ChannelMetaEntity[]; clanId: string }>) => {
			const meta: ChannelMetaEntity[] = [];
			const data = action?.payload?.data as ApiChannelDescription[];

			for (const ch of data) {
				if (ch.type !== ChannelType.CHANNEL_TYPE_APP && ch.type !== ChannelType.CHANNEL_TYPE_MEZON_VOICE) {
					meta.push(extractChannelMeta(ch, action?.payload?.clanId));
				}
			}
			if (!isRealClanId(action?.payload?.clanId)) {
				dmMetaAdapter.setMany(state.dmEntities, meta);
				return;
			}
			channelMetaAdapter.setMany(state, meta);
		},
		updateChannelBadgeCount: (state, action: PayloadAction<{ clanId: string; channelId: string; count: number; isReset?: boolean }>) => {
			const { clanId, channelId, count, isReset = false } = action.payload;
			const isDM = !isRealClanId(clanId);
			const adapter = isDM ? dmMetaAdapter : channelMetaAdapter;
			const entitiesState = isDM ? state.dmEntities : state;
			const entity = entitiesState.entities[channelId];

			if (!entity) {
				const initialCount = isReset ? 0 : Math.max(0, count);
				if (initialCount <= 0) return;
				adapter.addOne(entitiesState, {
					id: channelId,
					clanId: isDM ? '0' : clanId,
					isMute: false,
					lastSeenTimestamp: 0,
					lastSentTimestamp: Date.now() / 1000,
					senderId: '0',
					count_mess_unread: initialCount
				});
				return;
			}
			const newCountMessUnread = isReset ? 0 : (entity.count_mess_unread ?? 0) + count;
			const finalCount = Math.max(0, newCountMessUnread);
			if ((entity.count_mess_unread || 0) === finalCount) return;
			adapter.updateOne(entitiesState, {
				id: channelId,
				changes: {
					count_mess_unread: finalCount
				}
			});
		},
		resetChannelsCount: (
			state,
			action: PayloadAction<{
				channelIds: string[];
			}>
		) => {
			const { channelIds } = action.payload;
			const clanChannels = state.entities;

			if (!clanChannels) return;

			const updates = channelIds.reduce<Array<{ id: string; changes: { count_mess_unread: number } }>>((acc, channelId) => {
				const entity = clanChannels[channelId];
				if (!entity || entity.count_mess_unread === 0) return acc;
				acc.push({
					id: channelId,
					changes: {
						count_mess_unread: 0
					}
				});
				return acc;
			}, []);
			if (updates.length > 0) {
				channelMetaAdapter.updateMany(state, updates);
			}
		},
		setDirectLastSeenTimestamp: (
			state,
			action: PayloadAction<{
				channelId: string;
				timestamp: number;
				messageId?: string;
				unreadCount?: number;
				lastSentTimestamp?: number;
				isMarkUnread?: boolean;
			}>
		) => {
			const { channelId, timestamp, messageId, unreadCount, lastSentTimestamp, isMarkUnread = false } = action.payload;
			const lastSeenMessage = Math.floor(timestamp);
			const existing = state.dmEntities?.entities[channelId];
			const flooredLastSent = lastSentTimestamp !== undefined ? Math.floor(lastSentTimestamp) : 0;
			const effectiveLastSent = Math.max(existing?.lastSentTimestamp ?? 0, flooredLastSent);
			const isRewind = isMarkUnread && effectiveLastSent > 0 && lastSeenMessage < effectiveLastSent;
			const nextLastSeen = isMarkUnread ? lastSeenMessage : Math.max(lastSeenMessage, effectiveLastSent);
			const nextUnreadCount = isRewind ? (unreadCount !== undefined ? unreadCount : Math.max(existing?.count_mess_unread ?? 0, 1)) : 0;

			if (existing) {
				dmMetaAdapter.updateOne(state.dmEntities, {
					id: channelId,
					changes: {
						lastSeenTimestamp: nextLastSeen,
						count_mess_unread: nextUnreadCount,
						...(messageId !== undefined && { lastSeenMessageId: messageId }),
						...(effectiveLastSent > (existing.lastSentTimestamp ?? 0) && { lastSentTimestamp: effectiveLastSent })
					}
				});
			} else {
				dmMetaAdapter.upsertOne(state.dmEntities, {
					id: channelId,
					clanId: '0',
					isMute: false,
					senderId: '0',
					lastSeenMessageId: messageId,
					lastSentTimestamp: effectiveLastSent,
					lastSeenTimestamp: nextLastSeen,
					count_mess_unread: nextUnreadCount
				});
			}
		},
		setDirectLastSentTimestamp: (state, action: PayloadAction<{ channelId: string; timestamp: number }>) => {
			const { channelId, timestamp } = action.payload;
			const lastSentMessage = Math.floor(timestamp);
			dmMetaAdapter.updateOne(state.dmEntities, {
				id: channelId,
				changes: {
					lastSentTimestamp: lastSentMessage
				}
			});
		},
		updateDmLastSentMessage: (state, action: PayloadAction<{ channelId: string; message: ChannelMessage }>) => {
			const { channelId, message } = action.payload;
			const updatedMessage = mapMessageToConversation(message);

			const checkExist = state.dmEntities?.entities[channelId];
			if (checkExist) {
				dmMetaAdapter.updateOne(state.dmEntities, {
					id: channelId,
					changes: {
						last_sent_message: updatedMessage,
						lastSentTimestamp: updatedMessage?.timestamp_seconds || Date.now() / 1000
					}
				});
			} else {
				dmMetaAdapter.addOne(state.dmEntities, {
					id: channelId,
					clanId: '0',
					isMute: false,
					senderId: message.sender_id,
					lastSeenTimestamp: updatedMessage?.timestamp_seconds || Date.now() / 1000 - 1,
					last_sent_message: updatedMessage,
					lastSentTimestamp: updatedMessage?.timestamp_seconds || Date.now() / 1000
				});
			}
		},
		dmMetaAdd: (state, action: PayloadAction<{ channelId: string; clanId: string }>) => {
			const { channelId, clanId } = action.payload;
			dmMetaAdapter.upsertOne(state.dmEntities, {
				clanId,
				id: channelId,
				isMute: false,
				senderId: '0',
				lastSentTimestamp: Date.now() / 1000,
				lastSeenTimestamp: 0,
				count_mess_unread: 0
			});
		},
		deleteChannelMeta: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			channelMetaAdapter.removeOne(state, channelId);
		}
	}
});

/*
 * Export reducer for store configuration.
 */
export const channelMetaReducer = channelMetaSlice.reducer;

/*
 * Export action creators to be dispatched. For use with the `useDispatch` hook.
 *
 * e.g.
 * ```
 * import React, { useEffect } from 'react';
 * import { useDispatch } from 'react-redux';
 *
 * // ...
 *
 * const dispatch = useDispatch();
 * useEffect(() => {
 *   dispatch(channelsActions.add({ id: 1 }))
 * }, [dispatch]);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#usedispatch
 */
export const channelMetaActions = {
	...channelMetaSlice.actions
};

/*
 * Export selectors to query state. For use with the `useSelector` hook.
 *
 * e.g.
 * ```
 * import { useSelector } from 'react-redux';
import { channel } from 'process';
import { mess } from '@mezon/store';
import { remove } from '@mezon/mobile-components';
 *
 * // ...
 *
 * const entities = useSelector(selectAllChannels);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#useselector
 */
const { selectEntities, selectById, selectAll } = channelMetaAdapter.getSelectors();

const {
	selectAll: selectAllDmMetadata,
	selectIds: selectAllDmMetadataIds,
	selectEntities: selectAllDmMetadataEntities
} = dmMetaAdapter.getSelectors();

export const getChannelMetaState = (rootState: { [CHANNELMETA_FEATURE_KEY]: ChannelMetaState }): ChannelMetaState =>
	rootState[CHANNELMETA_FEATURE_KEY];

export const getDmMetadataState = createSelector(getChannelMetaState, (state) => state?.dmEntities);
export const selectDmMetaEntities = createSelector(getChannelMetaState, (state) => selectAllDmMetadataEntities(state?.dmEntities));

export const selectChannelMetaEntities = createSelector(getChannelMetaState, selectEntities);
export const selectAllChannelMeta = createSelector(getChannelMetaState, selectAll);

export const selectFirstChannelWithBadgeByClanId = createSelector(
	[selectAllChannelMeta, (_, clanId: string) => clanId],
	(channels, clanId) => channels.find((ch) => ch && ch.clanId === clanId && !!ch.count_mess_unread) ?? null
);

export const selectChannelMetaById = createSelector([selectChannelMetaEntities, (state, channelId) => channelId], (entities, channelId) => {
	return entities[channelId];
});

export const selectIsUnreadChannelById = createSelector([selectChannelMetaById], (channel) => {
	return !isNaN(channel?.lastSeenTimestamp) ? channel?.lastSeenTimestamp < channel?.lastSentTimestamp || !!channel?.count_mess_unread : false;
});

export const selectLastSeenMessageId = createSelector([selectChannelMetaEntities, (state, channelId) => channelId], (settings, channelId) => {
	const channel = settings?.[channelId];
	return channel?.lastSeenMessageId;
});

export const selectManualUnreadMessageId = createSelector(
	[getChannelMetaState, (_state, channelId: string) => channelId],
	(state, channelId) => state?.manuallyUnreadChannelIds?.[channelId] ?? state?.manualUnreadMarkerIds?.[channelId]
);

export const selectIsChannelManuallyUnread = createSelector([getChannelMetaState, (_state, channelId: string) => channelId], (state, channelId) =>
	Boolean(state?.manuallyUnreadChannelIds?.[channelId])
);

const isMetaUnreadForUser = (channel: ChannelMetaEntity | undefined, currentUserId?: string): boolean => {
	if (!channel || Number.isNaN(channel.lastSeenTimestamp) || !(channel.lastSeenTimestamp < channel.lastSentTimestamp)) {
		return false;
	}
	if (channel.senderId !== currentUserId) {
		return true;
	}
	return (
		channel.lastSeenTimestamp === 0 ||
		Boolean(channel.lastSeenMessageId !== undefined && channel.lastSeenMessageId !== channel.last_sent_message?.id)
	);
};

export const selectAnyUnreadChannel = createSelector([getChannelMetaState, selectChannelMetaEntities, selectAllAccount], (state, settings, user) => {
	const currentUserId = user?.user?.id;
	if (state.lastSentChannelId && settings?.[state.lastSentChannelId]?.isMute !== true) {
		const lastSentChannel = state?.entities?.[state.lastSentChannelId];
		if (isMetaUnreadForUser(lastSentChannel, currentUserId)) {
			return true;
		}
	}

	for (let index = 0; index < state?.ids?.length; index++) {
		const channel = state?.entities?.[state?.ids[index]];
		if (settings?.[channel?.id]?.isMute === true) continue;
		if (isMetaUnreadForUser(channel, currentUserId)) {
			return true;
		}
	}
	return false;
});

export const selectIsUnreadThreadInChannel = createSelector(
	[getChannelMetaState, selectChannelMetaEntities, (state, listThreadIds: string[]) => listThreadIds],
	(state, channelEntites, listThreadIds) => {
		for (let index = 0; index < listThreadIds.length; index++) {
			const channel = state?.entities?.[listThreadIds[index]];
			if (!channel) continue;
			if (channelEntites?.[channel?.id]?.isMute === true) continue;
			if (channel?.lastSeenTimestamp && channel?.lastSeenTimestamp < channel?.lastSentTimestamp) {
				return true;
			}
		}
		return false;
	}
);

export const selectChannelBadgeById = createSelector(
	[getChannelMetaState, (state, channelId: string) => channelId],
	(state, channelId) => selectById(state, channelId)?.count_mess_unread || 0
);

export const selectDmSort = createSelector([getChannelMetaState], (state) => selectAllDmMetadataIds(state.dmEntities) || []);
export const selectAllDmSort = createSelector([getChannelMetaState], (state) => selectAllDmMetadata(state.dmEntities) || []);
export const selectDirectsUnreadlist = createSelector(selectAllDmSort, (state) => {
	return state.filter((item) => {
		return !!item?.count_mess_unread && item?.isMute !== true;
	});
});

export const selectTotalUnreadDM = createSelector(selectDirectsUnreadlist, (listUnreadDM) => {
	return listUnreadDM.reduce((total, count) => total + (count?.count_mess_unread ?? 0), 0);
});

export const selectIsUnreadDMById = createSelector([getDmMetadataState, (_state, channelId: string) => channelId], (dmState, channelId) => {
	const channel = dmState?.entities?.[channelId];

	if (!channel) {
		return false;
	}

	const lastSeen = channel.lastSeenTimestamp ?? 0;
	const lastSent = channel.lastSentTimestamp ?? 0;

	return lastSent > lastSeen;
});

export const selectDmLastSentMessage = createSelector([getDmMetadataState, (_state, channelId: string) => channelId], (dmState, channelId) => {
	return dmState?.entities?.[channelId]?.last_sent_message;
});
export const selectLastSentMessageId = createSelector([selectChannelMetaEntities, (state, channelId) => channelId], (settings, channelId) => {
	const channel = settings?.[channelId];
	return channel?.last_sent_message;
});
