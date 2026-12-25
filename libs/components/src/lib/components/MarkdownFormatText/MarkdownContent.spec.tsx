import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EBacktickType } from '@mezon/utils';
import type { ReactElement } from 'react';
import '../MessageWithUser/lite-embeds';
import { MarkdownContent } from './MarkdownContent';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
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

type MockAppChannel = {
	app_id?: string;
	app_url?: string;
	clan_id?: string;
	channel_id?: string;
};

let mockAppChannelsList: MockAppChannel[] = [];
let mockChannelsByClans: Record<string, { appChannelsList?: Record<string, MockAppChannel> }> = {};
const mockGenerateAppUserHash = jest.fn((payload: { appId: string }) => ({ type: 'generateAppUserHash', payload }));
const mockDispatch = jest.fn();
const mockSelectChannelById = jest.fn((_state: unknown, channelId: string) => (channelId ? { channel_label: 'legit-channel' } : undefined));
const mockSeletClanNameById = jest.fn((_state: unknown, clanId: string) => (clanId ? 'TestClan' : undefined));
const mockWindowOpen = jest.fn();
const mockNavigate = jest.fn();
let mockClanExists = false;
const mockGetLinkInvite = jest.fn((payload: unknown): { type?: string; payload?: unknown; unwrap: () => Promise<unknown> } => ({
	type: 'getLinkInvite',
	payload,
	unwrap: () => Promise.resolve({ clan_id: 'clan-1', channel_id: '0', channel_label: '' })
}));
const mockResolveClanInvitePath = jest.fn((payload: unknown): { type?: string; payload?: unknown; unwrap: () => Promise<string> } => ({
	type: 'resolveClanInvitePath',
	payload,
	unwrap: () => Promise.resolve('/chat/clans/clan-1/channels/99')
}));
const mockOpenInviteModal = jest.fn();
const mockCloseInviteModal = jest.fn();
const mockOpenLoadingModal = jest.fn();
const mockCloseLoadingModal = jest.fn();

jest.mock('@mezon/core', () => ({ toMembersPage: (id: string) => `/members/${id}` }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		channelAppActions: { generateAppUserHash: (payload: { appId: string }) => mockGenerateAppUserHash(payload) },
		channelsActions: { setAppChannelsListShowOnPopUp: jest.fn() },
		getChannelsState: () => ({ byClans: mockChannelsByClans }),
		getStore: () => ({ getState: () => ({}) }),
		inviteActions: {
			inviteUser: jest.fn(),
			setIsClickInvite: jest.fn(),
			getLinkInvite: (payload: unknown) => mockGetLinkInvite(payload)
		},
		resolveClanInvitePath: (payload: unknown) => mockResolveClanInvitePath(payload),
		selectAppChannelById: () => undefined,
		selectAppChannelsList: () => mockAppChannelsList,
		selectChannelById: (state: unknown, channelId: string) => mockSelectChannelById(state, channelId),
		selectClanExists: () => mockClanExists,
		selectTheme: () => 'dark',
		seletClanNameById: (state: unknown, clanId: string) => mockSeletClanNameById(state, clanId),
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: { mzCheck: {}, mzCopy: {} } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/chatInviteData'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/urlSanitization'),
		...jest.requireActual<object>('../../../../../utils/src/lib/channel-app-launch'),
		EBacktickType: {
			SINGLE: 's',
			TRIPLE: 't',
			CODE: 'c',
			PRE: 'pre',
			LINK: 'lk',
			LINKYOUTUBE: 'lk_yt',
			LINKTIKTOK: 'lk_tt',
			LINKFACEBOOK: 'lk_fb'
		},
		checkInviteLinkValid: () => false,
		convertMarkdown: (markdown: string) => markdown,
		extractYouTubeVideoId: jest.requireActual<{ extractYouTubeVideoId: (url: string) => string }>(
			'../../../../../utils/src/lib/utils/embed-social'
		).extractYouTubeVideoId,
		getFacebookEmbedSize: () => ({ width: 320, height: 180 }),
		getFacebookEmbedUrl: (url: string) => url,
		getTikTokEmbedSize: () => ({ width: 320, height: 180 }),
		getTikTokEmbedUrl: (url: string) => url,
		getYouTubeEmbedSize: () => ({ width: 320, height: 180 })
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelStreamMode: { STREAM_MODE_CHANNEL: 2 } }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });
jest.mock(
	'react-modal-hook',
	() => ({
		useModal: (factory: () => unknown) =>
			factory.toString().includes('showModal') ? [mockOpenInviteModal, mockCloseInviteModal] : [mockOpenLoadingModal, mockCloseLoadingModal]
	}),
	{ virtual: true }
);
jest.mock(
	'lowlight',
	() => ({
		common: { ts: {} },
		createLowlight: jest.fn(() => ({
			registered: jest.fn(() => false),
			highlight: jest.fn(() => ({ type: 'root', children: [] })),
			highlightAuto: jest.fn(() => ({ type: 'root', children: [] }))
		}))
	}),
	{ virtual: true }
);
jest.mock('./highlight-github-dark.scss', () => ({}), { virtual: true });
jest.mock('../MessageWithUser/lite-embeds', () => ({}), { virtual: true });
jest.mock('../ContextMenu', () => ({ useMessageContextMenu: () => ({ showMessageContextMenu: jest.fn() }) }));
jest.mock('../InviteAcceptModal', () => ({ __esModule: true, default: () => null }));

