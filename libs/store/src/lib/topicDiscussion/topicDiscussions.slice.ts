import { captureSentryError } from '@mezon/logger';
import type { IMessageSendPayload, IMessageWithUser, LoadingStatus } from '@mezon/utils';
import { CREATING_TOPIC, EBacktickType, isRealClanId, isTikTokLink, isYouTubeLink } from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type {
	ApiChannelMessageHeader,
	ApiMessageAttachment,
	ApiMessageMention,
	ApiMessageRef,
	ApiSdTopic,
	ApiSdTopicRequest,
	TopicInMessageEvent
} from 'mezon-js';
import type { MezonValueContext } from '../helpers';
import { ensureSession, getMezonCtx } from '../helpers';
import { messagesActions, selectMessageEntitiesByChannelId } from '../messages/messages.slice';
import { selectOgpData } from '../messages/references.slice';
import type { RootState } from '../store';
import { threadsActions } from '../threads/threads.slice';

export const TOPIC_DISCUSSIONS_FEATURE_KEY = 'topicdiscussions';

/*
 * Update these interfaces according to your requirements.
 */
export interface TopicDiscussionsEntity extends ApiSdTopic {
	id: string; // Primary ID
	unread_count?: number;
}

export interface TopicDiscussionsState extends EntityState<TopicDiscussionsEntity, string> {
	loadingStatus: LoadingStatus;
	error?: string | null;
	isShowCreateTopic: boolean;
	messageTopicError?: string;
	currentTopicInitMessage: IMessageWithUser | null;
	openTopicMessageState: boolean;
	currentTopicId?: string;
	initTopicMessageId?: string;
	isFocusTopicBox: boolean;
	channelTopics: Record<string, string>;
	clanTopics: Record<string, EntityState<TopicDiscussionsEntity, string>>;
	clanTopicsHasMore: Record<string, boolean>;
	unreadTopics: Record<string, string>;
	topicMeta: EntityState<TopicInMessageEvent, string>;
}

export const topicsAdapter = createEntityAdapter({ selectId: (topic: TopicDiscussionsEntity) => topic.id || '' });
export const topicMetaAdapter = createEntityAdapter({ selectId: (topic: TopicInMessageEvent) => topic.tp_id || '' });
export interface FetchTopicDiscussionsArgs {
	clanId: string;
	noCache?: boolean;
	page?: number;
}

export interface LoadMoreTopicDiscussionsArgs {
	clanId: string;
	limit: number;
	page?: number;
}

const fetchTopicsCached = async (mezon: MezonValueContext, clanId: string, limit = 50, page?: number) => {
	const response = await mezon.client.listSdTopic(mezon.session, clanId, limit, page);
	return { ...response, time: Date.now() };
};

const mapToTopicEntity = (topics: ApiSdTopic[]) => {
	return topics.map((topic) => ({
		...topic,
		id: topic.id || ''
	}));
};

const syncUnreadTopics = (state: TopicDiscussionsState, clanId: string, topics: TopicDiscussionsEntity[] = []) => {
	if (!state.unreadTopics) {
		state.unreadTopics = {};
	}
	for (const topic of topics) {
		if (!topic?.id) continue;
		if ((topic.unread_count ?? 0) > 0) {
			state.unreadTopics[topic.id] = topic.clan_id || clanId;
		} else {
			delete state.unreadTopics[topic.id];
		}
	}
};

