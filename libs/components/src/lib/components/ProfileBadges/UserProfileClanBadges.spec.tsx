import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { UserProfileClanBadges } from './UserProfileClanBadges';

type TestNode = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
};

type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestNode) => boolean) => TestNode[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (cb: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockFetchClanBadges = jest.fn();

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
				requestClanBadgesInView: (ids: string[]) => {
					mockFetchClanBadges(ids);
					return { type: 'clanBadges/requestClanBadgesInView', payload: ids };
				}
			},
			useAppDispatch: () => mockDispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => useSelector(selector)
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => {
		const badgeIcons = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/clanBadgeIcons');
		return {
			...badgeIcons,
			NX_CHAT_APP_ANNONYMOUS_USER_ID: 'anonymous',
			SYSTEM_SENDER_ID: '0'
		};
	},
	{ virtual: true }
);

const { decorationsReducer, decorationsActions, DECORATIONS_FEATURE_KEY } = jest.requireActual<
	typeof import('../../../../../store/src/lib/decorations/decorations.slice')
>('../../../../../store/src/lib/decorations/decorations.slice');
const { clanBadgesReducer, clanBadgesActions, CLAN_BADGES_FEATURE_KEY } = jest.requireActual<
	typeof import('../../../../../store/src/lib/clanBadges/clanBadges.slice')
>('../../../../../store/src/lib/clanBadges/clanBadges.slice');

const createTestStore = () =>
	configureStore({
		reducer: {
			[DECORATIONS_FEATURE_KEY]: decorationsReducer,
			[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer
		}
	});

describe('UserProfileClanBadges', () => {
	beforeEach(() => {
		mockDispatch.mockClear();
		mockFetchClanBadges.mockClear();
	});

	it('fetches distinct profile badge clan ids on open, renders multiple badges per clan in order, and omits missing badges', async () => {
		const store = createTestStore();
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'u-1',
				frame: 0,
				pro_plan: false,
				profile_clan_badges: [
					{ clan_id: 'c-1', badge_id: 'b-2' },
					{ clan_id: 'c-empty', badge_id: 'b-1' },
					{ clan_id: 'c-1', badge_id: 'b-gone' },
					{ clan_id: 'c-1', badge_id: 'b-1' },
					{ clan_id: 'c-2', badge_id: 'b-3' }
				]
			})
		);
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'c-1',
				badges: [
					{ id: 'b-1', name: 'KOMU', icon: 1, color: 1 },
					{ id: 'b-2', name: 'NCC-rẻ', icon: 2, color: 2 }
				]
			})
		);
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'c-2',
				badges: [{ id: 'b-3', name: 'người sôi nổi', icon: 8, color: 8 }]
			})
		);
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c-empty', badges: [] }));

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<UserProfileClanBadges userId="u-1" className="mt-1.5" />
				</Provider>
			);
		});

		expect(mockFetchClanBadges).toHaveBeenCalledWith(['c-1', 'c-empty', 'c-2']);
		expect(mockDispatch).toHaveBeenCalledTimes(1);

		const wrappers = renderer.root.findAll((node) => node.type === 'div' && String(node.props?.className || '').includes('flex-wrap'));
		expect(wrappers).toHaveLength(1);

		const chips = renderer.root.findAll((node) => node.type === 'span' && Boolean(node.props?.title));
		expect(chips.map((c) => c.props.title)).toEqual(['NCC-rẻ', 'KOMU', 'người sôi nổi']);
		renderer.unmount();
	});

	it('renders nothing and dispatches no fetch when user has no profile badges or is anonymous/system', async () => {
		const store = createTestStore();
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'anonymous',
				frame: 0,
				pro_plan: false,
				profile_clan_badges: [{ clan_id: 'c-1', badge_id: 'b-1' }]
			})
		);
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'c-1',
				badges: [{ id: 'b-1', name: 'ONE', icon: 1, color: 1 }]
			})
		);

		for (const props of [{ userId: 'u-empty' }, { userId: 'anonymous' }, { userId: '0' }, { userId: 'u-1', anonymous: true }]) {
			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(
					<Provider store={store}>
						<UserProfileClanBadges {...props} />
					</Provider>
				);
			});
			expect(renderer.root.findAll((node) => node.type === 'span' && Boolean(node.props?.title))).toHaveLength(0);
			renderer.unmount();
		}

		expect(mockFetchClanBadges).not.toHaveBeenCalled();
	});
});
