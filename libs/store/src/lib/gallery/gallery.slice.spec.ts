import { configureStore } from '@reduxjs/toolkit';
import {
	AUDIO_GALLERY_FILE_TYPES,
	GALLERY_EMPTY_PAGE_CHAIN,
	GALLERY_FEATURE_KEY,
	fetchGalleryAttachments,
	galleryActions,
	galleryReducer,
	selectGalleryAttachmentsByChannel,
	selectGalleryPaginationByChannel
} from './gallery.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	ETypeLinkMedia: { IMAGE_PREFIX: 'image', VIDEO_PREFIX: 'video', VIDEO_TS_FILE: 'vnd.dlna.mpeg-tts' }
}));
jest.mock('../cache-metadata', () => ({
	createApiKey: (...args: unknown[]) => args.join(':'),
	createCacheMetadata: () => ({ lastFetched: Date.now(), expiresAt: Date.now() + 60_000 }),
	isCacheValid: () => true,
	markApiFirstCalled: jest.fn(),
	shouldForceApiCall: () => true
}));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(async (ctx: unknown) => ctx),
	getMezonCtx: ({ extra }: { extra: { mezon: unknown } }) => extra.mezon
}));

function makeAttachment(seq: number, messageId = `msg-${seq}`) {
	return {
		id: `att-${seq}`,
		url: `https://cdn.example/${seq}.png`,
		filetype: 'image/png',
		message_id: messageId,
		create_time_seconds: seq * 10
	};
}

function setupGalleryStore(listChannelAttachments = jest.fn()) {
	const mezon = { client: { listChannelAttachments }, session: {} };
	return configureStore({
		reducer: { [GALLERY_FEATURE_KEY]: galleryReducer },
		middleware: (defaults) => defaults({ thunk: { extraArgument: { mezon } }, serializableCheck: false })
	});
}