const { createLowlight: mockCreateLowlight, common: mockLowlightCommon } = jest.requireMock<{
	createLowlight: jest.Mock;
	common: unknown;
}>('lowlight');
const createLowlightCallsOnImport = mockCreateLowlight.mock.calls.length;

describe('MarkdownContent lazy lowlight initialization', () => {
	it('does not initialize lowlight on module import or non-code renders, and initializes once on first code highlight', () => {
		expect(createLowlightCallsOnImport).toBe(0);
		expect(mockCreateLowlight).not.toHaveBeenCalled();

		let linkRenderer!: TestRenderer;
		act(() => {
			linkRenderer = create(
				<MarkdownContent content="https://mezon.ai/docs" isLink={true} isJumMessageEnabled={false} isTokenClickAble={true} />
			);
		});
		expect(mockCreateLowlight).not.toHaveBeenCalled();
		act(() => linkRenderer.unmount());

		let codeRenderer1!: TestRenderer;
		act(() => {
			codeRenderer1 = create(
				<MarkdownContent
					content={'ts\nconst x = 1;'}
					isBacktick={true}
					typeOfBacktick={EBacktickType.TRIPLE}
					language="ts"
					isLink={false}
					isJumMessageEnabled={false}
					isTokenClickAble={true}
				/>
			);
		});
		expect(mockCreateLowlight).toHaveBeenCalledTimes(1);
		expect(mockCreateLowlight).toHaveBeenCalledWith(mockLowlightCommon);
		act(() => codeRenderer1.unmount());

		let codeRenderer2!: TestRenderer;
		act(() => {
			codeRenderer2 = create(
				<MarkdownContent
					content={'js\nconst y = 2;'}
					isBacktick={true}
					typeOfBacktick={EBacktickType.TRIPLE}
					language="js"
					isLink={false}
					isJumMessageEnabled={false}
					isTokenClickAble={true}
				/>
			);
		});
		expect(mockCreateLowlight).toHaveBeenCalledTimes(1);
		act(() => codeRenderer2.unmount());
	});
});

