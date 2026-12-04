import { captureSentryError } from '@mezon/logger';
import type { IAttachmentEntity, IChannelAttachment, IMessageWithUser, LoadingStatus } from '@mezon/utils';
import {
	AttachmentTypeUpload,
	EMimeTypes,
	ETypeLinkMedia,
	filterExpiredPresignAttachments,
	getMessageCreateTimeSeconds,
	isAttachmentPresignPendingForMessage,
	isMediaTypeNotSupported
} from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type { ApiChannelAttachment, ApiMessageAttachment, ChannelStreamMode } from 'mezon-js';
import type { MultipartUploadAttachmentPart } from 'mezon-js-protobuf';
import type { CacheMetadata } from '../cache-metadata';
import { createApiKey, createCacheMetadata, isCacheValid, markApiFirstCalled } from '../cache-metadata';
import type { MezonValueContext } from '../helpers';
import { ensureSession, getMezonCtx } from '../helpers';

export const ATTACHMENT_FEATURE_KEY = 'attachments';

/*
 * Update these interfaces according to your requirements.
 */
export interface AttachmentEntity extends IChannelAttachment {
	id: string; // Primary ID
}

export interface AttachmentState extends EntityState<AttachmentEntity, string> {
	loadingStatus: LoadingStatus;
	error?: string | null;
	attachment: string;
	openModalAttachment: boolean;
	mode: ChannelStreamMode | undefined;
	messageId: string;
	currentAttachment: AttachmentEntity | null;
	listAttachmentsByChannel: Record<
		string,
		{
			attachments: AttachmentEntity[];
			cache?: CacheMetadata;
			pagination?: {
				isLoading: boolean;
				hasMoreBefore: boolean;
				hasMoreAfter: boolean;
				limit: number;
			};
		}
	>;
	isSendHDImageMobile?: boolean;
	listChannelId?: string;
}

export const attachmentAdapter = createEntityAdapter({
	selectId: (attachment: AttachmentEntity) => attachment.url as string,
	sortComparer: (a: AttachmentEntity, b: AttachmentEntity) => {
		if (a.create_time_seconds && b.create_time_seconds) {
			return b.create_time_seconds - a.create_time_seconds;
		}
		return 0;
	}
});

const getAttachmentListKey = (channelId: string, fileType?: string) => (fileType ? `${channelId}_${fileType}` : channelId);

const isDocumentAttachment = ({ filetype }: AttachmentEntity) =>
	!filetype?.startsWith(ETypeLinkMedia.IMAGE_PREFIX) && !filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX) && filetype !== EMimeTypes.sticker;

type fetchChannelAttachmentsPayload = {
	clanId: string;
	channelId: string;
	fileType?: string;
	state?: number;
	limit?: number;
	before?: number;
	after?: number;
	noCache?: boolean;
	direction?: 'initial' | 'before' | 'after';
};

const CHANNEL_ATTACHMENTS_CACHED_TIME = 1000 * 60 * 60;

const isAttachmentInTimeWindow = (att: AttachmentEntity, before?: number, after?: number) => {
	if (before === undefined && after === undefined) return true;
	const attTime = Number(att.create_time_seconds);
	if (!attTime) return false;
	return (before === undefined || attTime < before) && (after === undefined || attTime > after);
};

export const fetchChannelAttachmentsCached = async (
	getState: () => any,
	mezon: MezonValueContext,
	clanId: string,
	channelId: string,
	fileType = '',
	state?: number,
	limit?: number,
	before?: number,
	after?: number,
	noCache = false
) => {
	const currentState = getState();
	const attachmentState = currentState[ATTACHMENT_FEATURE_KEY] as AttachmentState;
	const channelData = attachmentState.listAttachmentsByChannel[getAttachmentListKey(channelId, fileType)];

	if (!noCache && channelData?.cache && isCacheValid(channelData.cache) && channelData.attachments && channelData.attachments.length > 0) {
		const existingAttachments = channelData.attachments;
		const hasDataForRange = existingAttachments.some((att) => isAttachmentInTimeWindow(att, before, after));

		if (hasDataForRange) {
			return {
				attachments: existingAttachments,
				fromCache: true,
				time: channelData.cache.lastFetched
			};
		}
	}

	const response = await mezon.client.listChannelAttachments(mezon.session, clanId, channelId, fileType, state, limit, before, after);

	const apiKey = createApiKey('fetchChannelAttachments', clanId, channelId, fileType, limit || '', before || '', after || '');
	markApiFirstCalled(apiKey);

	return {
		...response,
		fromCache: false,
		time: Date.now()
	};
};

