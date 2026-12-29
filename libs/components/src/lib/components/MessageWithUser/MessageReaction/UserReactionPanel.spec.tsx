/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import type { ReactElement } from 'react';
import UserReactionPanel from './UserReactionPanel';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAllByType: (type: unknown) => TestInstance[];
};

type TestRenderer = {
	root: {
		findAllByType: (type: unknown) => TestInstance[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn();
let mockState: Record<string, any> = {};
const mockUseUserById = jest.fn((uid?: string) => (uid ? mockState.usersClan?.byClans?.['clan-1']?.entities?.entities?.[uid] : undefined));

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userId: 'me-1' }),
		useChatReaction: () => ({ reactionMessageDispatch: jest.fn() }),
		useUserById: (uid?: string) => mockUseUserById(uid)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		CLAN_PROFILE_LOOKUP_MAX: 100,
		getStore: () => ({ getState: () => mockState }),
		selectChannelMemberByUserId: (state: any, channelId: string, uid: string) =>
			state.channelMembers?.memberChannels?.[channelId]?.entities?.[uid],
		selectClanMemberInLoadedClans: () => undefined,
		selectClanView: () => true,
		selectClickedOnTopicStatus: () => false,
		selectCurrentChannel: () => ({ id: 'chan-1', clan_id: 'clan-1', channel_private: 0 }),
		selectCurrentClanId: () => 'clan-1',
		selectEmojiSrcById: () => '',
		selectMemberByIdAndClanId: (state: any, clanId: string, uid: string) =>
			state.usersClan?.byClans?.[clanId]?.entities?.entities?.[uid] ?? state.usersClan?.byClans?.[clanId]?.profileCache?.[uid] ?? null,
		selectMemberDMByUserId: () => undefined,
		selectRolesClanEntities: () => ({}),
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: any) => unknown) => selector(mockState),
		usersClanActions: {
			fetchMissingClanMembers: (payload: unknown) => ({ type: 'usersClan/fetchMissingClanMembers', payload })
		}
	}),
	{ virtual: true }
);

const MockNameComponent = (_props: { id: string; name: string }) => null;

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons20: { mzClose: 'close' },
		NameComponent: (props: { id: string; name: string }) => <MockNameComponent {...props} />
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		calculateTotalCount: (senders: Array<{ count?: number }>) => senders.reduce((sum, s) => sum + (s.count ?? 0), 0),
		createImgproxyUrl: (url: string) => url,
		getSrcEmoji: (id: string) => id,
		isPublicChannel: () => true,
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0')
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: any) => unknown) => selector(mockState)
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (k: string) => k })
}));

const MockAvatarImage = (_props: { src?: string; srcImgProxy?: string; username?: string }) => null;

jest.mock('../../AvatarImage/AvatarImage', () => ({
	AvatarImage: (props: { src?: string; srcImgProxy?: string; username?: string }) => <MockAvatarImage {...props} />
}));
jest.mock('../../ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
}));

