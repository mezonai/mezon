/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, render } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import SearchInput from './SearchInput';

type Row = { id: string; display: string };
type Search = (search: string, callback: (rows: Row[]) => void) => void;
type Found = { id: string; username: string; display_name?: string; clan_nick?: string };

const mockSearches: Record<string, Search> = {};
const mockOnAdd: Record<string, (id: string, display: string) => void> = {};
let mockKeyDown: (event: { key: string }) => void = () => undefined;
let mockPicker: Component<object, { suggestions: object; focusIndex: number }> & { _queryId: number };
const mockEnter = jest.fn();
const mockLoaded = [
	{ id: 'near', display: 'Rolf Local', username: 'rolf' },
	{ id: 'other', display: 'Someone', username: 'someone' }
];
const mockRequests: Array<{ clanId: string; channelId: string; text: string }> = [];
const mockUpserts: unknown[] = [];
let mockCapped = true;
let mockChannel: { id: string; parent_id: string } = { id: 'channel-1', parent_id: '0' };
let mockAnswer: (text: string) => Promise<Found[]> = async () => [];

jest.mock('react-mentions', () => ({
	MentionsInput: class extends jest.requireActual<typeof import('react')>('react').Component<{
		children: ReactNode;
		onKeyDown: (event: { key: string }) => void;
	}> {
		state = { suggestions: { 0: {} }, focusIndex: 0 };
		_queryId = 0;
		render() {
			mockPicker = this as unknown as typeof mockPicker;
			mockKeyDown = this.props.onKeyDown;
			return <div>{this.props.children}</div>;
		}
	},
	Mention: ({ trigger, data, onAdd }: { trigger: string; data: Search; onAdd?: (id: string, display: string) => void }) => {
		mockSearches[trigger] = data;
		if (onAdd) mockOnAdd[trigger] = onAdd;
		return null;
	}
}));
jest.mock('react-i18next', () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }) };
});
jest.mock('../UserMentionList', () => ({ UserMentionList: () => mockLoaded }));
jest.mock('./SelectGroup', () => () => null);
jest.mock('./SelectItemUser', () => () => null);
jest.mock('mezon-js', () => ({ ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_DM: 4 } }));
jest.mock(
	'@mezon/store',
	() => {
		const searchMentionUsers = Object.assign((request: { clanId: string; channelId: string; text: string }) => request, {
			fulfilled: { match: () => true }
		});
		const upsertMentionUsers = (payload: unknown) => ({ kind: 'upsert', payload });
		const dispatch = async (action: { kind?: string; payload?: unknown; clanId?: string; channelId?: string; text?: string }) => {
			if (action.kind === 'upsert') {
				mockUpserts.push(action.payload);
				return action;
			}
			const request = { clanId: action.clanId ?? '', channelId: action.channelId ?? '', text: action.text ?? '' };
			mockRequests.push(request);
			return { payload: { users: await mockAnswer(request.text) } };
		};
		return {
			searchMentionUsers,
			usersClanActions: { upsertMentionUsers },
			useAppDispatch: () => dispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
			selectChannelById: () => mockChannel,
			selectClanRosterCapped: () => mockCapped
		};
	},
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		generateE2eId: (id: string) => id,
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0'),
		getNameForPrioritize: (nick?: string, display?: string, username?: string) => nick || display || username,
		normalizeString: (text: string) => text.toUpperCase(),
		sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
		searchMentionsHashtag: (search: string, rows: Array<{ display: string; username: string }>) =>
			rows.filter((row) => `${row.display} ${row.username}`.toLowerCase().includes(search.toLowerCase()))
	}),
	{ virtual: true }
);

const input = (mode = 2, value = '') => (
	<SearchInput
		channelId="channel-1"
		mode={mode}
		currentClanId="clan-1"
		valueInputSearch={value}
		valueDisplay=""
		searchedRequest={null}
		appearanceTheme="dark"
		lightMentionsInputStyle={{ suggestions: {} }}
		darkMentionsInputStyle={{ suggestions: {} }}
		searchRef={{ current: null }}
		onInputClick={() => undefined}
		onKeyDown={mockEnter}
		onChange={() => undefined}
		setIsShowSearchOptions={() => undefined}
	/>
);
const show = (mode?: number) => render(input(mode));

const type = (trigger: string, search: string) => {
	const lists: string[][] = [];
	act(() => mockSearches[trigger](search, (rows) => lists.push(rows.map((row) => row.id))));
	return lists;
};
const wait = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