export const mapChannelAttachmentsToEntity = (attachmentRes: ApiChannelAttachment, channelId?: string, clanId?: string) => {
	const isVideo =
		!attachmentRes?.filetype?.startsWith('audio') &&
		(attachmentRes?.filetype?.startsWith('video') || attachmentRes?.filetype?.includes('mp4') || attachmentRes?.filetype?.includes('mov'));
	const uniqueId = `${attachmentRes.message_id}_${attachmentRes.url}`;
	const create_time = attachmentRes.create_time_seconds ? new Date(Number(attachmentRes.create_time_seconds) * 1000).toISOString() : undefined;
	const attachmentEntity: IAttachmentEntity = { ...attachmentRes, id: uniqueId, channelId, clanId, isVideo, create_time };
	return attachmentEntity;
};

export const buildTopicAttachmentList = (
	messages: IMessageWithUser[],
	pickMedia: (attachments: ApiMessageAttachment[], message: IMessageWithUser) => ApiMessageAttachment[]
): AttachmentEntity[] => {
	const seenIds = new Set<string>();
	const result: AttachmentEntity[] = [];

	for (const message of messages) {
		if (!message || message.isSending || message.isError) continue;
		const rawAttachments = (message.attachments || []).filter((attachment) => attachment && Object.keys(attachment).length !== 0);
		if (!rawAttachments.length) continue;

		const createTimeSeconds = getMessageCreateTimeSeconds(message);
		const visibleAttachments = filterExpiredPresignAttachments(rawAttachments, message.content, createTimeSeconds);
		if (!visibleAttachments.length) continue;

		const mediaAttachments = pickMedia(visibleAttachments, message);
		for (const attachment of mediaAttachments) {
			if (!attachment?.url) continue;
			if (isAttachmentPresignPendingForMessage(attachment.url, message)) continue;

			const id = `${message.id}_${attachment.url}`;
			if (seenIds.has(id)) continue;
			seenIds.add(id);

			const create_time = createTimeSeconds ? new Date(createTimeSeconds * 1000).toISOString() : undefined;
			result.push({
				...attachment,
				id,
				message_id: message.id,
				uploader: message.sender_id,
				create_time_seconds: createTimeSeconds,
				create_time
			});
		}
	}

	return result.reverse();
};

export const fetchChannelAttachments = createAsyncThunk(
	'attachment/fetchChannelAttachments',
	async (
		{ clanId, channelId, fileType, state, limit = 50, before, after, noCache, direction = 'initial' }: fetchChannelAttachmentsPayload,
		thunkAPI
	) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			const response = await fetchChannelAttachmentsCached(
				thunkAPI.getState,
				mezon,
				clanId,
				channelId,
				fileType,
				state,
				limit,
				before,
				after,
				Boolean(noCache)
			);

			if (!response.attachments) {
				return { attachments: [], channelId, fromCache: response.fromCache, direction };
			}

			const attachments = response.attachments.map((attachmentRes) => mapChannelAttachmentsToEntity(attachmentRes, channelId, clanId));

			if (response.fromCache) {
				return {
					attachments,
					channelId,
					fromCache: true,
					direction
				};
			}

			return { attachments, channelId, fromCache: response.fromCache, direction };
		} catch (error) {
			captureSentryError(error, 'attachment/fetchChannelAttachments');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const multipartUploadAttachmentFileStart = createAsyncThunk(
	'attachment/multipartUploadAttachmentFileStart',
	async (
		{
			filename,
			filetype,
			size,
			width = 0,
			height = 0,
			partCount = 1,
			channelId
		}: {
			filename: string;
			filetype: string;
			size: number;
			width?: number;
			height?: number;
			partCount?: number;
			channelId?: string;
		},
		thunkAPI
	) => {
		const request = {
			filename,
			filetype,
			size,
			...(width > 0 ? { width } : {}),
			...(height > 0 ? { height } : {}),
			...(partCount > 0 ? { part_count: partCount } : {}),
			...(channelId ? { channel_id: channelId } : {})
		};
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			const response = await mezon.client.multipartUploadAttachmentFile(mezon.session, request);
			return response;
		} catch (error) {
			console.error('error: ', error);
			captureSentryError(error, 'attachment/multipartUploadAttachmentFileFinish');
		}

		return request;
	}
);

