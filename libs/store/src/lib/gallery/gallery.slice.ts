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
export const GALLERY_PAGE_LIMIT = 50;
export const GALLERY_EMPTY_PAGE_CHAIN = 10;

// listChannelAttachments filters filetype exactly when non-empty; Audio uses its own parallel feed (matching mezon-desktop),
// while Images and Videos share the unfiltered ("") channel attachment feed so every legacy MIME type is included.
export const AUDIO_GALLERY_FILE_TYPES = [
	'audio',
	'audio/mp3',
	'audio/mpeg',
	'audio/mp4;codecs=mp4a.40.2',
	'audio/mp4',
	'audio/webm;codecs=opus',
	'audio/ogg;codecs=opus',
	'audio/wav',
	'audio/ogg',
	'audio/webm',
	'audio/x-m4a',
	'audio/m4a',
	'audio/x-wav',
	'audio/aac',
	'audio/flac'
];

const STICKER_FILETYPE = 'sticker';
const VIDEO_TS_SUFFIX = ETypeLinkMedia.VIDEO_TS_FILE ?? 'vnd.dlna.mpeg-tts';
const IMAGE_URL_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'heic', 'heif', 'apng']);
const VIDEO_URL_EXTENSIONS = new Set(['mp4', 'webm', 'ogg', 'mov', 'avi', 'flv', 'mkv', 'm4v', 'm2ts', 'mts', 'wmv']);

export type MediaFilterType = 'image' | 'video' | 'audio' | 'doc';

export interface AudioFeedState {
	isLoading: boolean;
	exhausted: boolean;
	failed: boolean;
	oldest?: number;
}

export interface GalleryPaginationState {
	hasMoreBefore: boolean;
	hasMoreAfter: boolean;
	isLoading: boolean;
	limit: number;
	oldestFetched?: number;
	emptyOlderPages?: Partial<Record<MediaFilterType, number>>;
	audio?: AudioFeedState;
}

export interface GalleryState {
	loadingStatus: LoadingStatus;
	error?: string | null;
	galleryByChannel: Record<
		string,
		{
			attachments: AttachmentEntity[];
			pagination: GalleryPaginationState;
			cache?: CacheMetadata;
		}
	>;
}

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

type FetchGalleryFulfilledPayload = {
	attachments: AttachmentEntity[];
	channelId: string;
	direction: 'before' | 'after' | 'initial';
	fromCache: boolean;
	partial?: boolean;
	mode: 'shared' | 'audio';
	hasMoreBefore?: boolean;
	hasMoreAfter?: boolean;
	oldestFetched?: number;
	emptyOlderPagesCount?: number;
	audioOldest?: number;
	audioExhausted?: boolean;
	audioFailed?: boolean;
	mediaFilter: MediaFilterType;
};

const GALLERY_CACHED_TIME = 1000 * 60 * 60;
const EMPTY_GALLERY_ATTACHMENTS: AttachmentEntity[] = [];

const DEFAULT_AUDIO_FEED: AudioFeedState = {
	isLoading: false,
	exhausted: false,
	failed: false,
	oldest: undefined
};

const DEFAULT_GALLERY_PAGINATION: GalleryPaginationState = {
	hasMoreBefore: true,
	hasMoreAfter: true,
	isLoading: false,
	limit: GALLERY_PAGE_LIMIT,
	oldestFetched: undefined,
	emptyOlderPages: {},
	audio: DEFAULT_AUDIO_FEED
};

