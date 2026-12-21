import { configureStore } from '@reduxjs/toolkit';
import { GALLERY_FEATURE_KEY, fetchGalleryAttachments, galleryActions, galleryReducer, selectGalleryAttachmentsByChannel } from './gallery.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	ETypeLinkMedia: { IMAGE_PREFIX: 'image', VIDEO_PREFIX: 'video' }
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

describe('gallery slice live updates (ASTRA-F1-01)', () => {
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
		expect(list).toHaveBeenCalledTimes(7);
		expect(store.getState().gallery.galleryByChannel['audio-ch'].cache).toBeUndefined();
	});

	it('loads older voice recordings and soundboard audio', async () => {
		const list = jest.fn(async (_session, _clan, _channel, fileType) => ({
			attachments: ['audio/mp3', 'audio/mpeg'].includes(fileType)
				? [{ ...makeAttachment(fileType === 'audio/mp3' ? 1 : 2), filetype: fileType }]
				: []
		}));
		const store = setupGalleryStore(list);
		await store.dispatch(fetchGalleryAttachments({ clanId: 'clan-1', channelId: 'audio-ch', mediaFilter: 'audio' }));
		expect(store.getState().gallery.galleryByChannel['audio-ch'].attachments.map((item) => item.filetype)).toEqual(['audio/mpeg', 'audio/mp3']);
	});

	it('replaces the previous tab and resets pagination on a partial initial audio load', async () => {
		const list = jest.fn(async (_session, _clan, _channel, fileType) => {
			if (fileType === 'audio/webm;codecs=opus') throw new Error('network error');
			return {
				attachments: fileType === 'image' ? [makeAttachment(1)] : fileType === 'audio' ? [{ ...makeAttachment(2), filetype: 'audio' }] : []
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
});
