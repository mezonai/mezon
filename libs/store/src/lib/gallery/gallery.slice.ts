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
export const GALLERY_EMPTY_PAGE_CHAIN = 5;

// listChannelAttachments filters filetype exactly when non-empty; Video and Audio query their dedicated server feeds first
// and fall back to the shared ("") channel attachment feed once exhausted so legacy MIME types remain reachable.
const VIDEO_GALLERY_FILE_TYPES = ['video'];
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
	newestFetched?: number;
	emptyOlderPages?: Partial<Record<MediaFilterType, number>>;
	audio?: AudioFeedState;
	video?: AudioFeedState;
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
			epoch?: number;
			requests?: Record<string, number>;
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
	mode: 'shared' | 'audio' | 'video';
	hasMoreBefore?: boolean;
	hasMoreAfter?: boolean;
	oldestFetched?: number;
	newestFetched?: number;
	emptyOlderPagesCount?: number;
	feedOldest?: number;
	feedExhausted?: boolean;
	feedFailed?: boolean;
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
	newestFetched: undefined,
	emptyOlderPages: {},
	audio: DEFAULT_AUDIO_FEED,
	video: DEFAULT_AUDIO_FEED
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

export const olderPageCursor = (oldest: number): number => oldest;

export const olderPageHasMore = (rawCount: number, limit: number, previousOldest: number | undefined, pageOldest: number | undefined): boolean =>
	initialPageHasMore(rawCount, limit) && pageOldest !== undefined && (previousOldest === undefined || pageOldest < previousOldest);

export const keepsPagingPastEmptyPage = (added: number, hasMoreBefore: boolean, emptyPages: number): boolean =>
	added === 0 && hasMoreBefore && emptyPages < GALLERY_EMPTY_PAGE_CHAIN;

