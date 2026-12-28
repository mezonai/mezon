import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { PollMessage } from './PollMessage';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
	findAllByType: (type: unknown) => TestInstance[];
};

type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
		findAllByType: (type: unknown) => TestInstance[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockState: Record<string, any> = {};
let mockGetPollResponse: Record<string, unknown> = {};
let mockPendingMissingMembersPromise: Promise<void> | null = null;
let mockMissingMembersHandler: (() => Promise<void>) | null = null;

const mockDispatch = jest.fn((action: { type?: string; payload?: unknown }) => {
	if (action?.type === 'polls/getPoll') {
		return { unwrap: async () => mockGetPollResponse };
	}
	if (action?.type === 'usersClan/fetchMissingClanMembers') {
		if (mockMissingMembersHandler) {
			return mockMissingMembersHandler();
		}
		if (mockPendingMissingMembersPromise) {
			return mockPendingMissingMembersPromise;
		}
		mockState = {
			...mockState,
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								...mockState.usersClan?.byClans?.['clan-1']?.entities?.entities,
								'u-old': {
									id: 'u-old',
									clan_nick: 'Older Voter',
									user: { id: 'u-old', username: 'older_voter', display_name: 'Older Voter' }
								}
							}
						}
					}
				}
			}
		};
		return Promise.resolve();
	}
	return { unwrap: async () => undefined };
});

jest.mock('./PollMessage.scss', () => ({}), { virtual: true });

const MockPollDetailModal = (_props: {
	open: boolean;
	onClose?: () => void;
	loading?: boolean;
	votersByOption?: Array<Array<{ userId?: string; displayName: string }>>;
}) => null;
jest.mock('./PollDetailModal', () => ({
	PollDetailModal: (props: {
		open: boolean;
		onClose?: () => void;
		loading?: boolean;
		votersByOption?: Array<Array<{ userId?: string; displayName: string }>>;
	}) => <MockPollDetailModal {...props} />
}));

jest.mock(
	'@mezon/store',
	() => ({
		CLAN_PROFILE_LOOKUP_MAX: 100,
		getPoll: (payload: unknown) => ({ type: 'polls/getPoll', payload }),
		getStore: () => ({ getState: () => mockState }),
		selectClanMemberInLoadedClans: () => undefined,
		selectCurrentClanId: () => 'clan-1',
		selectCurrentUserId: () => 'me-1',
		selectEmojiSrcById: () => '',
		selectClanMemberPointEntities: (state: any) => ({
			...(state.usersClan?.byClans?.['clan-1']?.profileCache ?? {}),
			...(state.usersClan?.byClans?.['clan-1']?.entities?.entities ?? {})
		}),
		selectGroupMembersEntities: () => ({}),
		selectMemberDMByUserId: () => undefined,
		selectMessageByMessageId: (state: any) => state.message,
		selectMyVote: () => ({}),
		selectRolesClanEntities: () => ({}),
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: any) => unknown) => selector(mockState),
		usersClanActions: {
			fetchMissingClanMembers: (payload: unknown) => ({ type: 'usersClan/fetchMissingClanMembers', payload })
		},
		votePoll: (payload: unknown) => ({ type: 'polls/votePoll', payload })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons16: { mzCheck: 'check' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		generateE2eId: (id: string) => id,
		getSrcEmoji: (id: string) => id,
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0')
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (k: string) => k })
}));