describe('people filters of the message search', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		mockRequests.length = 0;
		mockUpserts.length = 0;
		mockEnter.mockClear();
		mockCapped = true;
		mockChannel = { id: 'channel-1', parent_id: '0' };
		mockAnswer = async () => [{ id: 'far', username: 'olga', display_name: 'Olga Far' }];
	});
	afterEach(() => {
		cleanup();
		jest.useRealTimers();
	});

	it.each(['>', '~'])('skips server search when a local user matches (%s)', async (trigger) => {
		show();
		const lists = type(trigger, 'ol');
		expect(lists).toEqual([['near']]);
		await wait(3000);
		expect(mockRequests).toEqual([]);
		expect(lists).toEqual([['near']]);
		mockOnAdd[trigger]('near', 'Rolf Local');
		expect(mockUpserts).toEqual([]);
	});

	it.each(['>', '~'])('searches remotely when no local user matches and saves only selected remote user (%s)', async (trigger) => {
		show();
		const lists = type(trigger, 'ga');
		expect(lists).toEqual([[]]);
		await wait(0);
		expect(lists).toEqual([[], ['far']]);
		expect(mockRequests).toEqual([{ clanId: 'clan-1', channelId: 'channel-1', text: 'ga' }]);
		expect(mockUpserts).toEqual([]);
		mockOnAdd[trigger]('far', 'Olga Far');
		expect(mockUpserts).toEqual([{ clanId: 'clan-1', users: [{ id: 'far', username: 'olga', display_name: 'Olga Far' }] }]);
	});

	it.each(['>', '~'])('starts asking once the member list turns out to be partial (%s)', async (trigger) => {
		mockCapped = false;
		const { rerender } = show();
		mockCapped = true;
		rerender(input(2, 'other text'));
		type(trigger, 'ga');
		await wait(0);
		expect(mockRequests).toHaveLength(1);
	});

	it('searches the parent channel from a thread', async () => {
		mockChannel = { id: 'channel-1', parent_id: 'parent-1' };
		show();
		type('>', 'ga');
		await wait(0);
		expect(mockRequests.map((request) => request.channelId)).toEqual(['parent-1']);
	});

	it.each([
		['the whole clan is loaded', () => (mockCapped = false), 2, 'olg'],
		['it is a direct message', () => undefined, 4, 'olg'],
		['one letter is typed', () => undefined, 2, 'z']
	])('does not ask the server when %s', async (_case, prepare, mode, search) => {
		prepare();
		show(mode);
		const lists = type('>', search);
		await wait(3000);
		expect(mockRequests).toEqual([]);
		expect(lists).toHaveLength(1);
	});

	it('asks once for a name typed letter by letter', async () => {
		show();
		for (const search of ['olg', 'olga', 'olga ', 'olga f']) {
			type('>', search);
			await wait(100);
		}
		await wait(2000);
		expect(mockRequests.map((request) => request.text)).toEqual(['olga f']);
	});

	it('keeps the people the server found on screen while more letters are typed', async () => {
		const page = Array.from({ length: 49 }, (_, index) => ({ id: `qz-${index}`, username: `qz${index}` }));
		mockAnswer = async () => [...page, { id: 'far', username: 'qza' }];
		show();
		type('>', 'qz');
		await wait(0);
		mockAnswer = async () => [
			{ id: 'new', username: 'qzart' },
			{ id: 'far', username: 'qza' }
		];
		const lists = type('>', 'qza');
		expect(lists).toEqual([['far']]);
		await wait(1000);
		expect(lists).toEqual([['far'], ['far', 'new']]);
	});

	it('leaves the highlight on the person it was on when a better match moves in above', async () => {
		mockAnswer = async (text) =>
			text === 'mx'
				? [{ id: 'far', username: 'mxqz', display_name: 'Mx Qz' }]
				: [
						{ id: 'top', username: 'qztop', display_name: 'Qztop' },
						{ id: 'far', username: 'mxqz', display_name: 'Mx Qz' }
					];
		show();
		type('>', 'mx');
		await wait(0);
		type('>', 'qz');
		await wait(0);
		expect(mockPicker.state.focusIndex).toBe(1);
	});

	it('highlights the first row of the next list when the answer finds the picker closed', async () => {
		show();
		act(() => mockPicker.setState({ suggestions: {} }));
		type('>', 'ga');
		await wait(0);
		expect(mockPicker.state.focusIndex).toBe(0);
	});

	it.each([
		['the picker moved on to another filter', () => mockPicker._queryId++],
		['the box was cleared', (rerender: (ui: ReturnType<typeof input>) => void) => rerender(input(2, ''))]
	])('drops the answer when %s', async (_case, leave) => {
		const { rerender } = render(input(2, '>olg'));
		const lists = type('>', 'olg');
		act(() => mockPicker.setState({ focusIndex: 1 }));
		act(() => {
			leave(rerender);
		});
		await wait(3000);
		expect(lists).toEqual([[]]);
		expect(mockPicker.state.focusIndex).toBe(1);
	});

	it('forgets the people of the channel it leaves', async () => {
		const { rerender } = show();
		type('>', 'ga');
		await wait(0);
		mockChannel = { id: 'channel-2', parent_id: '0' };
		rerender(input(2, 'other text'));
		expect(type('>', 'ga')[0]).toEqual([]);
	});

	it('drops an answer for the channel it left', async () => {
		mockAnswer = () => new Promise((resolve) => setTimeout(() => resolve([{ id: 'far', username: 'olga' }]), 500));
		const { rerender } = show();
		const lists = type('>', 'ga');
		await wait(100);
		mockChannel = { id: 'channel-2', parent_id: '0' };
		rerender(input(2, 'other text'));
		await wait(3000);
		expect(lists).toEqual([[]]);
	});

	it('does not open the list again once Enter has run the search', async () => {
		show();
		const lists = type('>', 'olg');
		await wait(100);
		mockKeyDown({ key: 'Enter' });
		await wait(3000);
		expect(lists).toEqual([[]]);
		expect(mockEnter).toHaveBeenCalledTimes(1);
	});

	it('keeps waiting for the answer while the box fills and other keys are pressed', async () => {
		const { rerender } = show();
		const lists = type('>', 'olg');
		rerender(input(2, '>olg'));
		mockKeyDown({ key: 'Shift' });
		await wait(3000);
		expect(lists).toEqual([[], ['far']]);
	});

	it('adds an answer that comes after the picker stopped waiting', async () => {
		mockAnswer = () => new Promise((resolve) => setTimeout(() => resolve([{ id: 'far', username: 'olga' }]), 2500));
		show();
		const lists = type('>', 'olg');
		await wait(2000);
		expect(lists).toEqual([[]]);
		await wait(1000);
		expect(lists[lists.length - 1]).toEqual(['far']);
		expect(mockRequests).toHaveLength(1);
	});

	it('keeps empty results when the server fails without local matches', async () => {
		mockAnswer = async () => [];
		show();
		const lists = type('>', 'olg');
		await wait(3000);
		expect(lists).toEqual([[]]);
	});
});
