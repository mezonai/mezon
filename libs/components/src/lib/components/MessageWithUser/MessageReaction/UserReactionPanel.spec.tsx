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
	create: (element: ReactElement, options: { createNodeMock: () => unknown }) => TestRenderer;
}>('react-test-renderer');

const mockEnsureClanMembers = jest.fn();
let mockState: Record<string, any> = {};
const mockUseUserById = jest.fn((uid?: string) => (uid ? mockState.usersClan?.byClans?.['clan-1']?.entities?.entities?.[uid] : undefined));

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userId: 'me-1' }),
		useChatReaction: () => ({ reactionMessageDispatch: jest.fn() }),
		useEnsureClanMembers: (clanId: string, userIds: unknown[]) => mockEnsureClanMembers(clanId, userIds),
		useUserById: (uid?: string) => mockUseUserById(uid)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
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
		useAppSelector: (selector: (state: any) => unknown) => selector(mockState)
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
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0'),
		mergeRefs: (ref: unknown) => ref,
		useResizeObserver: () => undefined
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

	let list: { scrollTop: number; clientHeight: number; scrollHeight: number };

	beforeEach(() => {
		list = { scrollTop: 0, clientHeight: 160, scrollHeight: 160 };
		mockEnsureClanMembers.mockReset();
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

	it('looks up the senders on screen and renders the name once loaded', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={emojiShowPanel} message={message} isTopic={false} />, {
				createNodeMock: () => list
			});
		});

		expect(mockEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', ['u-1', 'u-old']);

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

	it('does not look up a sender that already carries a name or no longer reacts', () => {
		const panelWithDeparted = {
			id: 'r-2',
			emojiId: 'e-1',
			emoji: ':thumbsup:',
			senders: [
				{ sender_id: 'u-1', count: 1 },
				{ sender_id: 'u-removed', count: 0 },
				{ sender_id: 'u-left', count: 1, sender_name: 'Departed User' },
				{ sender_id: 'u-unnamed', count: 1, sender_name: '   ' }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={panelWithDeparted} message={message} isTopic={false} />, {
				createNodeMock: () => list
			});
		});

		expect(mockEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', ['u-1', undefined, 'u-unnamed']);
		expect(renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name)).toEqual([
			'Alice',
			'Departed User',
			'labels.noInformationShort'
		]);
		renderer.unmount();
	});

	it('asks only for the few senders the panel has room for, and follows the scroll', () => {
		jest.useFakeTimers({ doNotFake: ['performance'] });
		const senders = Array.from({ length: 600 }, (_, i) => ({ sender_id: `s-${i}`, count: 1 }));
		const ids = (from: number, to: number) => senders.slice(from, to).map((sender) => sender.sender_id);
		list.scrollHeight = 600 * 36;
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={{ ...emojiShowPanel, senders }} message={message} isTopic={false} />, {
				createNodeMock: () => list
			});
		});
		expect(mockEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', ids(0, 10));

		list.scrollTop = 400 * 36;
		const scrollArea = renderer.root.findAllByType('div').find((node) => node.props.onScroll) as TestInstance;
		act(() => (scrollArea.props.onScroll as () => void)());
		act(() => jest.advanceTimersByTime(200));
		expect(mockEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', ids(395, 410));
		renderer.unmount();
		jest.useRealTimers();
	});

	it('reads the name of a sender from profileCache', () => {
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
				{ sender_id: 'u-cached', count: 1 }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<UserReactionPanel emojiShowPanel={panel} message={message} isTopic={false} />, { createNodeMock: () => list });
		});

		expect(renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name)).toEqual(['Alice', 'Cached Reactor']);
		renderer.unmount();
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
			renderer = create(<UserReactionPanel emojiShowPanel={directPanel} message={message} isTopic={false} />, {
				createNodeMock: () => list
			});
		});

		expect(mockUseUserById).not.toHaveBeenCalled();
		expect(mockEnsureClanMembers).toHaveBeenLastCalledWith('', [undefined, undefined]);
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
			renderer = create(<UserReactionPanel emojiShowPanel={mixedPanel} message={message} isTopic={false} />, {
				createNodeMock: () => list
			});
		});

		expect(mockUseUserById).toHaveBeenCalledWith('u-1');
		expect(mockUseUserById).not.toHaveBeenCalledWith('u-named');
		expect(new Set(mockUseUserById.mock.calls.map(([id]) => id))).toEqual(new Set(['u-1']));
		expect(mockEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', [undefined, 'u-1']);
		expect(renderer.root.findAllByType(MockNameComponent).map((n) => n.props.name)).toEqual(['Direct Reactor', 'Alice']);
		expect(renderer.root.findAllByType(MockAvatarImage).map((a) => ({ username: a.props.username, src: a.props.src }))).toEqual([
			{ username: 'Direct Reactor', src: 'https://cdn.example/direct.png' },
			{ username: 'Alice', src: undefined }
		]);
		renderer.unmount();
	});
});