export const multipartUploadAttachmentFileFinish = createAsyncThunk(
	'attachment/multipartUploadAttachmentFileFinish',
	async (
		{
			upload_id,
			parts,
			filename = ''
		}: {
			upload_id: string;
			parts: [number, string][];
			filename?: string;
		},
		thunkAPI
	) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const partResults: MultipartUploadAttachmentPart[] = parts.map(([partNumber, eTag]) => ({
				part_number: partNumber,
				e_tag: eTag
			}));
			const response = await mezon.client.multipartUploadAttachmentFileFinish(mezon.session, {
				filename,
				parts: partResults,
				upload_id
			});
			return response;
		} catch (error) {
			console.error('error: ', error);
			captureSentryError(error, 'attachment/multipartUploadAttachmentFileFinish');
		}
	}
);

const getInitialChannelState = () => ({
	attachments: [] as AttachmentEntity[],
	pagination: {
		isLoading: false,
		hasMoreBefore: true,
		hasMoreAfter: true,
		limit: 50
	}
});

export const initialAttachmentState: AttachmentState = attachmentAdapter.getInitialState({
	loadingStatus: 'not loaded',
	error: null,
	attachment: '',
	openModalAttachment: false,
	mode: undefined,
	messageId: '',
	currentAttachment: null,
	listAttachmentsByChannel: {},
	isSendHDImageMobile: false
});

