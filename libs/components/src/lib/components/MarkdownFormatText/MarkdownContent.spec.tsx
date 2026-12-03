import { describe, expect, it, jest } from '@jest/globals';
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

const { create } = jest.requireActual<{
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock('@mezon/core', () => ({ toMembersPage: (id: string) => `/members/${id}` }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		channelAppActions: { generateAppUserHash: jest.fn() },
		channelsActions: { setAppChannelsListShowOnPopUp: jest.fn() },
		getChannelsState: () => ({ byClans: {} }),
		getStore: () => ({ getState: () => ({}) }),
		inviteActions: { inviteUser: jest.fn(), setIsClickInvite: jest.fn(), getLinkInvite: jest.fn() },
		selectAppChannelById: () => undefined,
		selectAppChannelsList: () => [],
		selectChannelById: () => undefined,
		selectClanExists: () => false,
		selectTheme: () => 'dark',
		seletClanNameById: () => undefined,
		useAppDispatch: () => jest.fn()
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: { mzCheck: {}, mzCopy: {} } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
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
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn(), jest.fn()] }), { virtual: true });
jest.mock(
	'lowlight',
	() => ({
		common: {},
		createLowlight: () => ({
			registered: () => false,
			highlight: () => ({ type: 'root', children: [] }),
			highlightAuto: () => ({ type: 'root', children: [] })
		})
	}),
	{ virtual: true }
);
jest.mock('./highlight-github-dark.scss', () => ({}), { virtual: true });
jest.mock('../MessageWithUser/lite-embeds', () => ({}), { virtual: true });
jest.mock('../ContextMenu', () => ({ useMessageContextMenu: () => ({ showMessageContextMenu: jest.fn() }) }));
jest.mock('../InviteAcceptModal', () => ({ __esModule: true, default: () => null }));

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