describe('MarkdownContent LinkContent href sanitization', () => {
	it('omits unsafe javascript: and data: hrefs while keeping click handler and label intact', () => {
		const jsRenderer = create(
			<MarkdownContent content="javascript:alert(1)" isLink={true} isJumMessageEnabled={false} isTokenClickAble={true} />
		);
		const jsAnchor = jsRenderer.root.findAllByType('a')[0];
		expect(jsAnchor.props.href).toBeUndefined();
		expect(jsAnchor.props.children).toBe('javascript:alert(1)');
		expect(typeof jsAnchor.props.onClick).toBe('function');
		jsRenderer.unmount();

		const labeledJsRenderer = create(
			<MarkdownContent content="javascript:alert(1)" linkLabel="click me" isLink={true} isJumMessageEnabled={false} isTokenClickAble={true} />
		);
		const labeledAnchor = labeledJsRenderer.root.findAllByType('a')[0];
		expect(labeledAnchor.props.href).toBeUndefined();
		expect(labeledAnchor.props.children).toBe('click me');
		labeledJsRenderer.unmount();

		const dataRenderer = create(
			<MarkdownContent content="data:text/html,<script>alert(1)</script>" isLink={true} isJumMessageEnabled={false} isTokenClickAble={true} />
		);
		const dataAnchor = dataRenderer.root.findAllByType('a')[0];
		expect(dataAnchor.props.href).toBeUndefined();
		dataRenderer.unmount();
	});

	it('preserves safe https: and mailto: hrefs', () => {
		const httpsRenderer = create(
			<MarkdownContent content="https://mezon.ai/docs" isLink={true} isJumMessageEnabled={false} isTokenClickAble={true} />
		);
		const httpsAnchor = httpsRenderer.root.findAllByType('a')[0];
		expect(httpsAnchor.props.href).toBe('https://mezon.ai/docs');
		expect(httpsAnchor.props.children).toBe('https://mezon.ai/docs');
		httpsRenderer.unmount();

		const mailtoRenderer = create(
			<MarkdownContent content="mailto:user@example.com" isLink={true} isJumMessageEnabled={false} isTokenClickAble={true} />
		);
		const mailtoAnchor = mailtoRenderer.root.findAllByType('a')[0];
		expect(mailtoAnchor.props.href).toBe('mailto:user@example.com');
		mailtoRenderer.unmount();
	});
});

