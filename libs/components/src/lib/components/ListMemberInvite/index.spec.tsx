/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import ListMemberInvite from '.';

type Found = { id?: string; username: string; display_name?: string; clan_nick?: string; clan_avatar?: string; avatar_url?: string };
type Row = {
	dmGroup?: { id: string; channel_id?: string; user_ids?: string[]; usernames?: string[]; channel_label?: string; avatars?: string[] };
	usersInviteExternal?: { id?: string };
	isSent?: boolean;
	onSend?: (dmGroup: NonNullable<Row['dmGroup']>) => void;
};

const mockRequests: string[] = [];
const mockUpserts: unknown[] = [];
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
type MockInvite = { id: string; type: number; user_ids: string[]; usernames: string[]; channel_label: string; avatars?: string[] };
const mockRows = new Map<string, Row>();
const mockMountCounts = new Map<string, number>();
const mockUnmountCounts = new Map<string, number>();
const defaultInvites: MockInvite[] = [
	{ id: 'dm-1', type: 3, user_ids: ['dm-peer'], usernames: ['peer'], channel_label: 'Peer' },
	{ id: 'near', type: 3, user_ids: ['near'], usernames: ['rolf'], channel_label: 'Rolf Local' },
	{ id: 'group', type: 2, user_ids: ['far', 'x'], usernames: ['far', 'x'], channel_label: 'Old group' }
];
let mockInvites: MockInvite[] = [...defaultInvites];
let mockDirects: unknown[] = [];
let mockFriends: unknown[] = [];
const mockMembers = [{ id: 'near', user: { id: 'near', username: 'rolf', display_name: 'Rolf Local' } }];
const mockBlocked = [{ id: 'blocked' }];