export const attachmentSlice = createSlice({
	name: ATTACHMENT_FEATURE_KEY,
	initialState: initialAttachmentState,
	reducers: {
		add: attachmentAdapter.addOne,
		addMany: attachmentAdapter.addMany,
		remove: attachmentAdapter.removeOne,
		setAttachment: (state, action) => {
			state.attachment = action.payload;
		},
		setOpenModalAttachment: (state, action) => {
			state.openModalAttachment = action.payload;
			state.listChannelId = undefined;
		},
		setListChannelId: (state, action: PayloadAction<string | undefined>) => {
			state.listChannelId = action.payload;
		},
		setMode: (state, action) => {
			state.mode = action.payload;
		},
		setMessageId: (state, action) => {
			state.messageId = action.payload;
		},
		setCurrentAttachment: (state, action: PayloadAction<AttachmentEntity | null>) => {
			state.currentAttachment = action.payload;
		},
		removeCurrentAttachment: (state) => {
			state.currentAttachment = null;
		},
		updateCache: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			if (!state.listAttachmentsByChannel[channelId]) {
				state.listAttachmentsByChannel[channelId] = getInitialChannelState();
			}
			state.listAttachmentsByChannel[channelId].cache = createCacheMetadata(CHANNEL_ATTACHMENTS_CACHED_TIME);
		},
		addAttachments: (state, action: PayloadAction<{ listAttachments: AttachmentEntity[]; channelId: string }>) => {
			const currentChannelId = action?.payload?.channelId;
			const documentList = state.listAttachmentsByChannel[getAttachmentListKey(currentChannelId, AttachmentTypeUpload.doc)];

			action?.payload?.listAttachments?.forEach((attachment) => {
				state?.listAttachmentsByChannel[currentChannelId]?.attachments?.unshift(attachment);
				if (isDocumentAttachment(attachment)) {
					documentList?.attachments.unshift(attachment);
				}
			});
		},
		removeAttachments: (state, action: PayloadAction<{ messageId: string; channelId: string }>) => {
			const { messageId, channelId } = action.payload;
			[channelId, getAttachmentListKey(channelId, AttachmentTypeUpload.doc)].forEach((listKey) => {
				if (!state.listAttachmentsByChannel[listKey]) {
					return;
				}
				state.listAttachmentsByChannel[listKey].attachments = state.listAttachmentsByChannel[listKey].attachments.filter(
					(attachment) => attachment.message_id !== messageId
				);

				if (state.listAttachmentsByChannel[listKey].attachments.length === 0) {
					delete state.listAttachmentsByChannel[listKey];
				}
			});
		},
		setAttachmentLoading: (state, action: PayloadAction<{ channelId: string; isLoading: boolean }>) => {
			const { channelId, isLoading } = action.payload;
			if (!state.listAttachmentsByChannel[channelId]) {
				state.listAttachmentsByChannel[channelId] = getInitialChannelState();
			}
			if (state.listAttachmentsByChannel[channelId].pagination) {
				state.listAttachmentsByChannel[channelId].pagination!.isLoading = isLoading;
			}
		},
		resetAttachmentPagination: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			if (!state.listAttachmentsByChannel[channelId]) {
				state.listAttachmentsByChannel[channelId] = getInitialChannelState();
			}
			state.listAttachmentsByChannel[channelId].pagination = {
				isLoading: false,
				hasMoreBefore: true,
				hasMoreAfter: true,
				limit: 50
			};
		},
		setChannelAttachments: (
			state,
			action: PayloadAction<{ channelId: string; attachments: AttachmentEntity[]; hasMoreBefore: boolean; hasMoreAfter: boolean }>
		) => {
			const { channelId, attachments, hasMoreBefore, hasMoreAfter } = action.payload;
			if (!state.listAttachmentsByChannel[channelId]) {
				state.listAttachmentsByChannel[channelId] = getInitialChannelState();
			}
			const channelState = state.listAttachmentsByChannel[channelId];
			channelState.attachments = attachments;
			channelState.cache = undefined;
			channelState.pagination = { isLoading: false, hasMoreBefore, hasMoreAfter, limit: channelState.pagination?.limit ?? 50 };
			attachmentAdapter.setAll(state, attachments);
		},
		clearAttachmentChannel: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			if (state.listAttachmentsByChannel[channelId]) {
				state.listAttachmentsByChannel[channelId].attachments = [];
			}
		},
		setIsSendHDImageMobile: (state, action: PayloadAction<{ status: boolean }>) => {
			const { status = false } = action.payload;
			state.isSendHDImageMobile = status;
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchChannelAttachments.pending, (state: AttachmentState, action) => {
				state.loadingStatus = 'loading';
				const listKey = getAttachmentListKey(action.meta.arg.channelId, action.meta.arg.fileType);
				if (!state.listAttachmentsByChannel[listKey]) {
					state.listAttachmentsByChannel[listKey] = getInitialChannelState();
				}
				if (state.listAttachmentsByChannel[listKey].pagination) {
					state.listAttachmentsByChannel[listKey].pagination!.isLoading = true;
				}
			})
			.addCase(fetchChannelAttachments.fulfilled, (state: AttachmentState, action) => {
				const { attachments, fromCache, direction = 'initial' } = action.payload;
				const limit = action.meta.arg.limit || 50;
				const listKey = getAttachmentListKey(action.meta.arg.channelId, action.meta.arg.fileType);

				if (!state?.listAttachmentsByChannel?.[listKey]) {
					state.listAttachmentsByChannel[listKey] = getInitialChannelState();
				}

				const pagination = state.listAttachmentsByChannel[listKey].pagination;
				if (!pagination) {
					return;
				}

				if (!fromCache) {
					if (direction === 'before') {
						if (attachments.length === 0) {
							pagination.hasMoreBefore = false;
						} else {
							const currentAttachments = state.listAttachmentsByChannel[listKey].attachments;
							const existingUrls = new Set(currentAttachments.map((att) => att.url));
							const newItems = attachments.filter((att) => !existingUrls.has(att.url));
							const newAttachments = [...currentAttachments, ...newItems];

							pagination.hasMoreBefore = attachments.length >= limit && newItems.length > 0;
							state.listAttachmentsByChannel[listKey].attachments = newAttachments;
						}
					} else if (direction === 'after') {
						if (attachments.length === 0) {
							pagination.hasMoreAfter = false;
						} else {
							const currentAttachments = state.listAttachmentsByChannel[listKey].attachments;
							const existingUrls = new Set(currentAttachments.map((att) => att.url));
							const newItems = attachments.filter((att) => !existingUrls.has(att.url));
							const newAttachments = [...newItems, ...currentAttachments];

							pagination.hasMoreAfter = attachments.length >= limit && newItems.length > 0;
							state.listAttachmentsByChannel[listKey].attachments = newAttachments;
						}
					} else {
						if (attachments.length === 0) {
							pagination.hasMoreBefore = false;
							pagination.hasMoreAfter = false;
						} else {
							pagination.hasMoreBefore = attachments.length >= limit;
							pagination.hasMoreAfter = attachments.length >= limit;
						}
						state.listAttachmentsByChannel[listKey].attachments = attachments;
					}

					if (attachments.length > 0) {
						attachmentAdapter.setAll(state, state.listAttachmentsByChannel[listKey].attachments);
						state.listAttachmentsByChannel[listKey].cache = createCacheMetadata(CHANNEL_ATTACHMENTS_CACHED_TIME);
					}
				}

				pagination.isLoading = false;
				state.loadingStatus = 'loaded';
			})
			.addCase(fetchChannelAttachments.rejected, (state: AttachmentState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
				const listKey = getAttachmentListKey(action.meta.arg.channelId, action.meta.arg.fileType);
				if (state.listAttachmentsByChannel[listKey]?.pagination) {
					state.listAttachmentsByChannel[listKey].pagination!.isLoading = false;
				}
			});
	}
});