export const getFirstMessageOfTopic = createAsyncThunk(
	'topics/getFirstMessageOfTopic',
	async ({ topicId, isMobile = false }: { topicId: string; isMobile?: boolean }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.getTopicDetail(mezon.session, topicId);
			return { data: response, isMobile };
		} catch (error) {
			captureSentryError(error, 'topics/getFirstMessageOfTopic');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const fetchTopics = createAsyncThunk('topics/fetchTopics', async ({ clanId, noCache, page }: FetchTopicDiscussionsArgs, thunkAPI) => {
	try {
		const limit = 50;
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const calculatedPage = page ?? 1;
		const response = await fetchTopicsCached(mezon, clanId, limit, calculatedPage);

		const topics = mapToTopicEntity(response.topics || []);
		return {
			clan_id: clanId,
			topics,
			limit
		};
	} catch (error) {
		captureSentryError(error, 'topics/fetchTopics');
		return thunkAPI.rejectWithValue(error);
	}
});

export const loadMoreTopics = createAsyncThunk(
	'topics/loadMoreTopics',
	async ({ clanId, limit, page }: LoadMoreTopicDiscussionsArgs, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const state = thunkAPI.getState() as RootState;
			const currentLength = state.topicdiscussions.clanTopics[clanId]?.ids.length || 0;
			const actualLimit = 50;
			const calculatedPage = page ?? Math.ceil(currentLength / actualLimit) + 1;
			const response = await mezon.client.listSdTopic(mezon.session, clanId, actualLimit, calculatedPage);
			const topics = mapToTopicEntity(response.topics || []);
			return {
				clan_id: clanId,
				topics,
				limit: actualLimit
			};
		} catch (error) {
			captureSentryError(error, 'topics/loadMoreTopics');
			return thunkAPI.rejectWithValue(error);
		}
	},
	{
		condition: (arg, thunkAPI) => {
			const state = thunkAPI.getState() as RootState;
			if (state.topicdiscussions.loadingStatus === 'loading') {
				return false;
			}
		}
	}
);

export const initialTopicsState: TopicDiscussionsState = topicsAdapter.getInitialState({
	loadingStatus: 'not loaded',
	error: null,
	isShowCreateTopic: false,
	isPrivate: 0,
	currentTopicInitMessage: null,
	openTopicMessageState: false,
	isFocusTopicBox: false,
	channelTopics: {},
	clanTopics: {},
	clanTopicsHasMore: {},
	unreadTopics: {},
	initTopicMessageId: undefined,
	topicMeta: topicMetaAdapter.getInitialState()
});

export const createTopic = createAsyncThunk('topics/createTopic', async (body: ApiSdTopicRequest, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.createSdTopic(mezon.session, body);
		if (response) {
			return response;
		} else {
			return thunkAPI.rejectWithValue([]);
		}
	} catch (error) {
		captureSentryError(error, 'channels/createNewChannel');
		return thunkAPI.rejectWithValue(error);
	}
});

interface TopicNotificationMessage {
	channel_id?: string;
	extras?: {
		topicId?: string;
		messageId?: string;
		message_id?: string;
		link?: string;
		[key: string]: string | undefined;
	};
}

interface TopicNotificationPayload {
	msg: TopicNotificationMessage;
}

export const handleTopicNotification = createAsyncThunk('topics/handleTopicNotification', async ({ msg }: TopicNotificationPayload, thunkAPI) => {
	const state = thunkAPI.getState() as RootState;
	const currentTopicId = state.topicdiscussions.currentTopicId;
	const currentChannelId = state.channels?.byClans[state.clans?.currentClanId as string]?.currentChannelId;
	const isShowCreateTopic = !!currentChannelId;

	const topicIdFromMsg = msg?.extras?.topicId;
	const shouldOpenTopic = topicIdFromMsg && topicIdFromMsg !== '0' && (currentTopicId !== topicIdFromMsg || !isShowCreateTopic);

	if (!shouldOpenTopic) {
		return;
	}

	thunkAPI.dispatch(topicsActions.setIsShowCreateTopic(true));
	thunkAPI.dispatch(
		threadsActions.setIsShowCreateThread({
			channelId: msg.channel_id ?? '',
			isShowCreateThread: false
		})
	);
	thunkAPI.dispatch(topicsActions.setCurrentTopicId(topicIdFromMsg));
	thunkAPI.dispatch(getFirstMessageOfTopic({ topicId: topicIdFromMsg }));

	const messageId = msg?.extras?.messageId ?? msg?.extras?.message_id;

	if (messageId) {
		thunkAPI.dispatch(topicsActions.setInitTopicMessageId(messageId));
		thunkAPI.dispatch(
			messagesActions.setIdMessageToJump({
				id: messageId,
				navigate: false
			})
		);
	}
});

type SendTopicPayload = {
	clanId: string;
	channelId: string;
	mode: number;
	isPublic: boolean;
	content: IMessageSendPayload;
	mentions?: Array<ApiMessageMention>;
	attachments?: Array<ApiMessageAttachment>;
	references?: Array<ApiMessageRef>;
	anonymous?: boolean;
	mentionEveryone?: boolean;
	isMobile?: boolean;
	code?: number;
	topicId: string;
	senderId: string;
	isFirstTopicMessage?: boolean;
	avatar?: string;
	username?: string;
};