describe('MarkdownContent LinkContent channel-app URL matching', () => {
	let originalWindow: unknown;
	let hadWindow = false;

	const clickLink = async (content: string) => {
		const renderer = create(<MarkdownContent content={content} isLink={true} isJumMessageEnabled={false} isTokenClickAble={true} />);
		const anchor = renderer.root.findAllByType('a')[0];
		await (anchor.props.onClick as (event: { preventDefault: () => void }) => Promise<void>)({ preventDefault: jest.fn() });
		renderer.unmount();
	};

	beforeEach(() => {
		hadWindow = 'window' in globalThis;
		originalWindow = (globalThis as { window?: unknown }).window;
		(globalThis as unknown as { window: { open: jest.Mock } }).window = { open: mockWindowOpen };
		jest.clearAllMocks();
		mockChannelsByClans = {};
		mockAppChannelsList = [
			{
				app_id: 'legit-app-id',
				app_url: 'https://shared.host/legit-app/',
				clan_id: 'clan-1',
				channel_id: 'ch-1'
			}
		];
		mockDispatch.mockReturnValue({
			unwrap: () => Promise.resolve({ web_app_data: 'signed-legit-hash' })
		});
	});

	afterEach(() => {
		if (hadWindow) {
			(globalThis as { window?: unknown }).window = originalWindow;
		} else {
			delete (globalThis as { window?: unknown }).window;
		}
	});

	it('does not launch the legit app with its hash for a .. traversal link', async () => {
		await clickLink('https://shared.host/legit-app/../evil/');

		expect(mockGenerateAppUserHash).not.toHaveBeenCalled();
		expect(mockWindowOpen).toHaveBeenCalledWith('https://shared.host/legit-app/../evil/', '_blank', 'noopener,noreferrer');
		for (const call of mockWindowOpen.mock.calls) {
			expect(String(call[0])).not.toContain('signed-legit-hash');
		}
	});

	it('does not launch the legit app with its hash for a %2e%2e traversal link', async () => {
		await clickLink('https://shared.host/legit-app/%2e%2e/evil/');

		expect(mockGenerateAppUserHash).not.toHaveBeenCalled();
		expect(mockWindowOpen).toHaveBeenCalledWith('https://shared.host/legit-app/%2e%2e/evil/', '_blank', 'noopener,noreferrer');
	});

	it.each(['https://shared.host/evil/..%2flegit-app', 'https://shared.host/evil/..%5clegit-app', 'https://shared.host/evil/%2e%2e%2flegit-app'])(
		'does not send the hash of the legit app to %s, which the server can route to /evil/',
		async (link) => {
			await clickLink(link);

			expect(mockGenerateAppUserHash).not.toHaveBeenCalled();
			expect(mockWindowOpen).toHaveBeenCalledWith(link, '_blank', 'noopener,noreferrer');
		}
	);

	it('launches the legit app for a path that contains an encoded percent sign', async () => {
		await clickLink('https://shared.host/legit-app/50%25-off');

		expect(mockGenerateAppUserHash).toHaveBeenCalledWith({ appId: 'legit-app-id' });
	});

	it('launches the legit app with its hash for a normal link under app_url', async () => {
		await clickLink('https://shared.host/legit-app/dashboard');

		expect(mockGenerateAppUserHash).toHaveBeenCalledWith({ appId: 'legit-app-id' });
		expect(mockWindowOpen).toHaveBeenCalledWith(
			'https://shared.host/legit-app/dashboard?data=signed-legit-hash&clanId=clan-1&clanName=TestClan',
			'legit-channel',
			'width=900,height=700,noopener,noreferrer'
		);
	});

	it('matches an app whose app_url differs only in host case', async () => {
		mockAppChannelsList = [
			{
				app_id: 'legit-app-id',
				app_url: 'https://SHARED.HOST/legit-app/',
				clan_id: 'clan-1',
				channel_id: 'ch-1'
			}
		];

		await clickLink('https://shared.host/legit-app/dashboard');

		expect(mockGenerateAppUserHash).toHaveBeenCalledWith({ appId: 'legit-app-id' });
		expect(mockWindowOpen).toHaveBeenCalledWith(
			'https://shared.host/legit-app/dashboard?data=signed-legit-hash&clanId=clan-1&clanName=TestClan',
			'legit-channel',
			'width=900,height=700,noopener,noreferrer'
		);
	});

	it('ignores unparsable app_url entries without throwing and picks the longest normalized prefix', async () => {
		mockAppChannelsList = [
			{
				app_id: 'bad-app',
				app_url: 'not a valid url',
				clan_id: 'clan-1',
				channel_id: 'ch-bad'
			},
			{
				app_id: 'root-app',
				app_url: 'https://SHARED.HOST:443/',
				clan_id: 'clan-1',
				channel_id: 'ch-root'
			},
			{
				app_id: 'legit-app-id',
				app_url: 'https://shared.host/legit-app/',
				clan_id: 'clan-1',
				channel_id: 'ch-1'
			}
		];

		await clickLink('https://shared.host/legit-app/page');

		expect(mockGenerateAppUserHash).toHaveBeenCalledWith({ appId: 'legit-app-id' });
	});

	it('ignores legacy non-http(s) app_url entries without generating an app user hash', async () => {
		mockAppChannelsList = [
			{
				app_id: 'legacy-js-app',
				app_url: 'javascript://shared.host/evil/',
				clan_id: 'clan-1',
				channel_id: 'ch-js'
			}
		];

		await clickLink('javascript://shared.host/evil/page');

		expect(mockGenerateAppUserHash).not.toHaveBeenCalled();
		expect(mockWindowOpen).not.toHaveBeenCalled();
	});
});