/*
 * Export reducer for store configuration.
 */
export const attachmentReducer = attachmentSlice.reducer;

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
 *   dispatch(usersActions.add({ id: 1 }))
 * }, [dispatch]);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#usedispatch
 */
export const attachmentActions = {
	...attachmentSlice.actions,
	fetchChannelAttachments
};

/*
 * Export selectors to query state. For use with the `useSelector` hook.
 *
 * e.g.
 * ```
 * import { useSelector } from 'react-redux';
 *
 * // ...
 *
 * const entities = useSelector(selectAllUsers);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#useselector
 */

export const getAttachmentState = (rootState: { [ATTACHMENT_FEATURE_KEY]: AttachmentState }): AttachmentState => rootState[ATTACHMENT_FEATURE_KEY];

export const selectAttachment = createSelector(getAttachmentState, (state: AttachmentState) => state?.attachment);

export const selectCurrentAttachmentShowImage = createSelector(getAttachmentState, (state: AttachmentState) => state?.currentAttachment);

export const selectOpenModalAttachment = createSelector(getAttachmentState, (state: AttachmentState) => state?.openModalAttachment);

export const selectModeAttachment = createSelector(getAttachmentState, (state: AttachmentState) => state?.mode);

export const selectMessageIdAttachment = createSelector(getAttachmentState, (state: AttachmentState) => state?.messageId);

export const selectAllListAttachmentByChannel = createSelector([getAttachmentState, (state, channelId: string) => channelId], (state, channelId) => {
	if (!Object.prototype.hasOwnProperty.call(state?.listAttachmentsByChannel, channelId)) {
		return undefined;
	}
	if (state.listChannelId && state.listChannelId === channelId) {
		return state.listAttachmentsByChannel[channelId]?.attachments;
	}
	return state.listAttachmentsByChannel[channelId]?.attachments?.filter(
		(att) =>
			!isMediaTypeNotSupported(att?.filetype, att?.url) &&
			(att?.filetype?.startsWith(ETypeLinkMedia.IMAGE_PREFIX) ||
				att?.filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX) ||
				att?.filetype?.includes(EMimeTypes.mp4) ||
				att?.filetype?.includes(EMimeTypes.mov))
	);
});

export const selectAllListDocumentByChannel = createSelector([getAttachmentState, (state, channelId: string) => channelId], (state, channelId) => {
	const listKey = getAttachmentListKey(channelId, AttachmentTypeUpload.doc);
	if (!state?.listAttachmentsByChannel) return [];
	if (!Object.prototype.hasOwnProperty.call(state?.listAttachmentsByChannel, listKey)) {
		return [];
	}

	return (
		state?.listAttachmentsByChannel[listKey]?.attachments?.reduce<AttachmentEntity[]>((result, att) => {
			const { filetype, filename } = att || {};
			if (att && isDocumentAttachment(att)) {
				result.push({
					...att,
					filename: filename ?? 'File',
					filetype: filetype ?? 'File'
				});
			}
			return result;
		}, []) || []
	);
});

export const selectAttachmentsLoadingStatus = createSelector(getAttachmentState, (state: AttachmentState) => state.loadingStatus);

export const selectAttachmentPaginationByChannel = createSelector(
	[getAttachmentState, (state, channelId: string) => channelId, (state, channelId: string, fileType?: string) => fileType],
	(state, channelId, fileType) => {
		const listKey = getAttachmentListKey(channelId, fileType);
		if (!Object.prototype.hasOwnProperty.call(state.listAttachmentsByChannel, listKey)) {
			return {
				isLoading: false,
				hasMoreBefore: true,
				hasMoreAfter: true,
				limit: 50
			};
		}
		return (
			state.listAttachmentsByChannel[listKey]?.pagination || {
				isLoading: false,
				hasMoreBefore: true,
				hasMoreAfter: true,
				limit: 50
			}
		);
	}
);

export const selectIsSendHDImageMobile = createSelector(getAttachmentState, (state: AttachmentState) => state?.isSendHDImageMobile);

export const selectAttachmentListChannelId = createSelector(getAttachmentState, (state: AttachmentState) => state?.listChannelId);
