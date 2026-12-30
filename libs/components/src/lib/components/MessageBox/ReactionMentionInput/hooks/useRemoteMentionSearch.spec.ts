/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ApiMentionUser } from 'mezon-js';
import type { MentionData } from '../Mention';
import { appendRemoteMembers, useRemoteMentionSearch } from './useRemoteMentionSearch';

const mockRequests: Array<{ clanId: string; channelId: string; text: string }> = [];
let mockAnswer: (text: string) => Promise<ApiMentionUser[]> = async () => [];

jest.mock(
	'@mezon/store',
	() => {
		const searchMentionUsers = Object.assign((request: { clanId: string; channelId: string; text: string }) => request, {
			fulfilled: { match: (action: unknown) => Boolean(action && typeof action === 'object' && 'payload' in action) }
		});
		const dispatch = async (request: { clanId: string; channelId: string; text: string }) => {
			mockRequests.push(request);
			return { payload: { users: await mockAnswer(request.text) } };
		};
		return {
			searchMentionUsers,
			useAppDispatch: () => dispatch
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		ID_MENTION_HERE: 'here-id',
		TITLE_MENTION_HERE: 'here',
		getNameForPrioritize: (nick?: string, display?: string, username?: string) => nick || display || username,
		normalizeString: (text: string) =>
			text
				.normalize('NFD')
				.replace(/[\u0300-\u036f]/g, '')
				.toUpperCase(),
		sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
	}),
	{ virtual: true }
);

describe('appendRemoteMembers', () => {
	it('populates displayName and clanNick while deduplicating existing and skipped users', () => {
		const local: MentionData[] = [{ id: 'u-local', display: 'Local User', username: 'local' }];
		const remote: ApiMentionUser[] = [
			{ id: 'u-local', username: 'local', display_name: 'Local User' },
			{ id: 'u-skip', username: 'skip', display_name: 'Skip Me' },
			{
				id: 'u-remote',
				username: 'alice_dev',
				display_name: 'Alice Display',
				clan_nick: 'Alice Nick',
				avatar_url: 'https://cdn/av.png',
				clan_avatar: 'https://cdn/ca.png'
			}
		];

		const merged = appendRemoteMembers(local, remote, 'u-skip');
		expect(merged).toHaveLength(2);
		expect(merged[1]).toEqual({
			id: 'u-remote',
			display: 'Alice Nick',
			displayName: 'Alice Display',
			clanNick: 'Alice Nick',
			avatarUrl: 'https://cdn/ca.png',
			username: 'alice_dev',
			isRemote: true
		});
	});
});

describe('useRemoteMentionSearch', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		mockRequests.length = 0;
		mockAnswer = async () => [];
	});

	afterEach(() => {
		cleanup();
		jest.useRealTimers();
	});

	it('stores matched users for getRemoteMember and keeps isRemoteMember true', async () => {
		const alice: ApiMentionUser = {
			id: 'u-99',
			username: 'alice_dev',
			display_name: 'Alice Dev',
			clan_nick: 'Ali',
			avatar_url: 'https://cdn/a.png'
		};
		mockAnswer = async () => [alice];

		const { result } = renderHook(() => useRemoteMentionSearch({ clanId: 'clan-1', channelId: 'ch-1', enabled: true }));

		let found: ApiMentionUser[] = [];
		await act(async () => {
			found = await result.current.searchMembers('al');
		});

		expect(found).toEqual([alice]);
		expect(mockRequests).toEqual([{ clanId: 'clan-1', channelId: 'ch-1', text: 'al' }]);
		expect(result.current.getRemoteMember('u-99')).toEqual(alice);
		expect(result.current.isRemoteMember('u-99')).toBe(true);
		expect(result.current.getRemoteMember('missing')).toBeUndefined();
	});
});
