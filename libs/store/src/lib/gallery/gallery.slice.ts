import { captureSentryError } from '@mezon/logger';
import type { LoadingStatus } from '@mezon/utils';
import { ETypeLinkMedia } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import type { AttachmentEntity } from '../attachment/attachments.slice';
import type { CacheMetadata } from '../cache-metadata';
import { createApiKey, createCacheMetadata, isCacheValid, markApiFirstCalled, shouldForceApiCall } from '../cache-metadata';
import type { MezonValueContext } from '../helpers';
import { ensureSession, getMezonCtx } from '../helpers';

export const GALLERY_FEATURE_KEY = 'gallery';

export interface GalleryState {
	loadingStatus: LoadingStatus;
	error?: string | null;
	galleryByChannel: Record<
		string,
		{
			attachments: AttachmentEntity[];
			pagination: {
				hasMoreBefore: boolean;
				hasMoreAfter: boolean;
				isLoading: boolean;
				limit: number;
			};
			cache?: CacheMetadata;
		}
	>;
}

export type MediaFilterType = 'image' | 'video' | 'audio' | 'doc';

type fetchGalleryAttachmentsPayload = {
	clanId: string;
	channelId: string;
	fileType?: string;
	limit?: number;
	before?: number;
	after?: number;
	direction?: 'before' | 'after' | 'initial';
	mediaFilter?: MediaFilterType;
	noCache?: boolean;
};

const GALLERY_CACHED_TIME = 1000 * 60 * 60;
const EMPTY_GALLERY_ATTACHMENTS: AttachmentEntity[] = [];
// listChannelAttachments filters filetype exactly, while the voice recorder stores its MIME type.
const AUDIO_GALLERY_FILE_TYPES = [
	'audio',
	'audio/mp3',
	'audio/mpeg',
	'audio/mp4;codecs=mp4a.40.2',
	'audio/mp4',
	'audio/webm;codecs=opus',
	'audio/ogg;codecs=opus'
];
const DEFAULT_GALLERY_PAGINATION = {
	hasMoreBefore: true,
	hasMoreAfter: true,
	isLoading: false,
	limit: 50
};

const fetchChannelAttachmentsCached = async (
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
	const attachmentState = currentState[GALLERY_FEATURE_KEY] as GalleryState;
	const channelData = attachmentState.galleryByChannel[channelId];
	const apiKey = createApiKey('galleryAttachments', fileType, limit || 50, after || '', before || '', channelId, clanId);

	// A before/after request asks for items past the edge of this same cached list, so the cache can never answer it.
	const isWindowed = before !== undefined || after !== undefined;
	const shouldForceCall = shouldForceApiCall(apiKey, channelData?.cache, noCache);
	if (
		!isWindowed &&
		!shouldForceCall &&
		!noCache &&
		channelData?.cache &&
		isCacheValid(channelData.cache) &&
		channelData.attachments &&
		channelData.attachments.length > 0
	) {
		return {
			attachments: channelData.attachments,
			fromCache: true,
			time: channelData.cache.lastFetched
		};
	}

	const response = await mezon.client.listChannelAttachments(mezon.session, clanId, channelId, fileType, state, limit, before, after);

	markApiFirstCalled(apiKey);

	return {
		...response,
		fromCache: false,
		time: Date.now()
	};
};

