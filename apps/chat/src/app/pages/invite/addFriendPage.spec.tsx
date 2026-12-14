import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ProfileQrCard } from '@mezon/components';
import { buildProfileQrUrl, decodeChatInviteData, readProfileInvite } from '@mezon/utils';
import type { ReactElement } from 'react';
import AddFriendPage from './addFriendPage';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAllByType: (type: unknown) => TestInstance[];
};

type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockSearchParams = new URLSearchParams();
let mockUsername: string | undefined = '1840678901234567890';
let mockIsFollower = true;
const mockNavigate = jest.fn();
const mockDispatch = jest.fn(() => ({
	unwrap: () => Promise.resolve({ is_follower: mockIsFollower })
}));
const mockOpenAppDeeplink = jest.fn();
let mockIsMobile = false;

jest.mock('@mezon/assets', () => ({ mezonAppIcon: 'mezon-icon.png' }), { virtual: true });
jest.mock('@mezon/components', () => jest.requireActual('../../../../../../libs/components/src/lib/components/SettingAccount/ProfileQrCard'), {
	virtual: true
});
jest.mock('../../../../../../libs/components/src/lib/components/ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
}));
jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({
			userProfile: {
				user: {
					id: 'current-user-1',
					username: 'alice',
					display_name: 'Alice',
					avatar_url: 'https://cdn.mezon.ai/alice.png'
				}
			}
		})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		checkMutableRelationship: jest.fn((payload: unknown) => ({ type: 'invite/checkMutableRelationship', payload })),
		selectAddFriendRequestLoading: () => false,
		sendRequestAddFriend: jest.fn((payload: unknown) => ({ type: 'invite/sendRequestAddFriend', payload })),
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons16: { mzVerified: 'verified' },
		MzIcons20: { mzSpinner: 'spinner' },
		SpinningIcon: () => null
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/chatInviteData'),
		generateE2eId: (id: string) => id,
		createImgproxyUrl: (url: string) => url
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ safeJSONParse: (s: string) => JSON.parse(s) }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock(
	'react-router-dom',
	() => ({
		useNavigate: () => mockNavigate,
		useParams: () => ({ username: mockUsername }),
		useSearchParams: () => [mockSearchParams]
	}),
	{ virtual: true }
);
jest.mock('react-toastify', () => ({ toast: { success: jest.fn() } }));
jest.mock('../../utils/deeplink', () => ({
	isMobileBrowser: () => mockIsMobile,
	openAppDeeplink: (path: string) => mockOpenAppDeeplink(path)
}));