export const handleSendTopic = createAsyncThunk('topics/sendTopicMessage', async (payload: SendTopicPayload, thunkAPI) => {
	const { channelId, content, mentions, topicId } = payload;

	let topicContent = content;
	const state = thunkAPI.getState() as RootState;
	const ogpData = selectOgpData(state);
	const isSocialMediaLink = ogpData?.url && (isYouTubeLink(ogpData.url) || isTikTokLink(ogpData.url));
	const isOgpFromTopicBox =
		ogpData &&
		(ogpData.channel_id === topicId || ogpData.channel_id === CREATING_TOPIC || ogpData.channel_id === channelId) &&
		topicContent?.mk &&
		topicContent?.mk?.length > 0 &&
		!isSocialMediaLink;

	if (isOgpFromTopicBox) {
		const mk = [...(topicContent.mk ?? [])];
		mk.push({
			description: ogpData?.description || '',
			image: ogpData?.image || '',
			title: ogpData?.title || '',
			s: topicContent.t?.length || 0,
			e: (topicContent.t?.length || 0) + 1,
			type: EBacktickType.OGP_PREVIEW,
			index: ogpData.index,
			url: ogpData.url,
			clanId: ogpData.clan_id,
			member_count: ogpData.member_count
		});
		topicContent = {
			...topicContent,
			mk
		};
	}
	if (mentions?.length) {
		topicContent = {
			...topicContent,
			tp: topicId
		};
	}

	return thunkAPI
		.dispatch(messagesActions.sendMessage({ ...payload, content: topicContent, mentionEveryone: false, code: payload.code ?? 0 }))
		.unwrap();
});

