import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import type { ReactElement, ReactNode } from 'react';
import { Provider } from 'react-redux';
import UserProfileModalInner from './index';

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
const mockFetchUnknownUserDecorations = jest.fn();
const MOCK_ACCOUNT = { user: { id: 'self-1', username: 'self', display_name: 'Self', avatar_url: '' } };

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }), { virtual: true });
jest.mock('@mezon/transport', () => ({ isOnline: jest.fn(), socketState: {} }), { virtual: true });

jest.mock(
	'@mezon/core',
	() => ({
		useEnsureClanMember: jest.fn(),
		useEscapeKeyClose: jest.fn(),
		useMemberStatus: () => ({ status: 'online', user_status: '' }),
		useOnClickOutside: jest.fn(),
		useSettingFooter: () => ({
			setIsShowSettingFooterStatus: jest.fn(),
			setIsShowSettingFooterInitTab: jest.fn(),
			setIsUserProfile: jest.fn(),
			setIsShowSettingProfileInitTab: jest.fn(),
			setClanIdSettingProfile: jest.fn()
		}),
		useUserById: () => undefined
	}),
	{ virtual: true }
);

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
			decorationsActions: {
				...decorations.decorationsActions,
				fetchUnknownUserDecorations: (ids: string[]) => {
					mockFetchUnknownUserDecorations(ids);
					return { type: 'decorations/fetchUnknownUserDecorations', payload: ids };
				}
			},
			selectAllAccount: () => MOCK_ACCOUNT,
			selectClanMemberInLoadedClans: () => undefined,
			selectCurrentClanId: () => 'clan-1',
			selectCurrentUserId: () => 'self-1',
			selectFriendById: () => undefined,
			selectIsProUser: () => false,
			selectModeResponsive: () => 'clan',
			selectProfileBannerByUserId: () => undefined,
			useAppDispatch: () => mockDispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => useSelector(selector),
			usersClanActions: { fetchClanMemberAcrossClans: jest.fn(() => ({ type: 'usersClan/fetch' })) }
		};
	},
	{ virtual: true }
);

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: { mzEdit: 'edit' } }), { virtual: true });

jest.mock(
	'@mezon/utils',
	() => {
		const badgeIcons = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/clanBadgeIcons');
		return {
			...badgeIcons,
			EUserSettings: { PROFILES: 'Profiles' },
			EUserStatus: { ONLINE: 'online', IDLE: 'idle', DO_NOT_DISTURB: 'dnd' },
			ModeResponsive: { MODE_CLAN: 'clan' },
			NX_CHAT_APP_ANNONYMOUS_USER_ID: 'anonymous',
			SYSTEM_SENDER_ID: '0',
			createImgproxyUrl: (url: string) => url,
			generateE2eId: (id: string) => id,
			isRealClanId: (id?: string | null) => Boolean(id && id !== '0'),
			userFrameId: () => undefined
		};
	},
	{ virtual: true }
);

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../MemberProfile/IconStatus', () => ({
	UserStatusIcon: ({ status }: { status?: string }) => <span data-e2e="mock-user-status-icon" data-status={status} />
}));
jest.mock('../ModalUserProfile/StatusProfile/groupIconBanner', () => () => null);
jest.mock('../PanelChannel/ItemPanel', () => () => null);
jest.mock('../SettingProfile/AverageColor', () => ({ getColorAverageFromURL: async () => '' }));
jest.mock('../SettingProfile/SettingRightProfile', () => ({ EActiveType: { USER_SETTING: 'user', CLAN_SETTING: 'clan' } }));
jest.mock('./AboutMe', () => () => null);
jest.mock('../ProfileBadges/ProAvatarFrame', () => ({ ProAvatarFrame: ({ children }: { children: ReactNode }) => children }));
jest.mock('../ProfileBadges/ProfileBadges', () => ({ ProNameBadge: () => null }));

const { decorationsReducer, decorationsActions, DECORATIONS_FEATURE_KEY } = jest.requireActual<
	typeof import('../../../../../store/src/lib/decorations/decorations.slice')
>('../../../../../store/src/lib/decorations/decorations.slice');
const { clanBadgesReducer, clanBadgesActions, CLAN_BADGES_FEATURE_KEY } = jest.requireActual<
	typeof import('../../../../../store/src/lib/clanBadges/clanBadges.slice')
>('../../../../../store/src/lib/clanBadges/clanBadges.slice');

describe('UserProfileModalInner clan badges', () => {
	beforeEach(() => {
		mockDispatch.mockClear();
		mockFetchClanBadges.mockClear();
		mockFetchUnknownUserDecorations.mockClear();
	});

	it('fetches decorations for non-Pro self user, fetches distinct clan ids, and renders badges including multiple from one clan', async () => {
		const store = configureStore({
			reducer: {
				[DECORATIONS_FEATURE_KEY]: decorationsReducer,
				[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer
			}
		});
		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'self-1',
				frame: 0,
				pro_plan: false,
				profile_clan_badges: [
					{ clan_id: 'c-b', badge_id: 'b-1' },
					{ clan_id: 'c-none', badge_id: 'b-1' },
					{ clan_id: 'c-a', badge_id: 'b-1' },
					{ clan_id: 'c-a', badge_id: 'b-2' }
				]
			})
		);
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'c-a',
				badges: [
					{ id: 'b-1', name: 'ALFA', icon: 1, color: 1 },
					{ id: 'b-2', name: 'NCC-rẻ', icon: 4, color: 3 }
				]
			})
		);
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'c-b',
				badges: [{ id: 'b-1', name: 'BETA', icon: 2, color: 2 }]
			})
		);
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c-none', badges: [] }));

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<UserProfileModalInner userId="self-1" onClose={jest.fn()} />
				</Provider>
			);
		});

		expect(mockFetchUnknownUserDecorations).toHaveBeenCalledWith(['self-1']);
		expect(mockFetchClanBadges).toHaveBeenCalledWith(['c-b', 'c-none', 'c-a']);

		const chips = renderer.root.findAll((node) => node.type === 'span' && Boolean(node.props?.title));
		expect(chips.map((c) => c.props.title)).toEqual(['BETA', 'ALFA', 'NCC-rẻ']);
		renderer.unmount();
	});

	it('shows online status indicator only for self profile and hides it for peer profiles', async () => {
		const store = configureStore({
			reducer: {
				[DECORATIONS_FEATURE_KEY]: decorationsReducer,
				[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer
			}
		});

		let selfRenderer!: TestRenderer;
		await act(async () => {
			selfRenderer = create(
				<Provider store={store}>
					<UserProfileModalInner userId="self-1" onClose={jest.fn()} />
				</Provider>
			);
		});

		expect(selfRenderer.root.findAll((node) => node.props?.['data-e2e'] === 'icon.profile_status')).toHaveLength(1);
		expect(selfRenderer.root.findAll((node) => node.props?.['data-e2e'] === 'mock-user-status-icon')).toHaveLength(1);
		selfRenderer.unmount();

		let peerRenderer!: TestRenderer;
		await act(async () => {
			peerRenderer = create(
				<Provider store={store}>
					<UserProfileModalInner userId="peer-1" onClose={jest.fn()} />
				</Provider>
			);
		});

		expect(peerRenderer.root.findAll((node) => node.props?.['data-e2e'] === 'icon.profile_status')).toHaveLength(0);
		expect(peerRenderer.root.findAll((node) => node.props?.['data-e2e'] === 'mock-user-status-icon')).toHaveLength(0);
		peerRenderer.unmount();
	});
});