const getRawPageBounds = (rawAttachments: Array<{ create_time_seconds?: number | string }>) => {
	let oldest: number | undefined;
	let newest: number | undefined;
	for (const att of rawAttachments) {
		const ts = Number(att.create_time_seconds);
		if (Number.isFinite(ts) && ts > 0) {
			if (oldest === undefined || ts < oldest) oldest = ts;
			if (newest === undefined || ts > newest) newest = ts;
		}
	}
	return { oldest, newest };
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
			const hasOnlyFromDate = after !== undefined && before === undefined;
			const isForward = direction === 'after' || (direction === 'initial' && hasOnlyFromDate);
			const dedicatedMode: 'audio' | 'video' | null = mediaFilter === 'audio' || mediaFilter === 'video' ? mediaFilter : null;
			const feedState = (dedicatedMode ? existingChannel?.pagination[dedicatedMode] : undefined) ?? DEFAULT_AUDIO_FEED;
			const useDedicatedFeed =
				dedicatedMode !== null && (direction === 'initial' || ((direction === 'before' || direction === 'after') && !feedState.exhausted));

			if (useDedicatedFeed && dedicatedMode) {
				const feedBefore = direction === 'before' && feedState.oldest !== undefined ? olderPageCursor(feedState.oldest) : before;
				const fileTypes = dedicatedMode === 'audio' ? AUDIO_GALLERY_FILE_TYPES : VIDEO_GALLERY_FILE_TYPES;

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
							feedBefore,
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
				let anyFullPage = false;
				const seenIds = new Set<string>();
				const rawFeedItems: AttachmentEntity[] = [];

				for (const response of responses) {
					const page = (response.attachments ?? []) as AttachmentEntity[];
					if (initialPageHasMore(page.length, limit)) {
						anyFullPage = true;
						const { oldest: pageMin } = getRawPageBounds(page);
						if (!isForward && pageMin !== undefined && (nextOldest === undefined || pageMin > nextOldest)) {
							nextOldest = pageMin;
						}
					}
					for (const att of page) {
						const key = att.id ? `id:${att.id}` : `msg:${att.message_id ?? ''}:${att.url ?? ''}`;
						if (seenIds.has(key)) continue;
						seenIds.add(key);
						rawFeedItems.push(att);
					}
				}

				const lastOldest = direction === 'initial' ? undefined : feedState.oldest;
				const feedExhausted =
					!partial && (isForward ? !anyFullPage : nextOldest === undefined || (lastOldest !== undefined && nextOldest >= lastOldest));
				const resolvedOldest = isForward ? lastOldest : (nextOldest ?? lastOldest);

				const mappedItems = rawFeedItems
					.filter((att) => matchesGalleryMediaFilter(att, dedicatedMode))
					.filter((att) => isForward || feedExhausted || resolvedOldest === undefined || getAttachmentTimestamp(att) >= resolvedOldest)
					.map((att) => mapToGalleryEntity(att, channelId, clanId));

				mappedItems.sort(compareAttachmentsDescending);

				return {
					attachments: mappedItems,
					channelId,
					direction,
					fromCache: false,
					partial,
					mode: dedicatedMode,
					feedOldest: resolvedOldest,
					feedExhausted,
					feedFailed: partial,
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
			let previousNewest = isReset ? undefined : existingChannel?.pagination.newestFetched;
			let currentBefore =
				direction === 'before'
					? before !== undefined
						? before
						: previousOldest !== undefined
							? olderPageCursor(previousOldest)
							: undefined
					: before;
			let currentAfter = direction === 'after' ? (after ?? previousNewest) : after;
			let emptyPages = isReset ? 0 : (existingChannel?.pagination.emptyOlderPages?.[mediaFilter] ?? 0);

			const accumulated: AttachmentEntity[] = [];
			let hasMoreBefore = isReset ? !hasOnlyFromDate : (existingChannel?.pagination.hasMoreBefore ?? true);
			let hasMoreAfter = isReset ? hasOnlyFromDate : (existingChannel?.pagination.hasMoreAfter ?? true);
			let fromCache = false;
			let step = 0;
			let shouldContinue = true;

			while (shouldContinue) {
				if (step > 0) {
					const live = (thunkAPI.getState() as { [GALLERY_FEATURE_KEY]?: GalleryState })[GALLERY_FEATURE_KEY]?.galleryByChannel[channelId];
					if (live?.epoch && live.requests?.[thunkAPI.requestId] !== live.epoch) break;
				}
				const response = await fetchChannelAttachmentsCached(
					thunkAPI.getState,
					mezon,
					clanId,
					channelId,
					'',
					undefined,
					limit,
					currentBefore,
					currentAfter,
					noCache || step > 0
				);

				fromCache = step === 0 && Boolean(response.fromCache);
				const rawList = (response.attachments ?? []) as AttachmentEntity[];
				const rawCount = rawList.length;
				const { oldest: pageOldest, newest: pageNewest } = getRawPageBounds(rawList);

				const mappedPage = rawList.filter((att) => isGalleryItem(att)).map((att) => mapToGalleryEntity(att, channelId, clanId));

				let addedForFilter = 0;
				for (const item of mappedPage) {
					const idKey = item.id ? `id:${item.id}` : '';
					const urlKey = item.url ? `url:${item.url}` : '';
					const isKnown = (idKey && knownKeys.has(idKey)) || (!idKey && urlKey && knownKeys.has(urlKey));
					if (!isKnown) {
						if (idKey) knownKeys.add(idKey);
						if (urlKey) knownKeys.add(urlKey);
						accumulated.push(item);
						if (matchesGalleryMediaFilter(item, mediaFilter)) {
							addedForFilter += 1;
						}
					}
				}

				if (fromCache) {
					break;
				}

				const nextOldest =
					previousOldest !== undefined && pageOldest !== undefined ? Math.min(previousOldest, pageOldest) : (pageOldest ?? previousOldest);
				const nextNewest =
					previousNewest !== undefined && pageNewest !== undefined ? Math.max(previousNewest, pageNewest) : (pageNewest ?? previousNewest);

				if (isForward) {
					if (isReset && step === 0) {
						hasMoreAfter = initialPageHasMore(rawCount, limit);
					} else {
						hasMoreAfter =
							initialPageHasMore(rawCount, limit) &&
							pageNewest !== undefined &&
							(previousNewest === undefined || pageNewest > previousNewest);
					}
					previousOldest = nextOldest;
					previousNewest = nextNewest;
					emptyPages = addedForFilter === 0 ? emptyPages + 1 : 0;
					step += 1;

					if (!keepsPagingPastEmptyPage(addedForFilter, hasMoreAfter, emptyPages) || pageNewest === undefined) {
						shouldContinue = false;
					} else {
						currentAfter = pageNewest;
					}
				} else {
					if (isReset && step === 0) {
						hasMoreBefore = initialPageHasMore(rawCount, limit);
					} else {
						hasMoreBefore = olderPageHasMore(rawCount, limit, previousOldest, pageOldest);
					}
					previousOldest = nextOldest;
					previousNewest = nextNewest;
					emptyPages = addedForFilter === 0 ? emptyPages + 1 : 0;
					step += 1;

					if (!keepsPagingPastEmptyPage(addedForFilter, hasMoreBefore, emptyPages) || pageOldest === undefined) {
						shouldContinue = false;
					} else {
						currentBefore = olderPageCursor(pageOldest);
					}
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
				newestFetched: previousNewest,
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
		newestFetched: undefined as number | undefined,
		emptyOlderPages: {} as Partial<Record<MediaFilterType, number>>,
		audio: { ...DEFAULT_AUDIO_FEED },
		video: { ...DEFAULT_AUDIO_FEED }
	},
	epoch: 0,
	requests: {} as Record<string, number>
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
			const channelGallery = state.galleryByChannel[channelId];
			if (channelGallery) {
				channelGallery.attachments = [];
				channelGallery.pagination.oldestFetched = undefined;
				channelGallery.pagination.newestFetched = undefined;
				channelGallery.pagination.emptyOlderPages = {};
				channelGallery.pagination.audio = { ...DEFAULT_AUDIO_FEED };
				channelGallery.pagination.video = { ...DEFAULT_AUDIO_FEED };
				channelGallery.epoch = (channelGallery.epoch ?? 0) + 1;
				channelGallery.requests = {};
			}
		},

		resetGalleryPagination: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;
			if (!state.galleryByChannel[channelId]) {
				state.galleryByChannel[channelId] = getInitialChannelGalleryState();
			}
			const channelGallery = state.galleryByChannel[channelId];
			channelGallery.pagination.hasMoreBefore = true;
			channelGallery.pagination.hasMoreAfter = true;
			channelGallery.pagination.oldestFetched = undefined;
			channelGallery.pagination.newestFetched = undefined;
			channelGallery.pagination.emptyOlderPages = {};
			channelGallery.pagination.audio = { ...DEFAULT_AUDIO_FEED };
			channelGallery.pagination.video = { ...DEFAULT_AUDIO_FEED };
			channelGallery.epoch = (channelGallery.epoch ?? 0) + 1;
			channelGallery.requests = {};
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
				const channelGallery = state.galleryByChannel[channelId];
				if (direction === 'initial') {
					channelGallery.epoch = (channelGallery.epoch ?? 0) + 1;
					channelGallery.requests = {};
				} else if (!channelGallery.epoch) {
					channelGallery.epoch = 1;
				}
				(channelGallery.requests ??= {})[action.meta.requestId] = channelGallery.epoch;

				const pagination = channelGallery.pagination;
				const audioFeed = (pagination.audio ??= { ...DEFAULT_AUDIO_FEED });
				const videoFeed = (pagination.video ??= { ...DEFAULT_AUDIO_FEED });
				if (mediaFilter === 'audio' || mediaFilter === 'video') {
					const feed = mediaFilter === 'audio' ? audioFeed : videoFeed;
					if (direction === 'initial' || ((direction === 'before' || direction === 'after') && !feed.exhausted)) {
						feed.isLoading = true;
					}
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
				if (channelGallery.epoch) {
					const reqEpoch = channelGallery.requests?.[action.meta.requestId];
					delete channelGallery.requests?.[action.meta.requestId];
					if (reqEpoch !== channelGallery.epoch) return;
				}
				const stillLoading = Boolean(channelGallery.requests && Object.keys(channelGallery.requests).length > 0);
				const pagination = channelGallery.pagination;
				const audioFeed = (pagination.audio ??= { ...DEFAULT_AUDIO_FEED });
				const videoFeed = (pagination.video ??= { ...DEFAULT_AUDIO_FEED });
				const emptyOlderPages = (pagination.emptyOlderPages ??= {});

				if (mode === 'audio' || mode === 'video') {
					const feed = mode === 'audio' ? audioFeed : videoFeed;
					feed.isLoading = false;
					feed.failed = Boolean(payload.feedFailed);
					feed.exhausted = Boolean(payload.feedExhausted);
					if (direction !== 'after') {
						feed.oldest = payload.feedOldest;
					}

					if (direction === 'initial') {
						const hasOnlyFromDate = action.meta.arg.after !== undefined && action.meta.arg.before === undefined;
						channelGallery.attachments = [...attachments].sort(compareAttachmentsDescending);
						pagination.oldestFetched = undefined;
						pagination.newestFetched = undefined;
						pagination.emptyOlderPages = {};
						pagination.hasMoreBefore = !hasOnlyFromDate;
						pagination.hasMoreAfter = hasOnlyFromDate;
						channelGallery.cache = undefined;
					} else {
						if (direction === 'after' && attachments.length > 0) {
							const allItemsAlreadyExist = attachments.every((att) =>
								channelGallery.attachments.some((existing) => existing.id && existing.id === att.id)
							);
							if (allItemsAlreadyExist) feed.exhausted = true;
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

					pagination.isLoading = stillLoading;
					if (partial) channelGallery.cache = undefined;
					state.loadingStatus = stillLoading ? 'loading' : 'loaded';
					return;
				}

				if (direction === 'initial' && !fromCache) {
					channelGallery.attachments = [...attachments].sort(compareAttachmentsDescending);
					pagination.hasMoreBefore = payload.hasMoreBefore ?? true;
					pagination.hasMoreAfter = payload.hasMoreAfter ?? false;
					pagination.oldestFetched = payload.oldestFetched;
					pagination.newestFetched = payload.newestFetched;
					pagination.emptyOlderPages = payload.emptyOlderPagesCount ? { [mediaFilter]: payload.emptyOlderPagesCount } : {};
					const exhausted = !(pagination.hasMoreBefore || pagination.hasMoreAfter);
					pagination.audio = { isLoading: false, exhausted, failed: false, oldest: undefined };
					pagination.video = { isLoading: false, exhausted, failed: false, oldest: undefined };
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
							emptyOlderPages[mediaFilter] = payload.emptyOlderPagesCount;
						}
						if (!pagination.hasMoreBefore) {
							audioFeed.exhausted = true;
							videoFeed.exhausted = true;
						}
					} else if (direction === 'after') {
						const allItemsAlreadyExist =
							attachments.length > 0 &&
							attachments.every((att) => channelGallery.attachments.some((existing) => existing.id && existing.id === att.id));
						pagination.hasMoreAfter = Boolean(payload.hasMoreAfter) && !allItemsAlreadyExist;
						if (payload.newestFetched !== undefined) {
							pagination.newestFetched =
								pagination.newestFetched !== undefined
									? Math.max(pagination.newestFetched, payload.newestFetched)
									: payload.newestFetched;
						}
						if (payload.emptyOlderPagesCount !== undefined) {
							emptyOlderPages[mediaFilter] = payload.emptyOlderPagesCount;
						}
						if (!pagination.hasMoreAfter && !pagination.hasMoreBefore) {
							audioFeed.exhausted = true;
							videoFeed.exhausted = true;
						}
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

				pagination.isLoading = stillLoading;
				if (!stillLoading) {
					pagination.audio.isLoading = false;
					pagination.video.isLoading = false;
				}
				channelGallery.cache = partial ? undefined : createCacheMetadata(GALLERY_CACHED_TIME);
				state.loadingStatus = stillLoading ? 'loading' : 'loaded';
			})
			.addCase(fetchGalleryAttachments.rejected, (state: GalleryState, action) => {
				const { channelId, mediaFilter } = action.meta.arg;
				const channelGallery = channelId ? state.galleryByChannel[channelId] : undefined;
				if (channelGallery?.epoch) {
					const reqEpoch = channelGallery.requests?.[action.meta.requestId];
					delete channelGallery.requests?.[action.meta.requestId];
					if (reqEpoch !== channelGallery.epoch) return;
				}
				const stillLoading = Boolean(channelGallery?.requests && Object.keys(channelGallery.requests).length > 0);
				state.loadingStatus = stillLoading ? 'loading' : 'error';
				state.error = action.error.message;

				if (channelGallery) {
					channelGallery.pagination.isLoading = stillLoading;
					const feed = mediaFilter === 'audio' || mediaFilter === 'video' ? channelGallery.pagination[mediaFilter] : undefined;
					if (feed) {
						feed.isLoading = false;
						feed.failed = true;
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