export const topicsSlice = createSlice({
	name: TOPIC_DISCUSSIONS_FEATURE_KEY,
	initialState: initialTopicsState,
	reducers: {
		add: topicsAdapter.addOne,
		remove: topicsAdapter.removeOne,
		update: topicsAdapter.updateOne,

		setIsShowCreateTopic: (state: TopicDiscussionsState, action: PayloadAction<boolean>) => {
			state.isShowCreateTopic = action.payload;
			if (!action.payload) {
				state.isFocusTopicBox = false;
			}
		},
		setCurrentTopicInitMessage: (state, action: PayloadAction<IMessageWithUser | null>) => {
			state.currentTopicInitMessage = action.payload;
		},
		setOpenTopicMessageState(state, action) {
			state.openTopicMessageState = action.payload;
		},
		setCurrentTopicId: (state, action: PayloadAction<string>) => {
			state.currentTopicId = action.payload;
		},
		setChannelTopic: (state, action: PayloadAction<{ channelId: string; topicId: string }>) => {
			const { channelId, topicId } = action.payload;
			state.channelTopics[channelId] = topicId;
		},
		setTopicLastSent: (state, action: PayloadAction<{ clanId: string; topicId: string; lastSentMess: ApiChannelMessageHeader }>) => {
			const topic = state.clanTopics[action.payload.clanId]?.entities?.[action.payload.topicId];
			if (topic) {
				if (!topic.last_sent_message) {
					topic.last_sent_message = {} as ApiChannelMessageHeader;
				}

				const { content, sender_id, timestamp_seconds } = action.payload.lastSentMess;

				topic.last_sent_message.content = typeof content === 'object' ? JSON.stringify(content) : content || '';
				topic.last_sent_message.sender_id = sender_id;
				topic.last_sent_message.timestamp_seconds = timestamp_seconds;
			}
		},
		setFocusTopicBox(state, action: PayloadAction<boolean>) {
			state.isFocusTopicBox = action.payload;
		},
		addTopic: (state, action: PayloadAction<{ clanId: string; topic: TopicDiscussionsEntity }>) => {
			const { clanId, topic } = action.payload;
			if (!state.clanTopics[clanId]) {
				state.clanTopics[clanId] = topicsAdapter.getInitialState();
			}
			topicsAdapter.addOne(state.clanTopics[clanId], topic);
		},
		setInitTopicMessageId: (state, action: PayloadAction<string>) => {
			state.initTopicMessageId = action.payload;
		},
		removeClanTopics: (state, action: PayloadAction<string>) => {
			const clanId = action.payload;
			if (clanId) {
				delete state.clanTopics[clanId];
			}
		},
		addTopicMeta: (state, action: PayloadAction<TopicInMessageEvent>) => {
			state.topicMeta = topicMetaAdapter.upsertOne(state.topicMeta, action.payload);
		},
		createTopicMeta: (state, action: PayloadAction<TopicInMessageEvent>) => {
			state.topicMeta = topicMetaAdapter.addOne(state.topicMeta, action.payload);
		},
		updateTopicRplCount: (
			state,
			action: PayloadAction<{ channelId: string; topicId: string; increment: boolean; timestamp?: number; messageId: string }>
		) => {
			const { increment, timestamp, messageId } = action.payload;
			const channelMessages = state.topicMeta?.entities?.[messageId];
			if (!channelMessages) return;

			const currentRpl = channelMessages.rpl || 0;
			const newRpl = increment ? currentRpl + 1 : Math.max(0, currentRpl - 1);

			state.topicMeta = topicMetaAdapter.updateOne(state.topicMeta, {
				id: messageId,
				changes: {
					lsnt: increment ? String(timestamp) : channelMessages.lsnt,
					rpl: newRpl
				}
			});
		},
		markTopicUnread: (state, action: PayloadAction<{ topicId: string; clanId: string }>) => {
			const { topicId, clanId } = action.payload;
			if (!topicId || topicId === '0' || !isRealClanId(clanId)) return;
			if (!state.unreadTopics) {
				state.unreadTopics = {};
			}
			if (state.unreadTopics[topicId] === clanId) return;
			state.unreadTopics[topicId] = clanId;
		},
		markTopicRead: (state, action: PayloadAction<{ topicId: string }>) => {
			const { topicId } = action.payload;
			if (!topicId || !state.unreadTopics || !(topicId in state.unreadTopics)) return;
			delete state.unreadTopics[topicId];
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchTopics.pending, (state: TopicDiscussionsState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchTopics.fulfilled, (state: TopicDiscussionsState, action: PayloadAction<any>) => {
				if (action.payload?.fromCache) return;
				const clanId = action.payload.clan_id;
				if (!clanId) {
					return;
				}

				if (!state.clanTopics[clanId]) {
					state.clanTopics[clanId] = topicsAdapter.getInitialState();
				}
				state.clanTopics[clanId] = topicsAdapter.setAll(state.clanTopics[clanId], action.payload.topics);
				syncUnreadTopics(state, clanId, action.payload.topics);
				state.clanTopicsHasMore[clanId] = action.payload.topics.length >= action.payload.limit;
				state.loadingStatus = 'loaded';
			})
			.addCase(loadMoreTopics.pending, (state: TopicDiscussionsState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(loadMoreTopics.fulfilled, (state: TopicDiscussionsState, action: PayloadAction<any>) => {
				const clanId = action.payload.clan_id;
				if (!clanId) {
					return;
				}

				if (!state.clanTopics[clanId]) {
					state.clanTopics[clanId] = topicsAdapter.getInitialState();
				}

				state.clanTopics[clanId] = topicsAdapter.upsertMany(state.clanTopics[clanId], action.payload.topics);
				syncUnreadTopics(state, clanId, action.payload.topics);

				if (action.payload.topics.length === 0) {
					state.clanTopicsHasMore[clanId] = false;
				} else {
					state.clanTopicsHasMore[clanId] = action.payload.topics.length >= action.payload.limit;
				}

				state.loadingStatus = 'loaded';
			})
			.addCase(loadMoreTopics.rejected, (state: TopicDiscussionsState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(fetchTopics.rejected, (state: TopicDiscussionsState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(createTopic.fulfilled, (state: TopicDiscussionsState, action) => {
				const newTopic = action.payload as ApiSdTopic;
				const clanId = newTopic.clan_id;

				if (clanId && newTopic.id) {
					if (!state.clanTopics[clanId]) {
						state.clanTopics[clanId] = topicsAdapter.getInitialState();
					}

					const topicEntity: TopicDiscussionsEntity = {
						...newTopic,
						id: newTopic.id
					};
					topicsAdapter.addOne(state.clanTopics[clanId], topicEntity);
				}
			})
			.addCase(getFirstMessageOfTopic.fulfilled, (state: TopicDiscussionsState, action) => {
				state.initTopicMessageId = action.payload?.data?.id || '';
			});
	}
});

/*
 * Export reducer for store configuration.
 */
export const topicsReducer = topicsSlice.reducer;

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
 *   dispatch(threadsActions.add({ id: 1 }))
 * }, [dispatch]);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#usedispatch
 */
export const topicsActions = { ...topicsSlice.actions, createTopic, fetchTopics, loadMoreTopics, handleSendTopic };

/*
 * Export selectors to query state. For use with the `useSelector` hook.
 *
 * e.g.
 * ```
 * import { useSelector } from 'react-redux';
 *
 * // ...
 *
 * const entities = useSelector(selectAllThreads);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#useselector
 */
const { selectAll } = topicsAdapter.getSelectors();

export const getTopicsState = (rootState: { [TOPIC_DISCUSSIONS_FEATURE_KEY]: TopicDiscussionsState }): TopicDiscussionsState =>
	rootState[TOPIC_DISCUSSIONS_FEATURE_KEY];
export const selectAllTopics = createSelector([getTopicsState, (state: RootState) => state.clans.currentClanId as string], (state, clanId) =>
	selectAll(state.clanTopics[clanId] ?? topicsAdapter.getInitialState())
);

export const selectMessageTopicError = createSelector(getTopicsState, (state) => state.messageTopicError);

export const selectCurrentTopicInitMessage = createSelector(getTopicsState, (state) => state.currentTopicInitMessage);

export const selectCurrentTopicId = createSelector(getTopicsState, (state: TopicDiscussionsState) => state.currentTopicId);

export const selectIsMessageChannelIdMatched = createSelector(
	[selectCurrentTopicId, (_, messageChannelId: string) => messageChannelId],
	(currentTopicId, messageChannelId) => currentTopicId === messageChannelId
);

export const selectIsShowCreateTopic = createSelector(getTopicsState, (state) => state.isShowCreateTopic);

export const selectInitTopicMessageId = createSelector(getTopicsState, (state) => state.initTopicMessageId);
export const selectFirstMessageOfCurrentTopic = createSelector([getTopicsState, selectMessageEntitiesByChannelId], (state, entities) => {
	if (!state.initTopicMessageId) return null;
	return entities?.[state.initTopicMessageId];
});

export const selectTopicsSort = createSelector(selectAllTopics, (data) => {
	return data.sort((a, b) => {
		const timestampA = a?.last_sent_message?.timestamp_seconds || 0;
		const timestampB = b?.last_sent_message?.timestamp_seconds || 0;
		return timestampB - timestampA;
	});
});

export const selectClickedOnTopicStatus = createSelector(getTopicsState, (state) => state.isFocusTopicBox);

const { selectById } = topicMetaAdapter.getSelectors();
export const selectTopicMetaById = createSelector([getTopicsState, (_, message_id: string) => message_id], (state, message_id) =>
	selectById(state.topicMeta, message_id)
);

export const selectHasMoreTopics = createSelector([getTopicsState, (state: RootState) => state.clans.currentClanId as string], (state, clanId) => {
	if (!clanId) return false;
	return state.clanTopicsHasMore[clanId] === true;
});
export const selectHasFetchedTopics = createSelector([getTopicsState, (state: RootState) => state.clans.currentClanId as string], (state, clanId) => {
	if (!clanId) return false;
	return state.clanTopics[clanId] !== undefined;
});

const emptyUnreadTopics: Record<string, string> = {};
const selectUnreadTopicsMap = (rootState: { [TOPIC_DISCUSSIONS_FEATURE_KEY]: TopicDiscussionsState }) =>
	getTopicsState(rootState)?.unreadTopics ?? emptyUnreadTopics;

const selectUnreadTopicCountsByClan = createSelector([selectUnreadTopicsMap], (unreadTopics): Record<string, number> => {
	const counts: Record<string, number> = {};
	for (const clanId of Object.values(unreadTopics)) {
		if (clanId) {
			counts[clanId] = (counts[clanId] || 0) + 1;
		}
	}
	return counts;
});

const unreadTopicCountSelectorCache = new Map<string, (rootState: { [TOPIC_DISCUSSIONS_FEATURE_KEY]: TopicDiscussionsState }) => number>();

export const selectUnreadTopicCountByClan = (clanId?: string | null) => {
	const key = clanId || '';
	let selector = unreadTopicCountSelectorCache.get(key);
	if (!selector) {
		if (unreadTopicCountSelectorCache.size >= 200) {
			unreadTopicCountSelectorCache.clear();
		}
		selector = createSelector([selectUnreadTopicCountsByClan], (counts) => (key ? counts[key] || 0 : 0));
		unreadTopicCountSelectorCache.set(key, selector);
	}
	return selector;
};

const isTopicUnreadSelectorCache = new Map<string, (rootState: { [TOPIC_DISCUSSIONS_FEATURE_KEY]: TopicDiscussionsState }) => boolean>();

export const selectIsTopicUnread = (topicId?: string | null) => {
	const key = topicId || '';
	let selector = isTopicUnreadSelectorCache.get(key);
	if (!selector) {
		if (isTopicUnreadSelectorCache.size >= 500) {
			isTopicUnreadSelectorCache.clear();
		}
		selector = createSelector([selectUnreadTopicsMap], (unreadTopics) => Boolean(key && unreadTopics[key]));
		isTopicUnreadSelectorCache.set(key, selector);
	}
	return selector;
};