describe('UserReactionPanel missing profile fetch', () => {
	const message = {
		id: 'msg-1',
		channel_id: 'chan-1',
		clan_id: 'clan-1'
	} as IMessageWithUser;

	const emojiShowPanel = {
		id: 'r-1',
		emojiId: 'e-1',
		emoji: ':thumbsup:',
		senders: [
			{ sender_id: 'u-1', count: 1 },
			{ sender_id: 'u-old', count: 1 }
		]
	};

	beforeEach(() => {
		mockDispatch.mockReset();
		mockUseUserById.mockClear();
		mockState = {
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

	it('dispatches fetchMissingClanMembers for senders missing from loaded clan entities and renders resolved name once loaded', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={emojiShowPanel} message={message} isTopic={false} />);
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-old'] }
		});

		let names = renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name);
		expect(names).toEqual(['Alice', 'labels.noInformationShort']);

		mockState = {
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-1': { id: 'u-1', user: { id: 'u-1', username: 'alice', display_name: 'Alice' } },
								'u-old': { id: 'u-old', clan_nick: 'Legacy Reactor', user: { id: 'u-old', username: 'old_user' } }
							}
						}
					}
				}
			}
		};

		act(() => {
			renderer.update(<UserReactionPanel emojiShowPanel={emojiShowPanel} message={message} isTopic={false} />);
		});

		names = renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name);
		expect(names).toEqual(['Alice', 'Legacy Reactor']);
		renderer.unmount();
	});

	it('skips fetchMissingClanMembers when a missing sender already has sender_name and only fetches truly unnamed senders', () => {
		const panelWithDeparted = {
			id: 'r-2',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: [
				{ sender_id: 'u-1', count: 1 },
				{ sender_id: 'u-left', count: 1, sender_name: 'Departed User' },
				{ sender_id: 'u-unnamed', count: 1, sender_name: '   ' }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={panelWithDeparted} message={message} isTopic={false} />);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-unnamed'] }
		});
		expect(renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name)).toEqual([
			'Alice',
			'Departed User',
			'labels.noInformationShort'
		]);
		renderer.unmount();

		mockDispatch.mockClear();
		const allNamedPanel = {
			id: 'r-3',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: [
				{ sender_id: 'u-1', count: 1 },
				{ sender_id: 'u-left', count: 1, sender_name: 'Departed User' }
			]
		};

		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={allNamedPanel} message={message} isTopic={false} />);
		});

		expect(mockDispatch).not.toHaveBeenCalled();
		expect(renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name)).toEqual(['Alice', 'Departed User']);
		renderer.unmount();
	});

	it('skips fetchMissingClanMembers for stored unnamed senders remembered in fresh profileNotFound across remounts', () => {
		mockState = {
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-1': { id: 'u-1', user: { id: 'u-1', username: 'alice', display_name: 'Alice' } }
							}
						},
						profileNotFound: {
							'u-departed-stored': Date.now() - 10_000
						}
					}
				}
			}
		};

		const storedPanel = {
			id: 'r-4',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: [
				{ sender_id: 'u-1', count: 1 },
				{ sender_id: 'u-departed-stored', count: 1 }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={storedPanel} message={message} isTopic={false} />);
		});
		expect(mockDispatch).not.toHaveBeenCalled();
		renderer.unmount();

		act(() => {
			renderer = create(
				<UserReactionPanel
					emojiShowPanel={{
						...storedPanel,
						senders: [...storedPanel.senders, { sender_id: 'u-new-missing', count: 1 }]
					}}
					message={message}
					isTopic={false}
				/>
			);
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-new-missing'] }
		});
		renderer.unmount();
	});

	it('reads SenderItem from profileCache and respects 2-min profileNotFound TTL', () => {
		const expiredTs = Date.now() - 120_001;
		const freshTs = Date.now() - 10_000;
		mockState = {
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-1': { id: 'u-1', user: { id: 'u-1', username: 'alice', display_name: 'Alice' } }
							}
						},
						profileCache: {
							'u-cached': { id: 'u-cached', clan_nick: 'Cached Reactor', user: { id: 'u-cached', username: 'cached' } }
						},
						profileNotFound: {
							'u-expired': expiredTs,
							'u-fresh': freshTs
						}
					}
				}
			}
		};

		const panel = {
			id: 'r-ttl',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: [
				{ sender_id: 'u-1', count: 1 },
				{ sender_id: 'u-cached', count: 1 },
				{ sender_id: 'u-expired', count: 1 },
				{ sender_id: 'u-fresh', count: 1 }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={panel} message={message} isTopic={false} />);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-expired'] }
		});
		expect(renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name)).toEqual([
			'Alice',
			'Cached Reactor',
			'labels.noInformationShort',
			'labels.noInformationShort'
		]);
		renderer.unmount();
	});

	it('asks once per sender across LRU profileCache evictions while mounted and re-fetches on reconnect', () => {
		mockState = {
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

		const panel = {
			id: 'r-lru',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: [
				{ sender_id: 'u-1', count: 1 },
				{ sender_id: 'u-evicted', count: 1 },
				{ sender_id: 'u-miss', count: 1 }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={panel} message={message} isTopic={false} />);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-miss'] }
		});

		mockDispatch.mockClear();
		mockState = {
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
			renderer.update(<UserReactionPanel emojiShowPanel={panel} message={message} isTopic={false} />);
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-evicted'] }
		});

		mockDispatch.mockClear();
		mockState = {
			usersClan: {
				reconnectEpoch: 1,
				byClans: {
					'clan-1': {
						...mockState.usersClan.byClans['clan-1'],
						profileCache: {},
						profileCacheEpoch: 1
					}
				}
			}
		};
		act(() => {
			renderer.update(<UserReactionPanel emojiShowPanel={panel} message={message} isTopic={false} />);
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-evicted', 'u-miss'] }
		});
		renderer.unmount();
	});

	it('fetches >100 unknown senders sequentially batch by batch and cancels remaining batches on unmount', async () => {
		const senderIds = Array.from({ length: 300 }, (_, i) => `u-${i}`);
		mockState = {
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
		mockDispatch.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					resolvers.push(resolve);
				})
		);

		const largePanel = {
			id: 'r-large',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: senderIds.map((sender_id) => ({ sender_id, count: 1 }))
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={largePanel} message={message} isTopic={false} />);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenLastCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: senderIds.slice(0, 100) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(2);
		expect(mockDispatch).toHaveBeenLastCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: senderIds.slice(100, 200) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(3);
		expect(mockDispatch).toHaveBeenLastCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: senderIds.slice(200, 300) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(3);
		renderer.unmount();

		// Unmounting mid-batch cancels remaining batches.
		mockDispatch.mockClear();
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={largePanel} message={message} isTopic={false} />);
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
		act(() => {
			renderer.unmount();
		});
		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
	});

	it('displays sender_name and sender_avatar directly without selecting from clan user store', () => {
		mockState = {
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-1': {
									id: 'u-1',
									clan_nick: 'Store Alice',
									clan_avatar: 'https://cdn.example/store-alice.png',
									user: { id: 'u-1', username: 'alice', display_name: 'Alice', avatar_url: 'https://cdn.example/user-alice.png' }
								}
							}
						}
					}
				}
			}
		};

		const directPanel = {
			id: 'r-direct',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: [
				{ sender_id: 'u-1', count: 1, sender_name: 'Event Alice', sender_avatar: 'https://cdn.example/event-alice.png' },
				{ sender_id: 'u-not-in-store', count: 2, sender_name: 'External Reactor', sender_avatar: 'https://cdn.example/external.png' }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={directPanel} message={message} isTopic={false} />);
		});

		expect(mockUseUserById).not.toHaveBeenCalled();
		expect(mockDispatch).not.toHaveBeenCalled();
		expect(renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name)).toEqual(['Event Alice', 'External Reactor']);
		expect(renderer.root.findAllByType(MockAvatarImage).map((a) => ({ username: a.props.username, src: a.props.src }))).toEqual([
			{ username: 'Event Alice', src: 'https://cdn.example/event-alice.png' },
			{ username: 'External Reactor', src: 'https://cdn.example/external.png' }
		]);
		renderer.unmount();
	});

	it('calls useUserById only for legacy unnamed senders in a mixed panel', () => {
		const mixedPanel = {
			id: 'r-mixed',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: [
				{ sender_id: 'u-named', count: 1, sender_name: 'Direct Reactor', sender_avatar: 'https://cdn.example/direct.png' },
				{ sender_id: 'u-1', count: 1 }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={mixedPanel} message={message} isTopic={false} />);
		});

		expect(mockUseUserById).toHaveBeenCalledTimes(1);
		expect(mockUseUserById).toHaveBeenCalledWith('u-1');
		expect(mockDispatch).not.toHaveBeenCalled();
		expect(renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name)).toEqual(['Direct Reactor', 'Alice']);
		expect(renderer.root.findAllByType(MockAvatarImage).map((a) => ({ username: a.props.username, src: a.props.src }))).toEqual([
			{ username: 'Direct Reactor', src: 'https://cdn.example/direct.png' },
			{ username: 'Alice', src: undefined }
		]);
		renderer.unmount();
	});
});
