import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { DecorationsState } from '@mezon/store';
import type { IMessageWithUser } from '@mezon/utils';
import { configureStore } from '@reduxjs/toolkit';
import { Profiler, type ReactElement, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import MessageHead from './MessageHead';

type TestNode = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
};

type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestNode) => boolean) => TestNode[];
		findAllByType: (type: unknown) => TestNode[];
	};
	toJSON: () => unknown;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (cb: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockFetchClanBadges = jest.fn();
let mockRoleIcon: string | undefined;

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }), { virtual: true });
jest.mock('@mezon/transport', () => ({ isOnline: jest.fn(), socketState: {} }), { virtual: true });

jest.mock(
	'@mezon/store',
	() => {
		const { useSelector } = jest.requireActual<typeof import('react-redux')>('react-redux');
		const decorations = jest.requireActual<typeof import('../../../../../store/src/lib/decorations/decorations.slice')>(
			'../../../../../store/src/lib/decorations/decorations.slice'
		);
		const clanBadges = jest.requireActual<typeof import('../../../../../store/src/lib/clanBadges/clanBadges.slice')>(
			'../../../../../store/src/lib/clanBadges/clanBadges.slice'
		);
		return {
			...decorations,
			...clanBadges,
			clanBadgesActions: {
				...clanBadges.clanBadgesActions,
				requestClanBadgesInView: (...args: unknown[]) => {
					mockFetchClanBadges(...args);
					return { type: 'clanBadges/requestClanBadgesInView' };
				}
			},
			selectIsProUser: (state: Record<string, Record<string, Record<string, unknown>>>, userId?: string) =>
				Boolean(userId && state.decorations?.pro?.[userId] === true),
			selectMemberClanByUserId: () => undefined,
			selectNameBadge: (state: { decorations: DecorationsState }, userId = '') =>
				state.decorations.messageClanBadge[userId] ||
				(state.decorations.pro[userId] && state.decorations.showProBadge[userId] ? decorations.NAME_BADGE_PRO : ''),
			selectTheme: () => 'dark',
			selectUserDecorationFrame: () => 0,
			useAppDispatch: () => mockDispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => useSelector(selector)
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/core',
	() => ({
		getShowName: (clanNick: string, displayName: string, username: string) => clanNick || displayName || username,
		useColorsRoleById: () => ({ highestPermissionRoleColor: undefined, highestPermissionRoleIcon: mockRoleIcon })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: ({ icon }: { icon: string }) => <span data-testid={`icon-${icon}`} />,
		MzIcons16: { mzAnonymous: 'mzAnonymous' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => {
		const badgeIcons = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/clanBadgeIcons');
		return {
			...badgeIcons,
			DEFAULT_MESSAGE_CREATOR_NAME_DISPLAY_COLOR: '#ffffff',
			NX_CHAT_APP_ANNONYMOUS_USER_ID: 'anonymous',
			SYSTEM_SENDER_ID: '0',
			TypeMessage: { Chat: 0, Ephemeral: 12 },
			convertTimeStringI18n: () => '12:00',
			convertUnixSecondsToTimeString: () => '12:00',
			createImgproxyUrl: (url: string) => url,
			generateE2eId: (id: string) => id
		};
	},
	{ virtual: true }
);

jest.mock('mezon-js', () => ({
	ChannelStreamMode: {
		STREAM_MODE_CHANNEL: 2,
		STREAM_MODE_GROUP: 3,
		STREAM_MODE_DM: 4,
		STREAM_MODE_THREAD: 6
	}
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } })
}));

jest.mock('rc-tooltip', () => ({
	__esModule: true,
	default: ({ children }: { children: ReactNode }) => children
}));

jest.mock('./usePendingNames', () => ({
	__esModule: true,
	default: () => ({ pendingClannick: '', pendingDisplayName: '', pendingUserName: '' })
}));

const { decorationsReducer, decorationsActions, DECORATIONS_FEATURE_KEY } = jest.requireActual<
	typeof import('../../../../../store/src/lib/decorations/decorations.slice')
>('../../../../../store/src/lib/decorations/decorations.slice');
const { clanBadgesReducer, clanBadgesActions, CLAN_BADGES_FEATURE_KEY } = jest.requireActual<
	typeof import('../../../../../store/src/lib/clanBadges/clanBadges.slice')
>('../../../../../store/src/lib/clanBadges/clanBadges.slice');

const buildMessage = (overrides: Partial<IMessageWithUser> = {}): IMessageWithUser =>
	({
		id: 'msg-1',
		sender_id: 'user-1',
		username: 'alice',
		display_name: 'Alice',
		create_time_seconds: 1700000000,
		content: { t: 'hi' },
		...overrides
	}) as IMessageWithUser;

const createTestStore = () =>
	configureStore({
		reducer: {
			[DECORATIONS_FEATURE_KEY]: decorationsReducer,
			[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer
		}
	});

const findClanChips = (renderer: TestRenderer) => renderer.root.findAll((node) => node.type === 'span' && Boolean(node.props?.title));
const findProBadges = (renderer: TestRenderer) =>
	renderer.root.findAll((node) => node.type === 'span' && node.props?.['aria-label'] === 'badges.mezonPro');

describe('MessageHead clan badge', () => {
	const originalEnv = process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID;

	beforeEach(() => {
		process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID = 'anonymous';
		mockDispatch.mockClear();
		mockFetchClanBadges.mockClear();
		mockRoleIcon = undefined;
	});

	afterEach(() => {
		process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID = originalEnv;
	});

	it('renders nothing and triggers no fetch or extra render when sender has no badge and unrelated users update', async () => {
		const store = createTestStore();
		const onHeadRender = jest.fn();

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<Profiler id="head" onRender={onHeadRender}>
						<MessageHead message={buildMessage({ sender_id: 'user-no-badge' })} mode={2} />
					</Profiler>
				</Provider>
			);
		});

		expect(onHeadRender).toHaveBeenCalledTimes(1);
		expect(findClanChips(renderer)).toHaveLength(0);
		expect(findProBadges(renderer)).toHaveLength(0);
		expect(mockFetchClanBadges).not.toHaveBeenCalled();

		await act(async () => {
			store.dispatch(
				decorationsActions.receiveDecorationUpdated({
					userId: 'other-user',
					frame: 0,
					pro_plan: false,
					clan_badge: { clan_id: 'clan-1', badge_id: 'b-1' }
				})
			);
			store.dispatch(
				clanBadgesActions.receiveClanBadgesUpdated({
					clanId: 'clan-1',
					badges: [{ id: 'b-1', name: 'OTHR', icon: 3, color: 1 }]
				})
			);
		});

		expect(onHeadRender).toHaveBeenCalledTimes(1);
		expect(findClanChips(renderer)).toHaveLength(0);
		expect(findProBadges(renderer)).toHaveLength(0);
		expect(mockFetchClanBadges).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('shows the clan badge instead of Pro, and nothing, never Pro, while its look is unknown or when it is gone', async () => {
		const store = createTestStore();
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'user-1',
				frame: 0,
				pro_plan: true,
				show_pro_badge: true,
				clan_badge: { clan_id: 'clan-1', badge_id: 'b-1' }
			})
		);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<MessageHead message={buildMessage()} mode={2} />
				</Provider>
			);
		});

		expect(findClanChips(renderer)).toHaveLength(0);
		expect(findProBadges(renderer)).toHaveLength(0);

		await act(async () => {
			store.dispatch(
				clanBadgesActions.receiveClanBadgesUpdated({
					clanId: 'clan-1',
					badges: [{ id: 'b-1', name: 'KOMU', icon: 18, color: 1 }]
				})
			);
		});

		expect(findClanChips(renderer).map((node) => node.props.title)).toEqual(['KOMU']);
		expect(findProBadges(renderer)).toHaveLength(0);

		await act(async () => {
			store.dispatch(
				clanBadgesActions.receiveClanBadgesUpdated({
					clanId: 'clan-1',
					badges: []
				})
			);
		});

		expect(findClanChips(renderer)).toHaveLength(0);
		expect(findProBadges(renderer)).toHaveLength(0);

		await act(async () => {
			store.dispatch(
				decorationsActions.receiveDecorationUpdated({
					userId: 'user-1',
					frame: 0,
					pro_plan: true,
					show_pro_badge: true,
					profile_clan_badges: []
				})
			);
		});
		expect(findClanChips(renderer)).toHaveLength(0);
		expect(findProBadges(renderer)).toHaveLength(1);

		renderer.unmount();
	});

	it('renders the clan badge chip in clan, thread, DM, and group heads and bubbles click to head onClick', async () => {
		const store = createTestStore();
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'user-1',
				frame: 0,
				pro_plan: false,
				clan_badge: { clan_id: 'clan-1', badge_id: 'b-1' }
			})
		);
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'clan-1',
				badges: [{ id: 'b-1', name: 'Mezoner', icon: 4, color: 2 }]
			})
		);

		for (const mode of [2, 6, 4, 3]) {
			const onClick = jest.fn();
			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(
					<Provider store={store}>
						<MessageHead message={buildMessage()} mode={mode} onClick={onClick} />
					</Provider>
				);
			});

			const chips = renderer.root.findAll((node) => node.type === 'span' && node.props?.title === 'Mezoner');
			expect(chips).toHaveLength(1);
			const headButton = renderer.root.findAll((node) => node.type === 'div' && node.props?.role === 'button')[0];
			expect(headButton).toBeDefined();
			await act(async () => {
				(headButton.props.onClick as (e: unknown) => void)({ target: chips[0] });
			});
			expect(onClick).toHaveBeenCalledTimes(1);
			renderer.unmount();
		}
	});

	it('puts the badge after the role icon', async () => {
		mockRoleIcon = 'role.png';
		const store = createTestStore();
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'user-1',
				frame: 0,
				pro_plan: false,
				clan_badge: { clan_id: 'clan-1', badge_id: 'b-1' }
			})
		);
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'clan-1', badges: [{ id: 'b-1', name: 'KOMU', icon: 18, color: 1 }] }));

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<MessageHead message={buildMessage()} mode={2} />
				</Provider>
			);
		});
		const order = renderer.root
			.findAll(({ type, props }) => (type === 'img' && props.src === 'role.png') || (type === 'span' && Boolean(props.title)))
			.map(({ props }) => props.src || props.title);
		expect(order).toEqual(['role.png', 'KOMU']);
		renderer.unmount();
	});

	it('shows the same badge in search results and none for anonymous or system senders', async () => {
		const store = createTestStore();
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'anonymous',
				frame: 0,
				pro_plan: true,
				show_pro_badge: true,
				clan_badge: { clan_id: 'clan-1', badge_id: 'b-1' }
			})
		);
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: '0',
				frame: 0,
				pro_plan: true,
				show_pro_badge: true,
				clan_badge: { clan_id: 'clan-1', badge_id: 'b-1' }
			})
		);
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'user-1',
				frame: 0,
				pro_plan: true,
				show_pro_badge: true,
				clan_badge: { clan_id: 'clan-1', badge_id: 'b-1' }
			})
		);
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'clan-1',
				badges: [{ id: 'b-1', name: 'MEZN', icon: 4, color: 2 }]
			})
		);

		for (const item of [
			{ message: buildMessage({ sender_id: 'anonymous' }), mode: 2, isSearchMessage: false },
			{ message: buildMessage({ sender_id: 'user-1', isAnonymous: true }), mode: 2, isSearchMessage: false },
			{ message: buildMessage({ sender_id: '0' }), mode: 2, isSearchMessage: false }
		]) {
			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(
					<Provider store={store}>
						<MessageHead message={item.message} mode={item.mode} isSearchMessage={item.isSearchMessage} />
					</Provider>
				);
			});
			expect(findClanChips(renderer)).toHaveLength(0);
			expect(findProBadges(renderer)).toHaveLength(0);
			renderer.unmount();
		}

		for (const mode of [2, 4]) {
			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(
					<Provider store={store}>
						<MessageHead message={buildMessage({ sender_id: 'user-1' })} mode={mode} isSearchMessage={true} />
					</Provider>
				);
			});
			expect(findClanChips(renderer).map((node) => node.props.title)).toEqual(['MEZN']);
			expect(findProBadges(renderer)).toHaveLength(0);
			renderer.unmount();
		}
	});
});