describe('MarkdownContent YouTube embed videoId guard', () => {
	it('extracts only the 11-char videoId when a YouTube URL carries CSS url() injection payload', () => {
		const craftedUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ"),url("https://evil.example/t.png';
		const renderer = create(
			<MarkdownContent
				content={craftedUrl}
				isLink={true}
				typeOfBacktick={EBacktickType.LINKYOUTUBE}
				isJumMessageEnabled={false}
				isTokenClickAble={true}
			/>
		);
		const embeds = renderer.root.findAllByType('lite-youtube');
		expect(embeds).toHaveLength(1);
		expect(embeds[0].props.videoid).toBe('dQw4w9WgXcQ');
		renderer.unmount();
	});

	it('renders lite-youtube with the expected videoId for normal YouTube URLs', () => {
		const renderer = create(
			<MarkdownContent
				content="https://youtu.be/dQw4w9WgXcQ"
				isLink={true}
				typeOfBacktick={EBacktickType.LINKYOUTUBE}
				isJumMessageEnabled={false}
				isTokenClickAble={true}
			/>
		);
		const embeds = renderer.root.findAllByType('lite-youtube');
		expect(embeds).toHaveLength(1);
		expect(embeds[0].props.videoid).toBe('dQw4w9WgXcQ');
		renderer.unmount();
	});

	it('renders no lite-youtube embed when the YouTube videoId is shorter than 11 characters', () => {
		const shortIdRenderer = create(
			<MarkdownContent
				content="https://www.youtube.com/watch?v=short"
				isLink={true}
				typeOfBacktick={EBacktickType.LINKYOUTUBE}
				isJumMessageEnabled={false}
				isTokenClickAble={true}
			/>
		);
		expect(shortIdRenderer.root.findAllByType('lite-youtube')).toHaveLength(0);
		shortIdRenderer.unmount();

		const shortInjectedRenderer = create(
			<MarkdownContent
				content='https://www.youtube.com/watch?v=abc"),url("https://evil.example/t.png'
				isLink={true}
				typeOfBacktick={EBacktickType.LINKYOUTUBE}
				isJumMessageEnabled={false}
				isTokenClickAble={true}
			/>
		);
		expect(shortInjectedRenderer.root.findAllByType('lite-youtube')).toHaveLength(0);
		shortInjectedRenderer.unmount();
	});
});