export const getGalleryUrlExtension = (url?: string): string | undefined => {
	if (!url) return undefined;
	const path = url.split(/[?#]/, 1)[0];
	const name = path.slice(path.lastIndexOf('/') + 1);
	const tail = name.slice(name.lastIndexOf('@') + 1);
	const dot = tail.lastIndexOf('.');
	if (dot <= 0 || dot === tail.length - 1) return undefined;
	return tail.slice(dot + 1).toLowerCase();
};

export const isGalleryAudioType = (filetype?: string): boolean => {
	const mimeType = filetype?.split(';', 1)[0].trim().toLowerCase();
	return mimeType === 'audio' || Boolean(mimeType?.startsWith('audio/'));
};

export const isGalleryVideoType = (filetype?: string, url?: string): boolean => {
	if (isGalleryAudioType(filetype)) return false;
	const lower = filetype?.toLowerCase() ?? '';
	const ext = getGalleryUrlExtension(url);
	if (ext && VIDEO_URL_EXTENSIONS.has(ext)) {
		return true;
	}
	if (lower.endsWith(VIDEO_TS_SUFFIX)) {
		return false;
	}
	if (lower === ETypeLinkMedia.VIDEO_PREFIX || lower.startsWith(`${ETypeLinkMedia.VIDEO_PREFIX}/`)) {
		return true;
	}
	return lower.includes('mp4') || lower.includes('mov') || lower.includes('webm');
};

export const isGalleryImageType = (filetype?: string, url?: string): boolean => {
	if (isGalleryAudioType(filetype) || isGalleryVideoType(filetype, url)) return false;
	const lower = filetype?.toLowerCase() ?? '';
	if (lower === STICKER_FILETYPE || lower.includes('svg+xml') || lower.endsWith(VIDEO_TS_SUFFIX)) {
		return false;
	}
	if (lower.startsWith(ETypeLinkMedia.IMAGE_PREFIX)) {
		return true;
	}
	const ext = getGalleryUrlExtension(url);
	return Boolean(ext && IMAGE_URL_EXTENSIONS.has(ext));
};

export const matchesGalleryMediaFilter = (att: Pick<AttachmentEntity, 'filetype' | 'url'>, filter: MediaFilterType): boolean => {
	if (filter === 'audio') return isGalleryAudioType(att.filetype);
	if (filter === 'video') return isGalleryVideoType(att.filetype, att.url);
	if (filter === 'image') return isGalleryImageType(att.filetype, att.url);
	return false;
};

const isGalleryItem = (att: Pick<AttachmentEntity, 'filetype' | 'url'>): boolean =>
	isGalleryAudioType(att.filetype) || isGalleryVideoType(att.filetype, att.url) || isGalleryImageType(att.filetype, att.url);

export const initialPageHasMore = (rawCount: number, limit: number): boolean => rawCount >= limit;

export const olderPageCursor = (oldest: number): number => oldest + 1;

export const olderPageHasMore = (rawCount: number, limit: number, previousOldest: number | undefined, pageOldest: number | undefined): boolean =>
	initialPageHasMore(rawCount, limit) && pageOldest !== undefined && (previousOldest === undefined || pageOldest < previousOldest);

export const keepsPagingPastEmptyPage = (added: number, hasMoreBefore: boolean, emptyPages: number): boolean =>
	added === 0 && hasMoreBefore && emptyPages < GALLERY_EMPTY_PAGE_CHAIN;

const getRawPageOldestTimestamp = (rawAttachments: Array<{ create_time_seconds?: number | string }>): number | undefined => {
	let minTs: number | undefined;
	for (const att of rawAttachments) {
		const ts = Number(att.create_time_seconds);
		if (Number.isFinite(ts) && ts > 0 && (minTs === undefined || ts < minTs)) {
			minTs = ts;
		}
	}
	return minTs;
};

const mapToGalleryEntity = (attachmentRes: AttachmentEntity, channelId: string, clanId: string) => ({
	...attachmentRes,
	id: attachmentRes.id || '',
	channelId,
	clanId,
	isVideo: isGalleryVideoType(attachmentRes?.filetype, attachmentRes?.url),
	create_time: attachmentRes.create_time_seconds ? new Date(Number(attachmentRes.create_time_seconds) * 1000).toISOString() : undefined
});

const fetchChannelAttachmentsCached = async (
	getState: () => unknown,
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
	const currentState = getState() as { [GALLERY_FEATURE_KEY]?: GalleryState };
	const attachmentState = currentState[GALLERY_FEATURE_KEY];
	const channelData = attachmentState?.galleryByChannel[channelId];
	const apiKey = createApiKey('galleryAttachments', fileType, limit || GALLERY_PAGE_LIMIT, after || '', before || '', channelId, clanId);

	// A before/after request asks for items past the edge of this same cached list, so the cache can never answer it.
	const isWindowed = before !== undefined || after !== undefined;
	const shouldForceCall = shouldForceApiCall(apiKey, channelData?.cache, noCache);
	if (
		!isWindowed &&
		fileType === '' &&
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
			limit = GALLERY_PAGE_LIMIT,
			before,
			after,
			direction = 'initial',
			mediaFilter = 'image',
			noCache = false
		}: fetchGalleryAttachmentsPayload,
		thunkAPI
	): Promise<FetchGalleryFulfilledPayload | ReturnType<typeof thunkAPI.rejectWithValue>> => {
		if (!channelId) {
			return {
				attachments: [],
				channelId,
				direction,
				fromCache: false,
				mode: 'shared',
				mediaFilter
			};
		}

		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const state = thunkAPI.getState() as { [GALLERY_FEATURE_KEY]?: GalleryState };
			const existingChannel = state[GALLERY_FEATURE_KEY]?.galleryByChannel[channelId];
			const audioState = existingChannel?.pagination.audio ?? DEFAULT_AUDIO_FEED;

			// Dedicated AudioFeed (matching mezon-desktop MEZON-1960): query all audio MIME types side by side
			// until exhausted, then fall back to the shared ("") feed on subsequent older pages.
			const useAudioFeed = mediaFilter === 'audio' && (direction === 'initial' || (direction === 'before' && !audioState.exhausted));

			if (useAudioFeed) {
				const audioBefore = direction === 'before' && audioState.oldest !== undefined ? olderPageCursor(audioState.oldest) : before;

				const results = await Promise.allSettled(
					AUDIO_GALLERY_FILE_TYPES.map((requestedFileType) =>
						fetchChannelAttachmentsCached(
							thunkAPI.getState,
							mezon,
							clanId,
							channelId,
							requestedFileType,
							undefined,
							limit,
							audioBefore,
							after,
							true
						)
					)
				);

				const responses = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
				if (!responses.length) {
					const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
					throw failure?.reason ?? new Error('Failed to fetch gallery attachments');
				}

				const partial = responses.length !== results.length;
				let nextOldest: number | undefined;
				const seenIds = new Set<string>();
				const rawAudioItems: AttachmentEntity[] = [];

				for (const response of responses) {
					const page = (response.attachments ?? []) as AttachmentEntity[];
					if (initialPageHasMore(page.length, limit)) {
						const pageMin = getRawPageOldestTimestamp(page);
						if (pageMin !== undefined && (nextOldest === undefined || pageMin > nextOldest)) {
							nextOldest = pageMin;
						}
					}
					for (const att of page) {
						const key = att.id ? `id:${att.id}` : `msg:${att.message_id ?? ''}:${att.url ?? ''}`;
						if (seenIds.has(key)) continue;
						seenIds.add(key);
						rawAudioItems.push(att);
					}
				}

				const lastOldest = direction === 'initial' ? undefined : audioState.oldest;
				const audioExhausted = !partial && (nextOldest === undefined || (lastOldest !== undefined && nextOldest >= lastOldest));
				const resolvedOldest = nextOldest ?? lastOldest;

				const mappedAudio = rawAudioItems
					.filter((att) => isGalleryAudioType(att?.filetype))
					.filter((att) => audioExhausted || resolvedOldest === undefined || getAttachmentTimestamp(att) >= resolvedOldest)
					.map((att) => mapToGalleryEntity(att, channelId, clanId));

				mappedAudio.sort(compareAttachmentsDescending);

				return {
					attachments: mappedAudio,
					channelId,
					direction,
					fromCache: false,
					partial,
					mode: 'audio',
					audioOldest: resolvedOldest,
					audioExhausted,
					audioFailed: partial,
					mediaFilter
				};
			}

			// Shared ("") channel feed (matching mezon-desktop GalleryStore::fetch):
			// 1 request per page returns every attachment regardless of legacy/new filetype;
			// chains up to GALLERY_EMPTY_PAGE_CHAIN pages when a full page adds no items for the active tab.
			const isReset = direction === 'initial';
			const knownKeys = new Set<string>();
			if (!isReset && existingChannel?.attachments) {
				for (const existing of existingChannel.attachments) {
					if (existing.id) knownKeys.add(`id:${existing.id}`);
					if (existing.url) knownKeys.add(`url:${existing.url}`);
				}
			}

			let previousOldest = isReset ? undefined : existingChannel?.pagination.oldestFetched;
			let currentBefore =
				direction === 'before'
					? before !== undefined
						? before
						: previousOldest !== undefined
							? olderPageCursor(previousOldest)
							: undefined
					: before;
			let emptyPages = isReset ? 0 : (existingChannel?.pagination.emptyOlderPages?.[mediaFilter] ?? 0);

			const accumulated: AttachmentEntity[] = [];
			let hasMoreBefore = existingChannel?.pagination.hasMoreBefore ?? true;
			let hasMoreAfter = isReset ? false : (existingChannel?.pagination.hasMoreAfter ?? true);
			let fromCache = false;
			let step = 0;
			let shouldContinue = true;

			while (shouldContinue) {
				const response = await fetchChannelAttachmentsCached(
					thunkAPI.getState,
					mezon,
					clanId,
					channelId,
					'',
					undefined,
					limit,
					currentBefore,
					after,
					noCache || step > 0
				);

				fromCache = step === 0 && Boolean(response.fromCache);
				const rawList = (response.attachments ?? []) as AttachmentEntity[];
				const rawCount = rawList.length;
				const pageOldest = getRawPageOldestTimestamp(rawList);

				const mappedPage = rawList.filter((att) => isGalleryItem(att)).map((att) => mapToGalleryEntity(att, channelId, clanId));

				let addedForFilter = 0;
				let addedAny = 0;
				for (const item of mappedPage) {
					const idKey = item.id ? `id:${item.id}` : '';
					const urlKey = item.url ? `url:${item.url}` : '';
					const isKnown = (idKey && knownKeys.has(idKey)) || (!idKey && urlKey && knownKeys.has(urlKey));
					if (!isKnown) {
						if (idKey) knownKeys.add(idKey);
						if (urlKey) knownKeys.add(urlKey);
						accumulated.push(item);
						addedAny += 1;
						if (matchesGalleryMediaFilter(item, mediaFilter)) {
							addedForFilter += 1;
						}
					}
				}

				if (fromCache) {
					break;
				}

				if (direction === 'after') {
					hasMoreAfter = initialPageHasMore(rawCount, limit) && addedAny > 0;
					break;
				}

				const nextOldest =
					previousOldest !== undefined && pageOldest !== undefined ? Math.min(previousOldest, pageOldest) : (pageOldest ?? previousOldest);

				if (isReset && step === 0) {
					hasMoreBefore = initialPageHasMore(rawCount, limit);
				} else {
					hasMoreBefore = olderPageHasMore(rawCount, limit, previousOldest, pageOldest);
				}

				previousOldest = nextOldest;
				emptyPages = addedForFilter === 0 ? emptyPages + 1 : 0;
				step += 1;

				if (!keepsPagingPastEmptyPage(addedForFilter, hasMoreBefore, emptyPages) || pageOldest === undefined) {
					shouldContinue = false;
				} else {
					currentBefore = olderPageCursor(pageOldest);
				}
			}

			return {
				attachments: accumulated,
				channelId,
				direction,
				fromCache,
				mode: 'shared',
				hasMoreBefore,
				hasMoreAfter,
				oldestFetched: previousOldest,
				emptyOlderPagesCount: emptyPages,
				mediaFilter
			};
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
		limit: GALLERY_PAGE_LIMIT,
		oldestFetched: undefined as number | undefined,
		emptyOlderPages: {} as Partial<Record<MediaFilterType, number>>,
		audio: { ...DEFAULT_AUDIO_FEED }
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
				state.galleryByChannel[channelId].pagination.oldestFetched = undefined;
				state.galleryByChannel[channelId].pagination.emptyOlderPages = {};
				state.galleryByChannel[channelId].pagination.audio = { ...DEFAULT_AUDIO_FEED };
			}
		},

		resetGalleryPagination: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			if (!state.galleryByChannel[channelId]) {
				state.galleryByChannel[channelId] = getInitialChannelGalleryState();
			}
			state.galleryByChannel[channelId].pagination.hasMoreBefore = true;
			state.galleryByChannel[channelId].pagination.hasMoreAfter = true;
			state.galleryByChannel[channelId].pagination.oldestFetched = undefined;
			state.galleryByChannel[channelId].pagination.emptyOlderPages = {};
			state.galleryByChannel[channelId].pagination.audio = { ...DEFAULT_AUDIO_FEED };
		},

		addGalleryAttachments: (state, action: PayloadAction<{ channelId: string; attachments: AttachmentEntity[] }>) => {
			const { channelId, attachments } = action.payload;
			const channelGallery = state.galleryByChannel[channelId];
			if (!channelGallery || !attachments.length) {
				return;
			}

			const filtered = attachments.filter((att) => isGalleryItem(att));
			const newAttachments = dedupeGalleryAttachments(channelGallery.attachments, filtered);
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
				const { channelId, mediaFilter = 'image', direction = 'initial' } = action.meta.arg;
				if (!channelId) return;
				state.loadingStatus = 'loading';
				if (!state.galleryByChannel[channelId]) {
					state.galleryByChannel[channelId] = getInitialChannelGalleryState();
				}
				const pagination = state.galleryByChannel[channelId].pagination;
				if (!pagination.audio) {
					pagination.audio = { ...DEFAULT_AUDIO_FEED };
				}
				if (mediaFilter === 'audio' && (direction === 'initial' || (direction === 'before' && !pagination.audio.exhausted))) {
					pagination.audio.isLoading = true;
				}
				pagination.isLoading = true;
			})
			.addCase(fetchGalleryAttachments.fulfilled, (state: GalleryState, action) => {
				const payload = action.payload as FetchGalleryFulfilledPayload;
				const { attachments, channelId, direction, fromCache, partial, mode, mediaFilter } = payload;
				if (!channelId) return;
				if (!state.galleryByChannel[channelId]) {
					state.galleryByChannel[channelId] = getInitialChannelGalleryState();
				}
				const channelGallery = state.galleryByChannel[channelId];
				const pagination = channelGallery.pagination;
				if (!pagination.audio) {
					pagination.audio = { ...DEFAULT_AUDIO_FEED };
				}
				if (!pagination.emptyOlderPages) {
					pagination.emptyOlderPages = {};
				}

				if (mode === 'audio') {
					pagination.audio.isLoading = false;
					pagination.audio.failed = Boolean(payload.audioFailed);
					pagination.audio.exhausted = Boolean(payload.audioExhausted);
					pagination.audio.oldest = payload.audioOldest;

					if (direction === 'initial') {
						channelGallery.attachments = [...attachments].sort(compareAttachmentsDescending);
						pagination.oldestFetched = undefined;
						pagination.emptyOlderPages = {};
						pagination.hasMoreBefore = true;
						pagination.hasMoreAfter = false;
					} else {
						const newAttachments = dedupeGalleryAttachments(channelGallery.attachments, attachments);
						if (newAttachments.length) {
							newAttachments.sort(compareAttachmentsDescending);
							channelGallery.attachments = mergeAttachmentsDescending(channelGallery.attachments, newAttachments);
						}
					}

					pagination.isLoading = false;
					channelGallery.cache = partial ? undefined : channelGallery.cache;
					state.loadingStatus = 'loaded';
					return;
				}

				if (direction === 'initial' && !fromCache) {
					channelGallery.attachments = [...attachments].sort(compareAttachmentsDescending);
					pagination.hasMoreBefore = payload.hasMoreBefore ?? true;
					pagination.hasMoreAfter = payload.hasMoreAfter ?? false;
					pagination.oldestFetched = payload.oldestFetched;
					pagination.emptyOlderPages = payload.emptyOlderPagesCount ? { [mediaFilter]: payload.emptyOlderPagesCount } : {};
					pagination.audio = {
						isLoading: false,
						exhausted: !(payload.hasMoreBefore ?? true),
						failed: false,
						oldest: undefined
					};
				} else if (!fromCache) {
					if (direction === 'before') {
						const allItemsAlreadyExist =
							attachments.length > 0 &&
							attachments.every((att) => channelGallery.attachments.some((existing) => existing.id && existing.id === att.id));
						pagination.hasMoreBefore = Boolean(payload.hasMoreBefore) && !allItemsAlreadyExist;
						if (payload.oldestFetched !== undefined) {
							pagination.oldestFetched =
								pagination.oldestFetched !== undefined
									? Math.min(pagination.oldestFetched, payload.oldestFetched)
									: payload.oldestFetched;
						}
						if (payload.emptyOlderPagesCount !== undefined) {
							pagination.emptyOlderPages[mediaFilter] = payload.emptyOlderPagesCount;
						}
						if (!pagination.hasMoreBefore) {
							pagination.audio.exhausted = true;
						}
					} else if (direction === 'after') {
						const allItemsAlreadyExist =
							attachments.length > 0 &&
							attachments.every((att) => channelGallery.attachments.some((existing) => existing.id && existing.id === att.id));
						pagination.hasMoreAfter = Boolean(payload.hasMoreAfter) && !allItemsAlreadyExist;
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

				pagination.isLoading = false;
				pagination.audio.isLoading = false;
				channelGallery.cache = partial ? undefined : createCacheMetadata(GALLERY_CACHED_TIME);
				state.loadingStatus = 'loaded';
			})
			.addCase(fetchGalleryAttachments.rejected, (state: GalleryState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;

				const { channelId } = action.meta.arg;
				if (state.galleryByChannel[channelId]) {
					state.galleryByChannel[channelId].pagination.isLoading = false;
					const audio = state.galleryByChannel[channelId].pagination.audio;
					if (audio) {
						audio.isLoading = false;
						if (action.meta.arg.mediaFilter === 'audio') {
							audio.failed = true;
						}
					}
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
