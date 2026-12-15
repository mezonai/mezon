import { configureStore } from '@reduxjs/toolkit';
import type { SearchMessageEntity } from './searchmessage.slice';
import {
	SEARCH_MESSAGES_FEATURE_KEY,
	fetchListSearchMessage,
	initialSearchMessageState,
	searchMessageReducer,
	searchMessagesActions,
	selectAllMessageSearch,
	selectTotalResultSearchMessage
} from './searchmessage.slice';

const mockSearchMessage = jest.fn();
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSession: async () => ({ client: { searchMessage: mockSearchMessage }, session: {} })
}));

const CHANNEL = '1767478432163199777';

const message = (id: string): SearchMessageEntity => ({ id, message_id: id, channel_id: CHANNEL }) as SearchMessageEntity;

const fulfilled = (searchMessage: SearchMessageEntity[], isMobile = false, channelId = CHANNEL) =>
	fetchListSearchMessage.fulfilled({ searchMessage, isMobile, channelId }, 'request-id', {});

const ids = (state: typeof initialSearchMessageState, channelId = CHANNEL) => state.byChannels[channelId]?.entities.ids;

const createStore = () => configureStore({ reducer: { [SEARCH_MESSAGES_FEATURE_KEY]: searchMessageReducer } });

beforeEach(() => {
	mockSearchMessage.mockReset();
});

describe('fetchListSearchMessage.fulfilled', () => {
	it('stores results when the channel bucket does not exist yet', () => {
		const state = searchMessageReducer(initialSearchMessageState, fulfilled([message('100'), message('101')]));
		expect(ids(state)).toEqual(['100', '101']);
	});

	it('appends results on mobile when the channel bucket does not exist yet', () => {
		const state = searchMessageReducer(initialSearchMessageState, fulfilled([message('100')], true));
		expect(ids(state)).toEqual(['100']);
	});

	it('replaces previous results on desktop', () => {
		let state = searchMessageReducer(initialSearchMessageState, fulfilled([message('100'), message('101')]));
		state = searchMessageReducer(state, fulfilled([message('200')]));
		expect(ids(state)).toEqual(['200']);
	});

	it('keeps previous results and appends new ones on mobile', () => {
		let state = searchMessageReducer(initialSearchMessageState, fulfilled([message('100')], true));
		state = searchMessageReducer(state, fulfilled([message('200')], true));
		expect(ids(state)).toEqual(['100', '200']);
	});

	it('keeps other channel buckets untouched', () => {
		let state = searchMessageReducer(initialSearchMessageState, fulfilled([message('100')], false, 'other-channel'));
		state = searchMessageReducer(state, fulfilled([message('200')]));
		expect(ids(state, 'other-channel')).toEqual(['100']);
		expect(ids(state)).toEqual(['200']);
	});
});

describe('add', () => {
	it('stores the message when the channel bucket does not exist yet', () => {
		const state = searchMessageReducer(initialSearchMessageState, searchMessagesActions.add({ channelId: CHANNEL, message: message('100') }));
		expect(ids(state)).toEqual(['100']);
	});

	it('adds to an existing channel bucket', () => {
		let state = searchMessageReducer(initialSearchMessageState, searchMessagesActions.add({ channelId: CHANNEL, message: message('100') }));
		state = searchMessageReducer(state, searchMessagesActions.add({ channelId: CHANNEL, message: message('101') }));
		expect(ids(state)).toEqual(['100', '101']);
	});
});

describe('fetchListSearchMessage thunk', () => {
	const search = (store: ReturnType<typeof createStore>) =>
		store.dispatch(fetchListSearchMessage({ filters: [{ field_name: 'channel_id', field_value: CHANNEL }] }));

	it('stores results and total on the first search of a channel', async () => {
		mockSearchMessage.mockResolvedValue({
			total: 2,
			messages: [
				{ message_id: '100', channel_id: CHANNEL, content: '{"t":"a"}' },
				{ message_id: '101', channel_id: CHANNEL, content: '{"t":"b"}' }
			]
		});
		const store = createStore();
		await search(store);

		expect(selectAllMessageSearch(store.getState(), CHANNEL).map((m) => m.id)).toEqual(['100', '101']);
		expect(selectTotalResultSearchMessage(store.getState(), CHANNEL)).toBe(2);
	});

	it('returns an empty list when the API has no messages', async () => {
		mockSearchMessage.mockResolvedValue({ total: 0 });
		const store = createStore();
		await search(store);

		expect(selectAllMessageSearch(store.getState(), CHANNEL)).toEqual([]);
		expect(selectTotalResultSearchMessage(store.getState(), CHANNEL)).toBe(0);
	});
});