export const fetchGalleryAttachments = createAsyncThunk(
	'gallery/fetchGalleryAttachments',
	async (
		{
			clanId,
			channelId,
			fileType = 'image',
			limit = 50,
			before,
			after,
			direction = 'initial',
			mediaFilter = 'image',
			noCache = false
		}: fetchGalleryAttachmentsPayload,
		thunkAPI
	) => {
		if (!channelId) {
			return { attachments: [], channelId, direction, fromCache: false };
		}

		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			const fileTypes = mediaFilter === 'audio' ? AUDIO_GALLERY_FILE_TYPES : [fileType];
			const results = await Promise.allSettled(
				fileTypes.map((requestedFileType) =>
					fetchChannelAttachmentsCached(
						thunkAPI.getState,
						mezon,
						clanId,
						channelId,
						requestedFileType,
						undefined,
						limit,
						before,
						after,
						noCache
					)
				)
			);
			const responses = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
			if (!responses.length) {
				const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
				throw failure?.reason ?? new Error('Failed to fetch gallery attachments');
			}
			const partial = responses.length !== results.length;
			const responseAttachments = responses.flatMap((response) => response.attachments ?? []);
			const fromCache = responses.every((response) => response.fromCache);

			if (!responseAttachments.length) {
				return { attachments: [], channelId, direction, fromCache, partial };
			}

			const attachments = responseAttachments
				.filter((att) => {
					const isImage = att?.filetype?.startsWith(ETypeLinkMedia.IMAGE_PREFIX);
					const isVideo = att?.filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX);
					const isAudio = att?.filetype?.startsWith('audio');
					if (mediaFilter === 'image') {
						return isImage;
					} else if (mediaFilter === 'video') {
						return isVideo;
					} else if (mediaFilter === 'audio') {
						return isAudio;
					}
					return false;
				})
				.map((attachmentRes) => ({
					...attachmentRes,
					id: attachmentRes.id || '',
					channelId,
					clanId,
					isVideo: attachmentRes?.filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX),
					create_time: attachmentRes.create_time_seconds
						? new Date(Number(attachmentRes.create_time_seconds) * 1000).toISOString()
						: undefined
				}));
			if (fileTypes.length > 1) attachments.sort(compareAttachmentsDescending);
			const pageAttachments =
				fileTypes.length > 1 && attachments.length > limit
					? direction === 'after'
						? attachments.slice(-limit)
						: attachments.slice(0, limit)
					: attachments;

			return { attachments: pageAttachments, channelId, direction, fromCache, partial };
		} catch (error) {
			captureSentryError(error, 'gallery/fetchGalleryAttachments');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

/**
 * Attachments arriving over the socket are keyed by their url, while the ones coming back
 * from the API are keyed by a snowflake id - so dedupe on every identity we have, otherwise
 * the same media shows up twice once the list is refetched.
 */
const dedupeGalleryAttachments = (existing: AttachmentEntity[], incoming: AttachmentEntity[]) => {
	const existingKeys = new Set<string>();
	for (const att of existing) {
		if (att.url) existingKeys.add(att.url);
		if (att.id) existingKeys.add(att.id);
	}
	return incoming.filter((att) => !(att.url && existingKeys.has(att.url)) && !(att.id && existingKeys.has(att.id)));
};

const getAttachmentTimestamp = (att: AttachmentEntity): number => {
	const ts = Number(att.create_time_seconds);
	return Number.isFinite(ts) && ts > 0 ? ts : 0;
};

const compareAttachmentsDescending = (a: AttachmentEntity, b: AttachmentEntity): number => {
	const tsA = getAttachmentTimestamp(a);
	const tsB = getAttachmentTimestamp(b);
	if (tsA === tsB) return 0;
	if (tsA === 0) return 1;
	if (tsB === 0) return -1;
	return tsB - tsA;
};

const mergeAttachmentsDescending = (first: AttachmentEntity[], second: AttachmentEntity[]): AttachmentEntity[] => {
	if (!first.length) return second;
	if (!second.length) return first;
	const merged: AttachmentEntity[] = [];
	let i = 0;
	let j = 0;
	while (i < first.length && j < second.length) {
		if (compareAttachmentsDescending(first[i], second[j]) <= 0) {
			merged.push(first[i++]);
		} else {
			merged.push(second[j++]);
		}
	}
	while (i < first.length) merged.push(first[i++]);
	while (j < second.length) merged.push(second[j++]);
	return merged;
};

const insertAttachmentDescending = (attachments: AttachmentEntity[], att: AttachmentEntity) => {
	const ts = getAttachmentTimestamp(att);
	if (ts === 0 || attachments.length === 0) {
		attachments.push(att);
		return;
	}
	if (getAttachmentTimestamp(attachments[0]) < ts) {
		attachments.unshift(att);
		return;
	}
	let lo = 0;
	let hi = attachments.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (getAttachmentTimestamp(attachments[mid]) >= ts) {
			lo = mid + 1;
		} else {
			hi = mid;
		}
	}
	attachments.splice(lo, 0, att);
};