describe('PollMessage voter profile lookup', () => {
	beforeEach(() => {
		mockDispatch.mockClear();
		mockPendingMissingMembersPromise = null;
		mockMissingMembersHandler = null;
		mockGetPollResponse = {
			voter_details: [{ answer_index: 0, user_ids: ['u-1', 'u-old'] }]
		};
		mockState = {
			clans: { currentClanId: 'clan-1' },
			message: {
				id: 'msg-1',
				clan_id: 'clan-1',
				channel_id: 'chan-1',
				content: {
					answer_counts: [2, 0]
				}
			},
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-1': { id: 'u-1', user: { id: 'u-1', username: 'alice', display_name: 'Alice' } }
							}
						}
					}
				}
			}
		};
	});

	it('fetches missing clan voter profiles when opening poll details and resolves names instead of raw IDs', async () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		const totalVotesTrigger = renderer.root.findAll((node) => node.props['data-e2e'] === 'poll.card.total_votes')[0];

		await act(async () => {
			(totalVotesTrigger.props.onClick as (e: { preventDefault: () => void; stopPropagation: () => void }) => void)({
				preventDefault: () => undefined,
				stopPropagation: () => undefined
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-old'] }
		});

		act(() => {
			renderer.update(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		const detailModal = renderer.root.findAllByType(MockPollDetailModal)[0];
		expect(detailModal.props.open).toBe(true);
		const option0Voters = (detailModal.props.votersByOption as Array<Array<{ displayName: string }>> | undefined)?.[0];
		expect(option0Voters?.map((v) => v.displayName)).toEqual(['Alice', 'Older Voter']);
		renderer.unmount();
	});

	it('clears PollDetailModal loading state as soon as getPoll resolves without waiting on fetchMissingClanMembers', async () => {
		let resolveMissing!: () => void;
		mockPendingMissingMembersPromise = new Promise<void>((resolve) => {
			resolveMissing = resolve;
		});

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		const totalVotesTrigger = renderer.root.findAll((node) => node.props['data-e2e'] === 'poll.card.total_votes')[0];

		await act(async () => {
			(totalVotesTrigger.props.onClick as (e: { preventDefault: () => void; stopPropagation: () => void }) => void)({
				preventDefault: () => undefined,
				stopPropagation: () => undefined
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		const detailModalWhilePaging = renderer.root.findAllByType(MockPollDetailModal)[0];
		expect(detailModalWhilePaging.props.open).toBe(true);
		expect(detailModalWhilePaging.props.loading).toBe(false);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-old'] }
		});

		mockState = {
			...mockState,
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								...mockState.usersClan?.byClans?.['clan-1']?.entities?.entities,
								'u-old': {
									id: 'u-old',
									clan_nick: 'Older Voter',
									user: { id: 'u-old', username: 'older_voter', display_name: 'Older Voter' }
								}
							}
						}
					}
				}
			}
		};
		await act(async () => {
			resolveMissing();
			await Promise.resolve();
			renderer.update(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		const detailModalAfterPaging = renderer.root.findAllByType(MockPollDetailModal)[0];
		const option0Voters = (detailModalAfterPaging.props.votersByOption as Array<Array<{ displayName: string }>> | undefined)?.[0];
		expect(option0Voters?.map((v) => v.displayName)).toEqual(['Alice', 'Older Voter']);
		renderer.unmount();
	});

	it('skips fetchMissingClanMembers for voter IDs remembered in fresh profileNotFound', async () => {
		mockGetPollResponse = {
			voter_details: [{ answer_index: 0, user_ids: ['u-1', 'u-departed'] }]
		};
		mockState = {
			...mockState,
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-1': { id: 'u-1', user: { id: 'u-1', username: 'alice', display_name: 'Alice' } }
							}
						},
						profileNotFound: {
							'u-departed': Date.now() - 10_000
						}
					}
				}
			}
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		const totalVotesTrigger = renderer.root.findAll((node) => node.props['data-e2e'] === 'poll.card.total_votes')[0];

		await act(async () => {
			(totalVotesTrigger.props.onClick as (e: { preventDefault: () => void; stopPropagation: () => void }) => void)({
				preventDefault: () => undefined,
				stopPropagation: () => undefined
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'usersClan/fetchMissingClanMembers' }));
		renderer.unmount();
	});

	it('respects 2-min profileNotFound TTL when looking up voters', async () => {
		const expiredTs = Date.now() - 120_001;
		const freshTs = Date.now() - 10_000;
		mockGetPollResponse = {
			voter_details: [{ answer_index: 0, user_ids: ['u-1', 'u-expired', 'u-fresh'] }]
		};
		mockState = {
			...mockState,
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-1': { id: 'u-1', user: { id: 'u-1', username: 'alice', display_name: 'Alice' } }
							}
						},
						profileNotFound: {
							'u-expired': expiredTs,
							'u-fresh': freshTs
						}
					}
				}
			}
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		const totalVotesTrigger = renderer.root.findAll((node) => node.props['data-e2e'] === 'poll.card.total_votes')[0];

		await act(async () => {
			(totalVotesTrigger.props.onClick as (e: { preventDefault: () => void; stopPropagation: () => void }) => void)({
				preventDefault: () => undefined,
				stopPropagation: () => undefined
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-expired'] }
		});
		renderer.unmount();
	});

	it('asks once per voter ID across LRU profileCache evictions while open and resets on reconnect', async () => {
		mockGetPollResponse = {
			voter_details: [{ answer_index: 0, user_ids: ['u-1', 'u-evicted', 'u-miss-1', 'u-miss-2'] }]
		};
		mockState = {
			...mockState,
			usersClan: {
				reconnectEpoch: 0,
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-1': { id: 'u-1', user: { id: 'u-1', username: 'alice', display_name: 'Alice' } }
							}
						},
						profileCache: {
							'u-evicted': { id: 'u-evicted', user: { id: 'u-evicted', username: 'evicted', display_name: 'Evicted' } }
						},
						profileCacheEpoch: 0
					}
				}
			}
		};
		mockPendingMissingMembersPromise = Promise.resolve();

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		const totalVotesTrigger = renderer.root.findAll((node) => node.props['data-e2e'] === 'poll.card.total_votes')[0];
		await act(async () => {
			(totalVotesTrigger.props.onClick as (e: { preventDefault: () => void; stopPropagation: () => void }) => void)({
				preventDefault: () => undefined,
				stopPropagation: () => undefined
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-miss-1', 'u-miss-2'] }
		});

		mockDispatch.mockClear();
		mockState = {
			...mockState,
			usersClan: {
				reconnectEpoch: 0,
				byClans: {
					'clan-1': {
						...mockState.usersClan.byClans['clan-1'],
						profileCache: {}
					}
				}
			}
		};

		act(() => {
			renderer.update(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-evicted'] }
		});

		mockDispatch.mockClear();
		act(() => {
			renderer.update(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});
		expect(mockDispatch).not.toHaveBeenCalled();

		mockState = {
			...mockState,
			usersClan: {
				reconnectEpoch: 1,
				byClans: {
					'clan-1': {
						...mockState.usersClan.byClans['clan-1'],
						profileCacheEpoch: 1
					}
				}
			}
		};
		act(() => {
			renderer.update(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-evicted', 'u-miss-1', 'u-miss-2'] }
		});
		renderer.unmount();
	});

	it('fetches >100 unknown voters sequentially batch by batch without parallel overlap and cancels on modal close', async () => {
		const voterIds = Array.from({ length: 300 }, (_, i) => `u-${i}`);
		mockGetPollResponse = {
			voter_details: [{ answer_index: 0, user_ids: voterIds }]
		};
		mockState = {
			...mockState,
			usersClan: {
				reconnectEpoch: 0,
				byClans: {
					'clan-1': {
						entities: { entities: {} },
						profileCache: {},
						profileCacheEpoch: 0
					}
				}
			}
		};

		const resolvers: Array<() => void> = [];
		mockMissingMembersHandler = () =>
			new Promise<void>((resolve) => {
				resolvers.push(resolve);
			});

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});

		const totalVotesTrigger = renderer.root.findAll((node) => node.props['data-e2e'] === 'poll.card.total_votes')[0];
		await act(async () => {
			(totalVotesTrigger.props.onClick as (e: { preventDefault: () => void; stopPropagation: () => void }) => void)({
				preventDefault: () => undefined,
				stopPropagation: () => undefined
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		const missingCalls = () => mockDispatch.mock.calls.map(([action]) => action).filter((a) => a.type === 'usersClan/fetchMissingClanMembers');
		expect(missingCalls()).toHaveLength(1);
		expect(missingCalls()[0]).toEqual({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: voterIds.slice(0, 100) }
		});

		// Partial profile resolution mid-batch must not start batch 2 in parallel.
		mockState = {
			...mockState,
			usersClan: {
				...mockState.usersClan,
				byClans: {
					'clan-1': {
						...mockState.usersClan.byClans['clan-1'],
						profileCache: {
							'u-0': { id: 'u-0', user: { id: 'u-0', username: 'user0', display_name: 'User 0' } }
						}
					}
				}
			}
		};
		act(() => {
			renderer.update(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});
		expect(missingCalls()).toHaveLength(1);

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(2);
		expect(missingCalls()[1]).toEqual({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: voterIds.slice(100, 200) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(3);
		expect(missingCalls()[2]).toEqual({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: voterIds.slice(200, 300) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(3);
		renderer.unmount();

		// Closing the modal while batch 1 is pending cancels batches 2 and 3.
		mockDispatch.mockClear();
		mockState = {
			...mockState,
			usersClan: {
				reconnectEpoch: 0,
				byClans: {
					'clan-1': {
						entities: { entities: {} },
						profileCache: {},
						profileCacheEpoch: 0
					}
				}
			}
		};
		act(() => {
			renderer = create(
				<PollMessage
					question="Lunch?"
					answers={['Pizza', 'Sushi']}
					duration="1h"
					allowMultipleAnswers={false}
					messageId="msg-1"
					channelId="chan-1"
				/>
			);
		});
		const trigger2 = renderer.root.findAll((node) => node.props['data-e2e'] === 'poll.card.total_votes')[0];
		await act(async () => {
			(trigger2.props.onClick as (e: { preventDefault: () => void; stopPropagation: () => void }) => void)({
				preventDefault: () => undefined,
				stopPropagation: () => undefined
			});
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(1);

		const detailModal = renderer.root.findAllByType(MockPollDetailModal)[0];
		act(() => {
			(detailModal.props.onClose as (() => void) | undefined)?.();
		});
		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(1);
		renderer.unmount();
	});
});