jest.mock('./ListMemberInviteItem', () => (props: Row) => {
	const id = props.dmGroup?.id ?? props.usersInviteExternal?.id ?? '';
	mockRows.set(id, props);
	useEffect(() => {
		mockMountCounts.set(id, (mockMountCounts.get(id) ?? 0) + 1);
		return () => {
			mockUnmountCounts.set(id, (mockUnmountCounts.get(id) ?? 0) + 1);
		};
	}, [id]);
	return (
		<button
			type="button"
			data-testid="row"
			data-sent={props.isSent ? 'true' : 'false'}
			onClick={() => props.dmGroup && props.onSend?.(props.dmGroup)}
		>
			{id}
		</button>
	);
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
		const searchMentionUsers = Object.assign((request: { text: string }) => request, { fulfilled: { match: () => true } });
		const upsertMentionUsers = (payload: unknown) => ({ kind: 'upsert', payload });
		const dispatch = async (action: { kind?: string; payload?: unknown; text?: string }) => {
			if (action.kind === 'upsert') {
				mockUpserts.push(action.payload);
				return action;
			}
			mockRequests.push(action.text ?? '');
			return { payload: { users: mockAnswer } };
		};
		return {
			searchMentionUsers,
			usersClanActions: { upsertMentionUsers },
			useAppDispatch: () => dispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
			selectAllDirectMessages: () => mockDirects,
			selectAllFriends: () => mockFriends,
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
		mockUpserts.length = 0;
		mockRows.clear();
		mockMountCounts.clear();
		mockUnmountCounts.clear();
		mockCapped = true;
		mockInvites = [...defaultInvites];
		mockDirects = [];
		mockFriends = [];
		mockAnswer = mockFound;
	});
	afterEach(() => {
		cleanup();
		jest.useRealTimers();
	});

	it('merges remote hits with local matches, saves on select, and keeps remaining server rows visible', async () => {
		const { rerender } = render(<ListMemberInvite url="link" includeClanMembers />);
		expect(listed()).toEqual(['dm-1', 'near', 'group']);
		await type('ol');
		expect(listed()).toEqual(['group', 'far', 'plain', 'named', 'near', 'dm-1']);
		expect(mockRequests).toEqual(['ol']);
		expect(mockUpserts).toEqual([]);
		expect(mockRows.get('far')?.dmGroup).toMatchObject({
			user_ids: ['far'],
			usernames: ['olga'],
			channel_label: 'Olga Far',
			avatars: ['far.png']
		});
		expect(mockRows.get('named')?.dmGroup).toMatchObject({ channel_label: 'Zoe Ol', avatars: ['zoe.png'] });
		expect(mockRows.get('plain')?.dmGroup).toMatchObject({ channel_label: 'olplain', avatars: [''] });
		fireEvent.click(screen.getByText('far'));
		expect(mockUpserts).toEqual([{ clanId: 'clan-1', users: [expect.objectContaining({ id: 'far', username: 'olga', clan_nick: 'Olga Far' })] }]);

		// Once the selected remote user becomes a local clan member, the remaining server rows stay visible.
		mockInvites = [
			...defaultInvites,
			{ id: 'far', type: 3, user_ids: ['far'], usernames: ['olga'], channel_label: 'Olga Far', avatars: ['far.png'] }
		];
		rerender(<ListMemberInvite url="link" includeClanMembers />);
		expect(listed()).toEqual(['group', 'far', 'plain', 'named', 'near', 'dm-1']);

		await type('');
		expect(listed()).toEqual(['dm-1', 'near', 'group', 'far']);
	});

	it('uses the same accent-folding match for loaded and server members', async () => {
		mockInvites = [{ id: 'hoang-local', type: 3, user_ids: ['hoang-local'], usernames: ['other_user'], channel_label: 'Hoàng' }];
		mockAnswer = [{ id: 'hoang-remote', username: 'hoangm', display_name: 'Hoàng Minh' }];
		render(<ListMemberInvite url="link" includeClanMembers />);
		await type('hoang');
		expect(mockRequests).toEqual(['hoang']);
		expect(listed()).toEqual(['hoang-local', 'hoang-remote']);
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

	it('saves selected remote user and keeps the row marked sent when a new DM channel_id is created', async () => {
		const { rerender } = render(<ListMemberInvite url="link" includeClanMembers />);
		await type('ol');
		const farRow = mockRows.get('far');
		expect(farRow?.isSent).toBe(false);

		act(() => {
			if (!farRow?.dmGroup) throw new Error('Expected far row dmGroup');
			farRow.onSend?.({ ...farRow.dmGroup, channel_id: 'dm-created' });
		});

		expect(mockUpserts).toEqual([{ clanId: 'clan-1', users: [expect.objectContaining({ id: 'far', username: 'olga', clan_nick: 'Olga Far' })] }]);
		expect(mockRows.get('far')?.isSent).toBe(true);

		mockInvites = [
			...defaultInvites,
			{ id: 'dm-created', type: 3, user_ids: ['far'], usernames: ['olga'], channel_label: 'Olga Far', avatars: ['far.png'] }
		];
		rerender(<ListMemberInvite url="link" includeClanMembers />);
		expect(mockRows.get('dm-created')?.isSent).toBe(true);
	});

	it('updates external calling invite rows reactively and excludes self, blocked, and pending friends', async () => {
		const { rerender } = render(<ListMemberInvite url="link" isInviteExternalCalling />);
		expect(listed()).toEqual([]);

		mockDirects = [
			{ id: 'dm-self', type: 3, user_ids: ['me'], usernames: ['me'] },
			{ id: 'dm-blocked', type: 3, user_ids: ['blocked'], usernames: ['blocked'] },
			{ id: 'dm-peer', type: 3, user_ids: ['peer'], usernames: ['peer'], display_names: ['Peer Display'] },
			{ id: 'group-1', channel_id: 'group-1', type: 2, user_ids: ['me', 'peer'], usernames: ['me', 'peer'], channel_label: 'Team' }
		];
		mockFriends = [
			{ id: 'me', state: 0, user: { id: 'me', username: 'me' } },
			{ id: 'blocked', state: 0, user: { id: 'blocked', username: 'blocked' } },
			{ id: 'accepted', state: 0, user: { id: 'accepted', username: 'accepted', display_name: 'Accepted Friend' } },
			{ id: 'pending', state: 1, user: { id: 'pending', username: 'pending', display_name: 'Pending Friend' } }
		];

		rerender(<ListMemberInvite url="link" isInviteExternalCalling />);
		expect(listed()).toEqual(['accepted', 'peer', 'group-1']);

		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'accepted friend' } });
		expect(listed()).toEqual(['accepted']);
	});

	it('keeps external row order and avoids remounting when a friend gets a new DM mid-send', () => {
		mockDirects = [{ id: 'dm-peer', type: 3, user_ids: ['peer'], usernames: ['peer'], display_names: ['Peer Display'] }];
		mockFriends = [
			{ id: 'accepted', state: 0, user: { id: 'accepted', username: 'accepted', display_name: 'Accepted Friend' } },
			{ id: 'bob', state: 0, user: { id: 'bob', username: 'bob', display_name: 'Bob Friend' } }
		];

		const { rerender } = render(<ListMemberInvite url="link" isInviteExternalCalling />);
		expect(listed()).toEqual(['accepted', 'bob', 'peer']);
		expect(mockMountCounts.get('accepted')).toBe(1);
		expect(mockUnmountCounts.get('accepted') ?? 0).toBe(0);

		// Simulate DM creation arriving in Redux while the invite send is still in flight.
		mockDirects = [
			{ id: 'dm-peer', type: 3, user_ids: ['peer'], usernames: ['peer'], display_names: ['Peer Display'] },
			{
				id: 'dm-accepted',
				channel_id: 'dm-accepted',
				type: 3,
				user_ids: ['accepted'],
				usernames: ['accepted'],
				display_names: ['Accepted Friend']
			}
		];
		rerender(<ListMemberInvite url="link" isInviteExternalCalling />);
		expect(listed()).toEqual(['accepted', 'bob', 'peer']);
		expect(mockMountCounts.get('accepted')).toBe(1);
		expect(mockUnmountCounts.get('accepted') ?? 0).toBe(0);
		expect(mockRows.get('accepted')?.isSent).toBe(false);

		act(() => {
			mockRows.get('accepted')?.onSend?.({ id: 'accepted', channel_id: 'dm-accepted', user_ids: ['accepted'] });
		});
		expect(mockRows.get('accepted')?.isSent).toBe(true);
		const acceptedButton = screen.queryAllByTestId('row').find((row) => row.textContent === 'accepted');
		expect(acceptedButton?.getAttribute('data-sent')).toBe('true');
	});
});
