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

const mockDispatch = jest.fn((action: { type?: string; payload?: unknown }) => {
	if (action?.type === 'polls/getPoll') {
		return { unwrap: async () => mockGetPollResponse };
	}
	return { unwrap: async () => undefined };
});

jest.mock('./PollMessage.scss', () => ({}), { virtual: true });

const MockPollDetailModal = (_props: {
	open: boolean;
	clanId?: string;
	onClose?: () => void;
	loading?: boolean;
	votersByOption?: Array<Array<{ userId?: string; displayName: string }>>;
}) => null;
jest.mock('./PollDetailModal', () => ({
	PollDetailModal: (props: {
		open: boolean;
		clanId?: string;
		onClose?: () => void;
		loading?: boolean;
		votersByOption?: Array<Array<{ userId?: string; displayName: string }>>;
	}) => <MockPollDetailModal {...props} />
}));

jest.mock(
	'@mezon/store',
	() => ({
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

	it('opens the poll details with the clan of the poll and shows a voter name as soon as the profile is loaded', async () => {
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

		const openedModal = renderer.root.findAllByType(MockPollDetailModal)[0];
		expect(openedModal.props).toMatchObject({ open: true, clanId: 'clan-1', loading: false });
		expect((openedModal.props.votersByOption as Array<Array<{ displayName: string }>>)[0].map((v) => v.displayName)).toEqual(['Alice', 'u-old']);

		mockState = {
			...mockState,
			usersClan: {
				byClans: {
					'clan-1': {
						...mockState.usersClan.byClans['clan-1'],
						profileCache: { 'u-old': { id: 'u-old', clan_nick: 'Older Voter' } }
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

		const detailModal = renderer.root.findAllByType(MockPollDetailModal)[0];
		expect(detailModal.props.open).toBe(true);
		const option0Voters = (detailModal.props.votersByOption as Array<Array<{ displayName: string }>> | undefined)?.[0];
		expect(option0Voters?.map((v) => v.displayName)).toEqual(['Alice', 'Older Voter']);
		renderer.unmount();
	});
});