const getInitialChannelGalleryState = () => ({
	attachments: [] as AttachmentEntity[],
	pagination: {
		hasMoreBefore: true,
		hasMoreAfter: true,
		isLoading: false,
		limit: 50
	}
});

export const initialGalleryState: GalleryState = {
	loadingStatus: 'not loaded',
	error: null,
	galleryByChannel: {}
};

export const gallerySlice = createSlice({
	name: GALLERY_FEATURE_KEY,
	initialState: initialGalleryState,
	reducers: {
		setGalleryLoading: (state, action: PayloadAction<{ channelId: string; isLoading: boolean }>) => {
			const { channelId, isLoading } = action.payload;
			if (!state.galleryByChannel[channelId]) {
				state.galleryByChannel[channelId] = getInitialChannelGalleryState();
			}
			state.galleryByChannel[channelId].pagination.isLoading = isLoading;
		},

		setGalleryPaginationFlags: (
			state,
			action: PayloadAction<{
				channelId: string;
				hasMoreBefore?: boolean;
				hasMoreAfter?: boolean;
			}>
		) => {
			const { channelId, hasMoreBefore, hasMoreAfter } = action.payload;
			if (!state.galleryByChannel[channelId]) {
				state.galleryByChannel[channelId] = getInitialChannelGalleryState();
			}

			if (hasMoreBefore !== undefined) {
				state.galleryByChannel[channelId].pagination.hasMoreBefore = hasMoreBefore;
			}
			if (hasMoreAfter !== undefined) {
				state.galleryByChannel[channelId].pagination.hasMoreAfter = hasMoreAfter;
			}
		},

		clearGalleryChannel: (state, action: PayloadAction<{ channelIds: string[] }>) => {
			for (const channelId of action.payload.channelIds) {
				delete state.galleryByChannel[channelId];
			}
		},

		removeAll: () => initialGalleryState,

		clearGalleryAttachments: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			if (state.galleryByChannel[channelId]) {
				state.galleryByChannel[channelId].attachments = [];
			}
		},

		resetGalleryPagination: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			if (!state.galleryByChannel[channelId]) {
				state.galleryByChannel[channelId] = getInitialChannelGalleryState();
			}
			state.galleryByChannel[channelId].pagination.hasMoreBefore = true;
			state.galleryByChannel[channelId].pagination.hasMoreAfter = true;
		},

		addGalleryAttachments: (state, action: PayloadAction<{ channelId: string; attachments: AttachmentEntity[] }>) => {
			const { channelId, attachments } = action.payload;
			const channelGallery = state.galleryByChannel[channelId];
			if (!channelGallery || !attachments.length) {
				return;
			}

			const newAttachments = dedupeGalleryAttachments(channelGallery.attachments, attachments);
			if (!newAttachments.length) {
				return;
			}

			for (const att of newAttachments) {
				insertAttachmentDescending(channelGallery.attachments, att);
			}
		},

		removeGalleryAttachments: (state, action: PayloadAction<{ channelId: string; messageId: string }>) => {
			const { channelId, messageId } = action.payload;
			const channelGallery = state.galleryByChannel[channelId];
			if (!channelGallery) {
				return;
			}
			const nextAttachments = channelGallery.attachments.filter((att) => att.message_id !== messageId);
			if (nextAttachments.length !== channelGallery.attachments.length) {
				channelGallery.attachments = nextAttachments;
			}
		}
	},

	extraReducers: (builder) => {
		builder
			.addCase(fetchGalleryAttachments.pending, (state: GalleryState, action) => {
				const { channelId } = action.meta.arg;
				if (!channelId) return;
				state.loadingStatus = 'loading';
				if (!state.galleryByChannel[channelId]) {
					state.galleryByChannel[channelId] = getInitialChannelGalleryState();
				}
				state.galleryByChannel[channelId].pagination.isLoading = true;
			})
			.addCase(
				fetchGalleryAttachments.fulfilled,
				(
					state: GalleryState,
					action: PayloadAction<
						{
							attachments: AttachmentEntity[];
							channelId: string;
							direction: 'before' | 'after' | 'initial';
							fromCache: boolean;
							partial?: boolean;
						},
						string,
						{ arg: fetchGalleryAttachmentsPayload }
					>
				) => {
					const { attachments, channelId, direction, fromCache, partial } = action.payload;
					if (!channelId) return;
					if (!state.galleryByChannel[channelId]) {
						state.galleryByChannel[channelId] = getInitialChannelGalleryState();
					}
					const channelGallery = state.galleryByChannel[channelId];

					if (direction === 'initial' && !fromCache) {
						// A fresh initial fetch starts a new view (open, media tab, date range); merging it into the old list
						// would leave a gap that load-more then skips over.
						channelGallery.attachments = [...attachments].sort(compareAttachmentsDescending);
						channelGallery.pagination.hasMoreBefore = true;
						channelGallery.pagination.hasMoreAfter = true;
					} else {
						// Cached data carries no pagination info, so it must not end pagination.
						if (!fromCache && !partial && direction === 'before') {
							const allItemsAlreadyExist = attachments.every((att) =>
								channelGallery.attachments.some((existing) => existing.id === att.id)
							);
							channelGallery.pagination.hasMoreBefore = !allItemsAlreadyExist;
						} else if (!fromCache && !partial && direction === 'after') {
							const allItemsAlreadyExist = attachments.every((att) =>
								channelGallery.attachments.some((existing) => existing.id === att.id)
							);
							channelGallery.pagination.hasMoreAfter = !allItemsAlreadyExist;
						}

						const newAttachments = dedupeGalleryAttachments(channelGallery.attachments, attachments);
						if (newAttachments.length) {
							newAttachments.sort(compareAttachmentsDescending);
							channelGallery.attachments =
								direction === 'after'
									? mergeAttachmentsDescending(newAttachments, channelGallery.attachments)
									: mergeAttachmentsDescending(channelGallery.attachments, newAttachments);
						}
					}

					channelGallery.pagination.isLoading = false;
					channelGallery.cache = partial ? undefined : createCacheMetadata(GALLERY_CACHED_TIME);
					state.loadingStatus = 'loaded';
				}
			)
			.addCase(fetchGalleryAttachments.rejected, (state: GalleryState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;

				const { channelId } = action.meta.arg;
				if (state.galleryByChannel[channelId]) {
					state.galleryByChannel[channelId].pagination.isLoading = false;
				}
			});
	}
});

export const galleryReducer = gallerySlice.reducer;

export const galleryActions = {
	...gallerySlice.actions,
	fetchGalleryAttachments
};

export const getGalleryState = (rootState: { [GALLERY_FEATURE_KEY]: GalleryState }): GalleryState => rootState[GALLERY_FEATURE_KEY];

export const selectGalleryAttachmentsByChannel = createSelector(
	[getGalleryState, (state, channelId: string) => channelId],
	(state, channelId) => state.galleryByChannel[channelId]?.attachments || EMPTY_GALLERY_ATTACHMENTS
);

export const selectGalleryPaginationByChannel = createSelector(
	[getGalleryState, (state, channelId: string) => channelId],
	(state, channelId) => state.galleryByChannel[channelId]?.pagination || DEFAULT_GALLERY_PAGINATION
);