describe('gallery slice (Desktop parity & live updates)', () => {
	it('loads pre-August legacy MIME types and URL-extension media in a single unfiltered ("") request while excluding stickers and .ts files', async () => {
		const list = jest.fn(async (_session, _clan, _channel, fileType: string) => {
			expect(fileType).toBe('');
			return {
				attachments: [
					{ id: 'aug21', url: 'https://cdn.example/aug21.jpg', filetype: 'image', message_id: 'm1', create_time_seconds: 500 },
					{ id: 'aug20-jpeg', url: 'https://cdn.example/aug20.jpeg', filetype: 'IMAGE/JPEG', message_id: 'm2', create_time_seconds: 400 },
					{ id: 'aug10-jpg', url: 'https://cdn.example/aug10.jpg', filetype: 'image/jpg', message_id: 'm3', create_time_seconds: 350 },
					{
						id: 'jul-octet',
						url: 'https://cdn.example/checkin.png',
						filetype: 'application/octet-stream',
						message_id: 'm4',
						create_time_seconds: 300
					},
					{ id: 'jul-mov', url: 'https://cdn.example/clip.mov', filetype: 'video/quicktime', message_id: 'm5', create_time_seconds: 250 },
					{ id: 'sticker-1', url: 'https://cdn.example/stickers/7.webp', filetype: 'sticker', message_id: 'm6', create_time_seconds: 450 },
					{
						id: 'ts-source',
						url: 'https://cdn.example/app.ts',
						filetype: 'video/vnd.dlna.mpeg-tts',
						message_id: 'm7',
						create_time_seconds: 420
					}
				]
			};
		});

		const store = setupGalleryStore(list);
		await store.dispatch(
			fetchGalleryAttachments({
				clanId: 'clan-1',
				channelId: 'checkin-ch',
				mediaFilter: 'image',
				direction: 'initial',
				noCache: true
			})
		);

		expect(list).toHaveBeenCalledTimes(1);
		const saved = selectGalleryAttachmentsByChannel(store.getState(), 'checkin-ch');
		expect(saved.map((att) => att.id)).toEqual(['aug21', 'aug20-jpeg', 'aug10-jpg', 'jul-octet', 'jul-mov']);
		expect(saved.find((att) => att.id === 'jul-mov')?.isVideo).toBe(true);
		// Since rawCount (7) < limit (50), AudioFeed is marked exhausted immediately without needing 15 extra requests.
		expect(selectGalleryPaginationByChannel(store.getState(), 'checkin-ch').audio?.exhausted).toBe(true);
	});

	it('pages past sticker-only pages and loads all 251 photos when one message has 50 photos sharing a second', async () => {
		const takeWholeSecondPage = <T extends { create_time_seconds: number }>(eligible: T[], limit: number) => {
			if (eligible.length <= limit) return eligible;
			const boundaryTs = eligible[limit - 1].create_time_seconds;
			let end = limit;
			while (end < eligible.length && eligible[end].create_time_seconds === boundaryTs) end += 1;
			return eligible.slice(0, end);
		};

		const rows = [
			{ id: '10', url: 'https://cdn.example/10.png', filetype: 'image/png', message_id: 'm10', create_time_seconds: 100 },
			{ id: '9', url: 'https://cdn.example/s9.webp', filetype: 'sticker', message_id: 'm9', create_time_seconds: 90 },
			{ id: '8', url: 'https://cdn.example/s8.webp', filetype: 'sticker', message_id: 'm8', create_time_seconds: 89 },
			{ id: '7', url: 'https://cdn.example/s7.webp', filetype: 'sticker', message_id: 'm7', create_time_seconds: 88 },
			{ id: '12', url: 'https://cdn.example/s12.webp', filetype: 'sticker', message_id: 'm12', create_time_seconds: 87 },
			{ id: '6', url: 'https://cdn.example/doc.pdf', filetype: 'application/pdf', message_id: 'm6', create_time_seconds: 80 },
			{ id: '5', url: 'https://cdn.example/5.jpeg', filetype: 'image/jpeg', message_id: 'm6', create_time_seconds: 80 },
			{ id: '4', url: 'https://cdn.example/4.jpg', filetype: 'image/jpg', message_id: 'm4', create_time_seconds: 70 }
		];
		const list = jest.fn(async (_session, _clan, _channel, _fileType, _state, limit = 3, before?: number) => ({
			attachments: takeWholeSecondPage(
				rows.filter((row) => before === undefined || row.create_time_seconds < before),
				limit
			)
		}));
		const store = setupGalleryStore(list);

		await store.dispatch(
			fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'ch', mediaFilter: 'image', limit: 3, direction: 'initial', noCache: true })
		);
		expect(selectGalleryPaginationByChannel(store.getState(), 'ch').oldestFetched).toBe(89);

		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'ch', mediaFilter: 'image', limit: 3, direction: 'before' }));
		expect(list).toHaveBeenNthCalledWith(2, expect.anything(), 'clan-1', 'ch', '', undefined, 3, 89, undefined);
		expect(selectGalleryAttachmentsByChannel(store.getState(), 'ch').map((att) => att.id)).toEqual(['10', '5']);

		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'ch', mediaFilter: 'image', limit: 3, direction: 'before' }));
		expect(selectGalleryAttachmentsByChannel(store.getState(), 'ch').map((att) => att.id)).toEqual(['10', '5', '4']);

		const burstRows = [
			{ ...makeAttachment(500), id: 'newest', create_time_seconds: 500 },
			...Array.from({ length: 50 }, (_, i) => ({ ...makeAttachment(400 + i, 'm-burst'), id: `b-${i}`, create_time_seconds: 400 })),
			...Array.from({ length: 200 }, (_, i) => ({ ...makeAttachment(399 - i), id: `o-${i}`, create_time_seconds: 399 - i }))
		];
		const burstStore = setupGalleryStore(
			jest.fn(async (_s, _c, _ch, _ft, _st, limit = 50, before?: number) => ({
				attachments: takeWholeSecondPage(
					burstRows.filter((row) => before === undefined || row.create_time_seconds < before),
					limit
				)
			}))
		);
		await burstStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'b', limit: 50, direction: 'initial', noCache: true }));
		while (selectGalleryPaginationByChannel(burstStore.getState(), 'b').hasMoreBefore) {
			await burstStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'b', limit: 50, direction: 'before' }));
		}
		expect(selectGalleryAttachmentsByChannel(burstStore.getState(), 'b')).toHaveLength(251);
	});

	it('stops automatic empty-page chaining after GALLERY_EMPTY_PAGE_CHAIN pages while keeping hasMoreBefore true', async () => {
		const nonMatchingRows = Array.from({ length: 40 }, (_, idx) => ({
			id: `doc-${idx}`,
			url: `https://cdn.example/doc-${idx}.pdf`,
			filetype: 'application/pdf',
			message_id: `mdoc-${idx}`,
			create_time_seconds: 1000 - idx
		}));

		const list = jest.fn(async (_session, _clan, _channel, _fileType, _state, limit = 2, before?: number) => ({
			attachments: nonMatchingRows.filter((row) => before === undefined || row.create_time_seconds < before).slice(0, limit)
		}));

		const store = setupGalleryStore(list);
		await store.dispatch(
			fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'docs-ch', mediaFilter: 'image', limit: 2, direction: 'initial', noCache: true })
		);

		expect(list).toHaveBeenCalledTimes(GALLERY_EMPTY_PAGE_CHAIN);
		expect(selectGalleryAttachmentsByChannel(store.getState(), 'docs-ch')).toEqual([]);
		expect(selectGalleryPaginationByChannel(store.getState(), 'docs-ch').hasMoreBefore).toBe(true);
	});

	it('keeps successful audio results when a recorded MIME type fails', async () => {
		const list = jest.fn(async (_session, _clan, _channel, fileType) => {
			if (fileType === 'audio/webm;codecs=opus') throw new Error('network error');
			return { attachments: fileType === 'audio' ? [{ ...makeAttachment(1), filetype: 'audio' }] : [] };
		});
		const store = setupGalleryStore(list);
		const result = await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'audio-ch', mediaFilter: 'audio' }));
		expect(fetchGalleryAttachments.fulfilled.match(result)).toBe(true);
		if (fetchGalleryAttachments.fulfilled.match(result)) {
			expect(result.payload.attachments).toHaveLength(1);
			expect(result.payload.partial).toBe(true);
		}
		expect(list).toHaveBeenCalledTimes(AUDIO_GALLERY_FILE_TYPES.length);
		expect(store.getState().gallery.galleryByChannel['audio-ch'].cache).toBeUndefined();
	});

	it('loads older voice recordings and soundboard audio and respects non-exhausted stream horizon', async () => {
		const list = jest.fn(async (_session, _clan, _channel, fileType, _state, limit = 2, before?: number) => {
			if (fileType === 'audio') {
				const items = [
					{ ...makeAttachment(30), id: 'a-300', filetype: 'audio', create_time_seconds: 300 },
					{ ...makeAttachment(20), id: 'a-200', filetype: 'audio', create_time_seconds: 200 },
					{ ...makeAttachment(18), id: 'a-180', filetype: 'audio', create_time_seconds: 180 },
					{ ...makeAttachment(15), id: 'a-150', filetype: 'audio', create_time_seconds: 150 }
				];
				return { attachments: items.filter((item) => before === undefined || item.create_time_seconds < before).slice(0, limit) };
			}
			if (fileType === 'audio/mpeg') {
				const items = [{ ...makeAttachment(10), id: 'mp3-100', filetype: 'audio/mpeg', create_time_seconds: 100 }];
				return { attachments: items.filter((item) => before === undefined || item.create_time_seconds < before).slice(0, limit) };
			}
			return { attachments: [] };
		});
		const store = setupGalleryStore(list);

		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'audio-ch', mediaFilter: 'audio', limit: 2 }));
		expect(selectGalleryAttachmentsByChannel(store.getState(), 'audio-ch').map((item) => item.id)).toEqual(['a-300', 'a-200']);
		expect(selectGalleryPaginationByChannel(store.getState(), 'audio-ch').audio?.exhausted).toBe(false);

		await store.dispatch(
			fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'audio-ch', mediaFilter: 'audio', limit: 2, direction: 'before' })
		);
		expect(selectGalleryAttachmentsByChannel(store.getState(), 'audio-ch').map((item) => item.id)).toEqual(['a-300', 'a-200', 'a-180', 'a-150']);
		expect(selectGalleryPaginationByChannel(store.getState(), 'audio-ch').audio?.exhausted).toBe(false);

		await store.dispatch(
			fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'audio-ch', mediaFilter: 'audio', limit: 2, direction: 'before' })
		);
		expect(selectGalleryAttachmentsByChannel(store.getState(), 'audio-ch').map((item) => item.id)).toEqual([
			'a-300',
			'a-200',
			'a-180',
			'a-150',
			'mp3-100'
		]);
		expect(selectGalleryPaginationByChannel(store.getState(), 'audio-ch').audio?.exhausted).toBe(true);
	});

	it('replaces the previous view and resets pagination on a partial initial audio load', async () => {
		const list = jest.fn(async (_session, _clan, _channel, fileType) => {
			if (fileType === 'audio/webm;codecs=opus') throw new Error('network error');
			return {
				attachments: fileType === '' ? [makeAttachment(1)] : fileType === 'audio' ? [{ ...makeAttachment(2), filetype: 'audio' }] : []
			};
		});
		const store = setupGalleryStore(list);
		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'ch', fileType: 'image' }));
		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'ch', fileType: 'image', direction: 'before', before: 10 }));
		expect(store.getState().gallery.galleryByChannel.ch.pagination.hasMoreBefore).toBe(false);
		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'ch', mediaFilter: 'audio' }));
		const gallery = store.getState().gallery.galleryByChannel.ch;
		expect(gallery.attachments.map((item) => item.filetype)).toEqual(['audio']);
		expect(gallery.pagination.hasMoreBefore).toBe(true);
		expect(gallery.cache).toBeUndefined();
	});

	it('rejects audio loading if all MIME type requests fail', async () => {
		const list = jest.fn().mockRejectedValue(new Error('network error'));
		const store = setupGalleryStore(list);
		const result = await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'audio-ch', mediaFilter: 'audio' }));
		expect(fetchGalleryAttachments.rejected.match(result)).toBe(true);
	});

	it('ignores live incoming media for channels whose gallery has never been opened', () => {
		const store = setupGalleryStore();
		store.dispatch(
			galleryActions.addGalleryAttachments({
				channelId: 'unopened-ch',
				attachments: [makeAttachment(1) as never]
			})
		);

		expect(store.getState().gallery.galleryByChannel['unopened-ch']).toBeUndefined();
		expect(selectGalleryAttachmentsByChannel(store.getState(), 'unopened-ch')).toEqual([]);
	});

	it('inserts live attachments in descending timestamp order without sorting the whole array or mutating on duplicates', async () => {
		const initial = Array.from({ length: 300 }, (_, idx) => makeAttachment(300 - idx));
		const store = setupGalleryStore(jest.fn().mockResolvedValue({ attachments: initial }));

		await store.dispatch(
			fetchGalleryAttachments({
				clanId: 'clan-1',
				channelId: 'open-ch',
				direction: 'initial',
				noCache: true
			})
		);

		const sortSpy = jest.spyOn(Array.prototype, 'sort');
		try {
			const beforeDup = store.getState().gallery.galleryByChannel['open-ch'].attachments;
			store.dispatch(
				galleryActions.addGalleryAttachments({
					channelId: 'open-ch',
					attachments: [{ ...makeAttachment(250), id: '' } as never]
				})
			);
			expect(sortSpy).not.toHaveBeenCalled();
			expect(store.getState().gallery.galleryByChannel['open-ch'].attachments).toBe(beforeDup);

			// Newest item lands at index 0 without full sort.
			store.dispatch(
				galleryActions.addGalleryAttachments({
					channelId: 'open-ch',
					attachments: [makeAttachment(301) as never]
				})
			);
			expect(sortSpy).not.toHaveBeenCalled();
			const afterNewest = store.getState().gallery.galleryByChannel['open-ch'].attachments;
			expect(afterNewest).toHaveLength(301);
			expect(afterNewest[0].url).toBe('https://cdn.example/301.png');

			// Out-of-order older timestamp inserts at the exact descending slot.
			const midOlder = { ...makeAttachment(1505), create_time_seconds: 1505 };
			store.dispatch(
				galleryActions.addGalleryAttachments({
					channelId: 'open-ch',
					attachments: [midOlder as never]
				})
			);
			expect(sortSpy).not.toHaveBeenCalled();
			const afterMid = store.getState().gallery.galleryByChannel['open-ch'].attachments;
			const insertedIdx = afterMid.findIndex((att) => att.url === midOlder.url);
			expect(afterMid[insertedIdx - 1].create_time_seconds).toBe(1510);
			expect(afterMid[insertedIdx + 1].create_time_seconds).toBe(1500);
		} finally {
			sortSpy.mockRestore();
		}
	});

	it('retains items scrolled past 500 on live additions and keeps removeGalleryAttachments consistent', async () => {
		const initial = Array.from({ length: 500 }, (_, idx) => makeAttachment(500 - idx));
		const store = setupGalleryStore(jest.fn().mockResolvedValue({ attachments: initial }));

		await store.dispatch(
			fetchGalleryAttachments({
				clanId: 'clan-1',
				channelId: 'open-ch',
				direction: 'initial',
				noCache: true
			})
		);

		store.dispatch(
			galleryActions.addGalleryAttachments({
				channelId: 'open-ch',
				attachments: [makeAttachment(501) as never, makeAttachment(502) as never]
			})
		);
		const afterLiveAdd = store.getState().gallery.galleryByChannel['open-ch'].attachments;
		expect(afterLiveAdd).toHaveLength(502);
		expect(afterLiveAdd[0].url).toBe('https://cdn.example/502.png');
		expect(afterLiveAdd.at(-1)?.url).toBe('https://cdn.example/1.png');

		// Deleting an unrelated message leaves array reference unchanged.
		store.dispatch(galleryActions.removeGalleryAttachments({ channelId: 'open-ch', messageId: 'non-existent' }));
		expect(store.getState().gallery.galleryByChannel['open-ch'].attachments).toBe(afterLiveAdd);

		// Deleting an existing message removes it and allows re-insertion of the same URL later.
		store.dispatch(galleryActions.removeGalleryAttachments({ channelId: 'open-ch', messageId: 'msg-502' }));
		expect(store.getState().gallery.galleryByChannel['open-ch'].attachments).toHaveLength(501);
		store.dispatch(
			galleryActions.addGalleryAttachments({
				channelId: 'open-ch',
				attachments: [makeAttachment(502) as never]
			})
		);
		expect(store.getState().gallery.galleryByChannel['open-ch'].attachments).toHaveLength(502);
		expect(store.getState().gallery.galleryByChannel['open-ch'].attachments[0].url).toBe('https://cdn.example/502.png');
	});

	it('keeps two distinct forwards sharing one URL on a paged load and removes only the deleted one', async () => {
		const listChannelAttachments = jest
			.fn()
			.mockResolvedValueOnce({ attachments: [{ ...makeAttachment(10), create_time_seconds: 100 }] })
			.mockResolvedValueOnce({
				attachments: [
					{
						id: 'fwd-1',
						url: 'https://cdn.example/shared.png',
						filetype: 'image/png',
						message_id: 'msg-fwd-1',
						create_time_seconds: 50
					},
					{
						id: 'fwd-2',
						url: 'https://cdn.example/shared.png',
						filetype: 'image/png',
						message_id: 'msg-fwd-2',
						create_time_seconds: 40
					}
				]
			});
		const store = setupGalleryStore(listChannelAttachments);

		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'open-ch', direction: 'initial', noCache: true }));
		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'open-ch', direction: 'before', before: 100 }));

		const afterPage = store.getState().gallery.galleryByChannel['open-ch'].attachments;
		expect(afterPage).toHaveLength(3);
		expect(afterPage.map((att) => att.id)).toEqual(['att-10', 'fwd-1', 'fwd-2']);

		store.dispatch(galleryActions.removeGalleryAttachments({ channelId: 'open-ch', messageId: 'msg-fwd-1' }));
		const afterDelete = store.getState().gallery.galleryByChannel['open-ch'].attachments;
		expect(afterDelete).toHaveLength(2);
		expect(afterDelete.map((att) => att.id)).toEqual(['att-10', 'fwd-2']);
	});

	it('recovers live updates after a failed initial fetch creates the channel gallery entry', async () => {
		const listChannelAttachments = jest.fn().mockRejectedValueOnce(new Error('network error'));
		const store = setupGalleryStore(listChannelAttachments);

		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'err-ch', direction: 'initial', noCache: true }));

		const entryAfterError = store.getState().gallery.galleryByChannel['err-ch'];
		expect(entryAfterError).toBeDefined();
		expect(entryAfterError.pagination.isLoading).toBe(false);
		expect(entryAfterError.cache).toBeUndefined();

		store.dispatch(
			galleryActions.addGalleryAttachments({
				channelId: 'err-ch',
				attachments: [makeAttachment(1) as never]
			})
		);

		const attachments = selectGalleryAttachmentsByChannel(store.getState(), 'err-ch');
		expect(attachments).toHaveLength(1);
		expect(attachments[0].id).toBe('att-1');
	});

	it('keeps descending order across after-fetch / live-socket races, equal-timestamp ties, and missing timestamps', async () => {
		let resolveAfter!: (value: unknown) => void;
		const afterPromise = new Promise((resolve) => {
			resolveAfter = resolve;
		});
		const listChannelAttachments = jest
			.fn()
			.mockResolvedValueOnce({ attachments: [{ ...makeAttachment(10), create_time_seconds: 100 }] })
			.mockReturnValueOnce(afterPromise);
		const store = setupGalleryStore(listChannelAttachments);

		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'race-ch', direction: 'initial', noCache: true }));

		const pendingAfter = store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'race-ch', direction: 'after', after: 100 }));

		store.dispatch(
			galleryActions.addGalleryAttachments({
				channelId: 'race-ch',
				attachments: [{ ...makeAttachment(12), create_time_seconds: 120 } as never]
			})
		);

		resolveAfter({ attachments: [{ ...makeAttachment(11), create_time_seconds: 110 }] });
		await pendingAfter;

		store.dispatch(
			galleryActions.addGalleryAttachments({
				channelId: 'race-ch',
				attachments: [{ ...makeAttachment(15), create_time_seconds: 115 } as never]
			})
		);

		expect(selectGalleryAttachmentsByChannel(store.getState(), 'race-ch').map((att) => att.create_time_seconds)).toEqual([120, 115, 110, 100]);

		// Ties remain stable and missing/zero timestamps stay last across initial, live, and paged loads.
		const tieInitial = [
			{ ...makeAttachment(1), id: 'missingA', create_time_seconds: undefined },
			{ ...makeAttachment(2), id: 'ts100a', create_time_seconds: 100 },
			{ ...makeAttachment(3), id: 'ts120', create_time_seconds: 120 },
			{ ...makeAttachment(4), id: 'ts100b', create_time_seconds: 100 },
			{ ...makeAttachment(5), id: 'missingB', create_time_seconds: 0 }
		];
		const tieBefore = [
			{ ...makeAttachment(7), id: 'ts100d', create_time_seconds: 100 },
			{ ...makeAttachment(8), id: 'ts90', create_time_seconds: 90 }
		];
		const tieStore = setupGalleryStore(
			jest.fn().mockResolvedValueOnce({ attachments: tieInitial }).mockResolvedValueOnce({ attachments: tieBefore })
		);

		await tieStore.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'tie-ch', direction: 'initial', noCache: true }));
		expect(selectGalleryAttachmentsByChannel(tieStore.getState(), 'tie-ch').map((att) => att.id)).toEqual([
			'ts120',
			'ts100a',
			'ts100b',
			'missingA',
			'missingB'
		]);

		tieStore.dispatch(
			galleryActions.addGalleryAttachments({
				channelId: 'tie-ch',
				attachments: [{ ...makeAttachment(6), id: 'ts100c', create_time_seconds: 100 } as never]
			})
		);
		expect(selectGalleryAttachmentsByChannel(tieStore.getState(), 'tie-ch').map((att) => att.id)).toEqual([
			'ts120',
			'ts100a',
			'ts100b',
			'ts100c',
			'missingA',
			'missingB'
		]);

		await tieStore.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'tie-ch', direction: 'before', before: 100 }));
		expect(selectGalleryAttachmentsByChannel(tieStore.getState(), 'tie-ch').map((att) => att.id)).toEqual([
			'ts120',
			'ts100a',
			'ts100b',
			'ts100c',
			'ts100d',
			'ts90',
			'missingA',
			'missingB'
		]);
	});

	it('keeps hasMoreAfter true with only a From date, ignores stale replies on reopen, and queries filetype video', async () => {
		// 1. From-only date filter loads all 252 photos via 'after' paging, and skips 60 PDFs in a row before 190 photos
		const asc = Array.from({ length: 252 }, (_, i) => ({ ...makeAttachment(i + 1), create_time_seconds: 1001 + i }));
		const fromStore = setupGalleryStore(
			jest.fn(async (_s, _c, _ch, _ft, _st, limit = 50, _before?: number, after = 0) => ({
				attachments: asc.filter((r) => r.create_time_seconds > after).slice(0, limit)
			}))
		);
		await fromStore.dispatch(
			fetchGalleryAttachments({ clanId: 'c', channelId: 'from', limit: 50, after: 1000, direction: 'initial', noCache: true })
		);
		expect(selectGalleryPaginationByChannel(fromStore.getState(), 'from').hasMoreAfter).toBe(true);
		while (selectGalleryPaginationByChannel(fromStore.getState(), 'from').hasMoreAfter) {
			const newest = selectGalleryPaginationByChannel(fromStore.getState(), 'from').newestFetched;
			await fromStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'from', limit: 50, after: newest, direction: 'after' }));
		}
		expect(selectGalleryAttachmentsByChannel(fromStore.getState(), 'from')).toHaveLength(252);

		const pdfsThenPhotos = [
			...Array.from({ length: 60 }, (_, i) => ({
				id: `pdf-${i + 1}`,
				url: `https://cdn.example/doc-${i + 1}.pdf`,
				filetype: 'application/pdf',
				message_id: `mpdf-${i + 1}`,
				create_time_seconds: 1001 + i
			})),
			...Array.from({ length: 190 }, (_, i) => ({ ...makeAttachment(i + 1), create_time_seconds: 1061 + i }))
		];
		const pdfStore = setupGalleryStore(
			jest.fn(async (_s, _c, _ch, _ft, _st, limit = 50, _before?: number, after = 0) => ({
				attachments: pdfsThenPhotos.filter((r) => r.create_time_seconds > after).slice(0, limit)
			}))
		);
		await pdfStore.dispatch(
			fetchGalleryAttachments({ clanId: 'c', channelId: 'pdf-from', limit: 50, after: 1000, direction: 'initial', noCache: true })
		);
		expect(selectGalleryAttachmentsByChannel(pdfStore.getState(), 'pdf-from')).toHaveLength(40);
		while (selectGalleryPaginationByChannel(pdfStore.getState(), 'pdf-from').hasMoreAfter) {
			const newest = selectGalleryPaginationByChannel(pdfStore.getState(), 'pdf-from').newestFetched;
			await pdfStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'pdf-from', limit: 50, after: newest, direction: 'after' }));
		}
		expect(selectGalleryAttachmentsByChannel(pdfStore.getState(), 'pdf-from')).toHaveLength(190);

		// 2. Stale older request reply after gallery reopen is ignored so oldestFetched is not lowered
		const photos = Array.from({ length: 150 }, (_, i) => ({ ...makeAttachment(150 - i), create_time_seconds: 150 - i }));
		let resolveLate!: (v: { attachments: typeof photos }) => void;
		let holdNext = false;
		const reopenStore = setupGalleryStore(
			jest.fn(async (_s, _c, _ch, _ft, _st, limit = 50, before?: number) => {
				if (holdNext) {
					holdNext = false;
					return new Promise((resolve) => {
						resolveLate = resolve;
					});
				}
				return { attachments: photos.filter((r) => before === undefined || r.create_time_seconds < before).slice(0, limit) };
			})
		);
		await reopenStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'r', limit: 50, direction: 'initial', noCache: true }));
		holdNext = true;
		const stale = reopenStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'r', limit: 50, direction: 'before' }));
		await reopenStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'r', limit: 50, direction: 'initial', noCache: true }));
		resolveLate({ attachments: photos.slice(100, 150) });
		await stale;
		expect(selectGalleryPaginationByChannel(reopenStore.getState(), 'r').oldestFetched).toBe(101);

		// 3. Dedicated filetype = 'video' query in a 1-video-per-300-photos channel takes 1 request
		const heavy = Array.from({ length: 905 }, (_, i) => ({
			...makeAttachment(1000 - i),
			filetype: i > 0 && i % 300 === 0 ? 'video' : 'image',
			create_time_seconds: 1000 - i
		}));
		const heavyList = jest.fn(async (_s, _c, _ch, ft, _st, limit = 50, before?: number) => ({
			attachments: (ft ? heavy.filter((r) => r.filetype === ft) : heavy)
				.filter((r) => before === undefined || r.create_time_seconds < before)
				.slice(0, limit)
		}));
		const heavyStore = setupGalleryStore(heavyList);
		await heavyStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'v', limit: 50, direction: 'initial', noCache: true }));
		heavyList.mockClear();
		await heavyStore.dispatch(fetchGalleryAttachments({ clanId: 'c', channelId: 'v', mediaFilter: 'video', limit: 50, direction: 'before' }));
		expect(heavyList).toHaveBeenCalledTimes(1);
		expect(heavyList.mock.calls[0][3]).toBe('video');
		expect(selectGalleryAttachmentsByChannel(heavyStore.getState(), 'v').filter((a) => a.isVideo)).toHaveLength(3);
	});
});