describe('AddFriendPage', () => {
	beforeEach(() => {
		mockSearchParams = new URLSearchParams();
		mockUsername = '1840678901234567890';
		mockIsFollower = true;
		mockIsMobile = false;
		mockNavigate.mockClear();
		mockDispatch.mockClear();
		mockOpenAppDeeplink.mockClear();

		Object.defineProperty(globalThis, 'window', {
			value: { location: { origin: 'https://mezon.ai' } },
			configurable: true,
			writable: true
		});
	});

	it('restores legacy base64 with a + in the app link and shows a compact QR for the same profile', async () => {
		mockIsMobile = true;
		const payload = {
			id: '1840678901234567890',
			name: 'Bot~~~',
			avatar: 'https://cdn.mezon.ai/bot.png'
		};
		const rawBase64 = btoa(encodeURIComponent(JSON.stringify(payload)));
		expect(rawBase64).toContain('+');
		mockSearchParams = new URLSearchParams(`data=${rawBase64}`);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<AddFriendPage />);
		});

		const heading = renderer.root.findAllByType('h2')[0];
		expect(heading.props.children).toBe('Bot~~~');

		const expectedOrigin = process.env.NX_CHAT_APP_REDIRECT_URI || 'https://mezon.ai';
		const [card] = renderer.root.findAllByType(ProfileQrCard);
		expect(card.findAllByType('img').map((img) => img.props.src)).toEqual([payload.avatar, 'mezon-icon.png']);
		const [qr] = card.findAllByType('svg');
		const url = new URL(card.props.value as string);
		expect(url.origin).toBe(expectedOrigin);
		expect(url.pathname).toBe('/chat/1840678901234567890');
		expect(readProfileInvite(payload.id, url.searchParams).profile).toEqual(payload);
		expect(url.search.length).toBeLessThan(rawBase64.length);
		expect(qr.findAllByType('path')[0].props.strokeLinecap).toBe('round');
		expect(mockOpenAppDeeplink).toHaveBeenCalledWith(`invite/chat/1840678901234567890?data=${encodeURIComponent(rawBase64)}`);

		const buttons = renderer.root.findAllByType('button');
		expect(buttons).toHaveLength(0);
		renderer.unmount();
	});

	it('restores the avatar, app link and friend request target when opening a compact QR', async () => {
		mockUsername = 'anh.minhnguyen';
		mockIsFollower = false;
		mockIsMobile = true;
		const payload = {
			id: '1840678901234567890',
			name: mockUsername,
			avatar: 'https://profile.mezon.ai/1234567890123456/1234567890123456789_photo_avatar_example_1234567890123456789.jpg'
		};
		const url = new URL(buildProfileQrUrl('https://mezon.ai', mockUsername, payload));
		mockSearchParams = url.searchParams;

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<AddFriendPage />);
		});
		const [card] = renderer.root.findAllByType(ProfileQrCard);
		expect(card.props).toMatchObject({ displayName: payload.name, userId: payload.id, avatarUrl: payload.avatar });
		// This profile previously needed a 65 × 65 grid.
		const [qr] = card.findAllByType('svg');
		const gridSize = Number(String(qr.props.viewBox).split(' ')[2]);
		expect(gridSize).toBeLessThanOrEqual(45);
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'invite/checkMutableRelationship', payload: { userId: payload.id } });
		const [deeplink] = mockOpenAppDeeplink.mock.calls[0];
		const appUrl = new URL(`mezon.ai://${deeplink}`);
		expect(appUrl.pathname).toBe(`/chat/${mockUsername}`);
		expect(decodeChatInviteData(appUrl.searchParams.get('data'))).toEqual(payload);
		const [addFriend] = renderer.root.findAllByType('button');
		await act(async () => {
			await (addFriend.props.onClick as () => Promise<void>)();
		});
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'invite/sendRequestAddFriend', payload: { usernames: mockUsername } });
		renderer.unmount();
	});

	it('encodes username containing /, ? and # and omits ?data= when data is absent', async () => {
		mockIsMobile = true;
		mockUsername = '1/../login/2?x#y';
		mockSearchParams = new URLSearchParams();

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<AddFriendPage />);
		});

		const [card] = renderer.root.findAllByType(ProfileQrCard);
		expect(card.props.value).toMatch(/\/chat\/1%2F\.\.%2Flogin%2F2%3Fx%23y$/);
		expect(mockOpenAppDeeplink).toHaveBeenCalledWith('invite/chat/1%2F..%2Flogin%2F2%3Fx%23y');
		renderer.unmount();
	});

	it('encodes data containing +, / and = so it survives a URLSearchParams round trip', async () => {
		mockIsMobile = true;
		mockUsername = '1840678901234567890';
		mockSearchParams = new URLSearchParams([['data', 'abc+def/ghi==']]);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<AddFriendPage />);
		});

		expect(mockOpenAppDeeplink).toHaveBeenCalledWith('invite/chat/1840678901234567890?data=abc%2Bdef%2Fghi%3D%3D');
		const pathArg = mockOpenAppDeeplink.mock.calls[0][0] as string;
		const query = pathArg.split('?')[1];
		expect(new URLSearchParams(query).get('data')).toBe('abc+def/ghi==');
		renderer.unmount();
	});

	it('keeps a crafted username and data inside the profile QR link', async () => {
		mockUsername = 'a/b?login_id=999&x=';
		mockSearchParams = new URLSearchParams([['data', 'x&login_id=999']]);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<AddFriendPage />);
		});

		const [card] = renderer.root.findAllByType(ProfileQrCard);
		expect(card.props.value).toMatch(/\/chat\/a%2Fb%3Flogin_id%3D999%26x%3D\?data=x%26login_id%3D999$/);
		renderer.unmount();
	});

	it('does not open deeplink when username is undefined', async () => {
		mockIsMobile = true;
		mockUsername = undefined;
		mockSearchParams = new URLSearchParams();

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<AddFriendPage />);
		});

		expect(mockOpenAppDeeplink).not.toHaveBeenCalled();
		renderer.unmount();
	});
});
