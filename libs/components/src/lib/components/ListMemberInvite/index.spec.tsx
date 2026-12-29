/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ListMemberInvite from '.';

type Found = { id?: string; username: string; display_name?: string; clan_nick?: string; clan_avatar?: string; avatar_url?: string };
type Row = { dmGroup: { id: string; user_ids?: string[]; usernames?: string[]; channel_label?: string; avatars?: string[] } };

const mockRequests: string[] = [];
let mockCapped = true;
let mockAnswer: Found[] = [];
const mockFound: Found[] = [
	{ id: 'near', username: 'rolf', display_name: 'Rolf Local' },
	{ id: 'me', username: 'olme' },
	{ id: 'blocked', username: 'olblocked' },
	{ id: 'dm-peer', username: 'peer', clan_nick: 'Ol Peer' },
	{ username: 'olghost' },
	{ id: 'named', username: 'zoe', display_name: 'Zoe Ol', avatar_url: 'zoe.png' },
	{ id: 'plain', username: 'olplain', avatar_url: '' },
	{ id: 'far', username: 'olga', display_name: 'Olga', clan_nick: 'Olga Far', clan_avatar: 'far.png' }
];
const mockRows = new Map<string, Row>();
const mockInvites = [
	{ id: 'dm-1', type: 3, user_ids: ['dm-peer'], usernames: ['peer'], channel_label: 'Peer' },
	{ id: 'near', type: 3, user_ids: ['near'], usernames: ['rolf'], channel_label: 'Rolf Local' },
	{ id: 'group', type: 2, user_ids: ['far', 'x'], usernames: ['far', 'x'], channel_label: 'Old group' }
];
const mockMembers = [{ id: 'near', user: { id: 'near', username: 'rolf', display_name: 'Rolf Local' } }];
const mockBlocked = [{ id: 'blocked' }];

jest.mock('./ListMemberInviteItem', () => (props: Row) => {
	mockRows.set(props.dmGroup.id, props);
	return <i data-testid="row">{props.dmGroup.id}</i>;
});
jest.mock('react-i18next', () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }) };
});
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3 } }));
jest.mock('@mezon/core', () => ({ useAuth: () => ({ userId: 'me' }), useDMInvite: () => ({ listDMInvite: mockInvites }) }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => {
		const none: unknown[] = [];
		const searchMentionUsers = Object.assign((request: { text: string }) => request, { fulfilled: { match: () => true } });
		const dispatch = async (request: { text: string }) => {
			mockRequests.push(request.text);
			return { payload: { users: mockAnswer } };
		};
		return {
			searchMentionUsers,
			useAppDispatch: () => dispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
			selectAllDirectMessages: () => none,
			selectAllFriends: () => none,
			selectAllMembersInClan: () => mockMembers,
			selectBlockedUsers: () => mockBlocked,
			selectClanRosterCapped: () => mockCapped,
			selectCurrentClanId: () => 'clan-1'
		};
	},
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		generateE2eId: (id: string) => id,
		isRealClanId: (id?: string) => Boolean(id && id !== '0'),
		getNameForPrioritize: (nick?: string, display?: string, username?: string) => nick || display || username,
		normalizeString: (text: string) => text.toUpperCase(),
		sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
	}),
	{ virtual: true }
);

const wait = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));
const type = async (value: string, ms = 1000) => {
	fireEvent.change(screen.getByRole('textbox'), { target: { value } });
	await wait(ms);
};
const listed = () => screen.queryAllByTestId('row').map((row) => row.textContent);

describe('people offered while inviting', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		mockRequests.length = 0;
		mockRows.clear();
		mockCapped = true;
		mockAnswer = mockFound;
	});
	afterEach(() => {
		cleanup();
		jest.useRealTimers();
	});

	it('finds a member who is not loaded for a private channel', async () => {
		render(<ListMemberInvite url="link" includeClanMembers />);
		expect(listed()).toEqual(['dm-1', 'near', 'group']);
		await type('ol');
		expect(listed()).toEqual(['group', 'far', 'plain', 'named', 'near', 'dm-1']);
		expect(mockRows.get('far')?.dmGroup).toMatchObject({
			user_ids: ['far'],
			usernames: ['olga'],
			channel_label: 'Olga Far',
			avatars: ['far.png']
		});
		expect(mockRows.get('named')?.dmGroup).toMatchObject({ channel_label: 'Zoe Ol', avatars: ['zoe.png'] });
		expect(mockRows.get('plain')?.dmGroup).toMatchObject({ channel_label: 'olplain', avatars: [''] });
		await type('');
		expect(listed()).toEqual(['dm-1', 'near', 'group']);
	});

	it('does not move a row when the server finds nobody new', async () => {
		mockAnswer = [{ id: 'near', username: 'rolf', display_name: 'Rolf Local' }];
		render(<ListMemberInvite url="link" includeClanMembers />);
		await type('ol');
		expect(listed()).toEqual(['near', 'group']);
		expect(mockRequests).toEqual(['ol']);
	});

	it('never asks the server for a clan invite or a clan that is fully loaded', async () => {
		render(<ListMemberInvite url="link" />);
		await type('ol');
		expect(listed()).toEqual(['near', 'group']);
		cleanup();
		render(<ListMemberInvite url="link" isInviteExternalCalling />);
		await type('ol');
		cleanup();
		mockCapped = false;
		render(<ListMemberInvite url="link" includeClanMembers />);
		await type('ol');
		expect(listed()).toEqual(['near', 'group']);
		expect(mockRequests).toEqual([]);
	});
});
