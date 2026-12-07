import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import AddFriendPage from './addFriendPage';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
	findAllByType: (type: string) => TestInstance[];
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
jest.mock(
	'@mezon/components',
	() => ({
		ProNameBadge: () => null,
		UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
	}),
	{ virtual: true }
);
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
		createImgproxyUrl: (url: string) => url
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ safeJSONParse: (s: string) => JSON.parse(s) }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-qr-code', () => ({
	__esModule: true,
	default: (props: Record<string, unknown>) => <div data-testid="qr-code" data-value={props.value} />
}));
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

	it('decodes unencoded base64 where + became space, uses normalized data in QR and deeplink, and does not render Chat Now', async () => {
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
		const qrNode = renderer.root.findAllByType('div').find((node) => node.props['data-testid'] === 'qr-code');
		expect(qrNode).toBeDefined();
		expect(qrNode?.props['data-value']).toBe(`${expectedOrigin}/chat/1840678901234567890?data=${rawBase64}`);
		expect(mockOpenAppDeeplink).toHaveBeenCalledWith(`invite/chat/1840678901234567890?data=${rawBase64}`);

		const buttons = renderer.root.findAllByType('button');
		expect(buttons).toHaveLength(0);
		renderer.unmount();
	});
});