describe('MarkdownContent LinkContent invite navigation guards', () => {
	const inviteUrl = 'https://mezon.ai/invite/1234567890123456789';
	let originalRedirectUri: string | undefined;
	let hadWindow = false;
	let originalWindow: unknown;

	const flushMicrotasks = async () => {
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
	};

	const renderInviteLink = () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MarkdownContent content={inviteUrl} isLink={true} isJumMessageEnabled={false} isTokenClickAble={true} />);
		});
		return renderer;
	};

	const clickInviteLink = (renderer: TestRenderer) => {
		const anchor = renderer.root.findAllByType('a')[0];
		return (anchor.props.onClick as (event: { preventDefault: () => void }) => Promise<void>)({ preventDefault: jest.fn() });
	};

	beforeEach(() => {
		originalRedirectUri = process.env.NX_CHAT_APP_REDIRECT_URI;
		process.env.NX_CHAT_APP_REDIRECT_URI = 'https://mezon.ai';
		hadWindow = 'window' in globalThis;
		originalWindow = (globalThis as { window?: unknown }).window;
		(globalThis as unknown as { window: { location: { pathname: string; search: string } } }).window = {
			location: { pathname: '/chat/clans/1/channels/1', search: '' }
		};
		jest.clearAllMocks();
		mockClanExists = false;
		mockDispatch.mockImplementation((action: unknown) => action);
		mockGetLinkInvite.mockImplementation((payload: unknown) => ({
			type: 'getLinkInvite',
			payload,
			unwrap: () => Promise.resolve({ clan_id: 'clan-1', channel_id: '0', channel_label: '' })
		}));
		mockResolveClanInvitePath.mockImplementation((payload: unknown) => ({
			type: 'resolveClanInvitePath',
			payload,
			unwrap: () => Promise.resolve('/chat/clans/clan-1/channels/99')
		}));
	});

	afterEach(() => {
		if (originalRedirectUri === undefined) {
			delete process.env.NX_CHAT_APP_REDIRECT_URI;
		} else {
			process.env.NX_CHAT_APP_REDIRECT_URI = originalRedirectUri;
		}
		if (hadWindow) {
			(globalThis as { window?: unknown }).window = originalWindow;
		} else {
			delete (globalThis as { window?: unknown }).window;
		}
	});

	it('navigates to resolved clan invite path when staying on the view', async () => {
		mockClanExists = true;
		const renderer = renderInviteLink();
		await act(async () => {
			await clickInviteLink(renderer);
		});
		expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan-1/channels/99');
		expect(mockCloseLoadingModal).toHaveBeenCalled();
		expect(mockOpenInviteModal).not.toHaveBeenCalled();
		act(() => renderer.unmount());
	});

	it('skips navigate when unmounted while resolveClanInvitePath is pending', async () => {
		mockClanExists = true;
		let resolvePath: (path: string) => void = () => undefined;
		mockResolveClanInvitePath.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<string>((resolve) => {
					resolvePath = resolve;
				})
		}));

		const renderer = renderInviteLink();
		let clickPromise!: Promise<void>;
		act(() => {
			clickPromise = clickInviteLink(renderer);
		});
		await act(async () => {
			await flushMicrotasks();
		});
		expect(mockResolveClanInvitePath).toHaveBeenCalledTimes(1);

		act(() => renderer.unmount());
		await act(async () => {
			resolvePath('/chat/clans/clan-1/channels/99');
			await clickPromise;
		});
		expect(mockNavigate).not.toHaveBeenCalled();
	});

	it('skips navigate and closes loading modal when window.location changes while resolveClanInvitePath is pending', async () => {
		mockClanExists = true;
		let resolvePath: (path: string) => void = () => undefined;
		mockResolveClanInvitePath.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<string>((resolve) => {
					resolvePath = resolve;
				})
		}));

		const renderer = renderInviteLink();
		let clickPromise!: Promise<void>;
		act(() => {
			clickPromise = clickInviteLink(renderer);
		});
		await act(async () => {
			await flushMicrotasks();
		});
		expect(mockResolveClanInvitePath).toHaveBeenCalledTimes(1);

		(globalThis as unknown as { window: { location: { pathname: string; search: string } } }).window.location.pathname =
			'/chat/clans/1/channels/2';
		await act(async () => {
			resolvePath('/chat/clans/clan-1/channels/99');
			await clickPromise;
		});
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockCloseLoadingModal).toHaveBeenCalled();
		act(() => renderer.unmount());
	});

	it('skips opening invite modal and navigate when unmounted while getLinkInvite is pending', async () => {
		mockClanExists = false;
		let resolveInvite: (value: { clan_id: string; channel_id: string; channel_label: string }) => void = () => undefined;
		mockGetLinkInvite.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<{ clan_id: string; channel_id: string; channel_label: string }>((resolve) => {
					resolveInvite = resolve;
				})
		}));

		const renderer = renderInviteLink();
		let clickPromise!: Promise<void>;
		act(() => {
			clickPromise = clickInviteLink(renderer);
		});
		await act(async () => {
			await flushMicrotasks();
		});
		expect(mockGetLinkInvite).toHaveBeenCalledTimes(1);

		act(() => renderer.unmount());
		await act(async () => {
			resolveInvite({ clan_id: 'clan-1', channel_id: '0', channel_label: '' });
			await clickPromise;
		});
		expect(mockOpenInviteModal).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
	});
});
