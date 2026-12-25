import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { findBlockEscapes, findMarkdownBlockLines, findNamedLinks } from '@mezon/utils';
import { EBacktickType, buildClanQrShareUrl, buildProfileQrUrl } from '@mezon/utils';
import type { ReactElement } from 'react';
import { MessageLine } from './MessageLine';
import OgpEmbed from './OgpEmbed';
import './lite-embeds';

type JsonNode = string | { type: string; props: Record<string, unknown>; children: JsonNode[] | null } | null;
type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAllByType: (type: string) => TestInstance[];
	findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
};
type TestRenderer = {
	root: TestInstance;
	toJSON: () => JsonNode | JsonNode[];
	update: (element: ReactElement) => void;
	unmount: () => void;
};
type MarkdownBlocksModule = {
	findMarkdownBlockLines: typeof findMarkdownBlockLines;
	findBlockEscapes: typeof findBlockEscapes;
	findNamedLinks: typeof findNamedLinks;
};

const { create, act } = jest.requireActual<{
	create: (element: ReactElement) => TestRenderer;
	act: (callback: () => void) => void;
}>('react-test-renderer');

const mockNavigate = jest.fn();
let mockLocation = { pathname: '/chat/clans/1/channels/1', search: '' };
const mockDispatch = jest.fn((action: unknown) => action);
const mockFetchClans = jest.fn((args: unknown) => ({ type: 'fetchClans', args }));
const mockGetLinkInvite = jest.fn((args: unknown) => ({ unwrap: async () => ({ clan_id: 'clan-1', user_joined: false }), args }));
const mockInviteUser = jest.fn((args: unknown) => ({ unwrap: async () => ({ clan_id: 'clan-1', channel_id: '0' }), args }));
const mockResolveAcceptedInvitePath = jest.fn((args: unknown) => ({ unwrap: async () => '/chat/clans/clan-1/channels/99', args }));
const mockResolveClanInvitePath = jest.fn((args: unknown) => ({ unwrap: async () => '/chat/clans/clan-1/channels/99', args }));

jest.mock('@mezon/core', () => ({ toMembersPage: (id: string) => `/members/${id}` }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		channelsActions: { setAppChannelsListShowOnPopUp: jest.fn() },
		clansActions: { fetchClans: (args: unknown) => mockFetchClans(args) },
		getStore: () => ({ getState: () => ({}) }),
		inviteActions: {
			inviteUser: (args: unknown) => mockInviteUser(args),
			setIsClickInvite: jest.fn(),
			getLinkInvite: (args: unknown) => mockGetLinkInvite(args)
		},
		resolveAcceptedInvitePath: (args: unknown) => mockResolveAcceptedInvitePath(args),
		resolveClanInvitePath: (args: unknown) => mockResolveClanInvitePath(args),
		selectAppChannelById: () => undefined,
		selectCanvasIdsByChannelId: () => [],
		selectClanById: () => () => undefined,
		selectClanExists: () => false,
		selectCurrentUserId: () => 'self',
		selectInviteProfile: () => undefined,
		selectTheme: () => 'dark',
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: { mzCheck: {}, mzCopy: {}, mzPaste: {} } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => {
		const actualMarkdownBlocks = jest.requireActual<MarkdownBlocksModule>('../../../../../utils/src/lib/utils/markdownBlocks');
		return {
			...jest.requireActual<object>('../../../../../utils/src/lib/types/messageLine'),
			...jest.requireActual<object>('../../../../../utils/src/lib/utils/inlineMarkdownStyles'),
			...actualMarkdownBlocks,
			findMarkdownBlockLines: jest.fn(actualMarkdownBlocks.findMarkdownBlockLines),
			findBlockEscapes: jest.fn(actualMarkdownBlocks.findBlockEscapes),
			findNamedLinks: jest.fn(actualMarkdownBlocks.findNamedLinks),
			...jest.requireActual<object>('../../../../../utils/src/lib/utils/urlSanitization'),
			ETokenMessage: {
				MENTIONS: 'mentions',
				EMOJIS: 'ej',
				HASHTAGS: 'hg',
				LINKS: 'lk',
				VOICE_LINKS: 'vk',
				MARKDOWNS: 'mk',
				LINKYOUTUBE: 'lk_yt',
				OGP_PREVIEW: 'lk_ogp'
			},
			ID_MENTION_HERE: '1775731111020111321',
			NX_CHAT_APP_ANNONYMOUS_USER_ID: 'anonymous',
			TITLE_MENTION_HERE: '@here',
			TypeMessage: { ChatRemove: 5, MessageBuzz: 8 },
			...jest.requireActual<object>('../../../../../utils/src/lib/utils/chatInviteData'),
			convertMarkdown: (markdown: string) => markdown,
			createImgproxyUrl: (url: string) => url,
			generateE2eId: (id: string) => id,
			getFacebookEmbedSize: () => ({ width: 320, height: 180 }),
			getFacebookEmbedUrl: (url: string) => url,
			getTikTokEmbedSize: () => ({ width: 320, height: 180 }),
			getTikTokEmbedUrl: (url: string) => url,
			getYouTubeEmbedSize: () => ({ width: 320, height: 180 })
		};
	},
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelStreamMode: { STREAM_MODE_CHANNEL: 2 } }), { virtual: true });
jest.mock('react-i18next', () => ({
	useTranslation: jest.fn(() => ({ t: (key: string) => (key === 'message.edited' ? 'edited' : key) }))
}));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-router-dom', () => ({ useLocation: () => mockLocation, useNavigate: () => mockNavigate }), { virtual: true });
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
jest.mock('./lite-embeds', () => ({}), { virtual: true });
jest.mock('../MarkdownFormatText/highlight-github-dark.scss', () => ({}), { virtual: true });
jest.mock('../ContextMenu', () => ({ useMessageContextMenu: () => ({ showMessageContextMenu: jest.fn() }) }));
jest.mock('../InviteAcceptModal', () => ({ __esModule: true, default: () => null }));
jest.mock('@mezon/transport', () => ({}), { virtual: true });
jest.mock('@mezon/assets', () => ({ mezonAppIcon: 'mezon.png' }), { virtual: true });
jest.mock('../ProfileBadges', () => ({
	UserAvatarFrame: ({ children }: { children: ReactElement }) => children,
	ProNameBadge: () => null
}));
jest.mock('../../components', () => {
	const actualMarkdown = jest.requireActual<{ MarkdownContent: unknown }>('../MarkdownFormatText/MarkdownContent');
	const actualPlain = jest.requireActual<{ PlainText: unknown }>('../MarkdownFormatText/PlainText');
	return {
		MarkdownContent: actualMarkdown.MarkdownContent,
		PlainText: actualPlain.PlainText,
		MentionUser: ({ tagUserName, tagRoleName }: { tagUserName?: string; tagRoleName?: string }) => (
			<a data-entity-type="MessageEntityMentionName">{tagUserName ?? tagRoleName ?? ''}</a>
		),
		EmojiMarkup: ({ emojiSyntax }: { emojiSyntax: string }) => <span>{emojiSyntax}</span>,
		ChannelHashtag: ({ channelLabel }: { channelLabel?: string }) => <span data-channel-hashtag="true">{channelLabel ?? ''}</span>,
		CanvasHashtag: ({ title }: { title: string }) => <span data-canvas-hashtag="true">{title}</span>
	};
});

function collectText(node: JsonNode | JsonNode[]): string {
	if (node === null || node === undefined) return '';
	if (typeof node === 'string') return node;
	if (Array.isArray(node)) return node.map(collectText).join('');
	return (node.children ?? []).map(collectText).join('');
}

describe('QR links in sent messages', () => {
	const renderLink = (url: string) =>
		create(
			<MessageLine
				content={{
					t: url,
					mk: [
						{ type: EBacktickType.LINK, s: 0, e: url.length },
						{
							type: EBacktickType.OGP_PREVIEW,
							s: url.length,
							e: url.length + 1,
							url,
							title: 'Mezon',
							image: 'preview.png',
							member_count: 15
						}
					]
				}}
				isTokenClickAble
				isJumMessageEnabled={false}
				isEditted={false}
			/>
		);

	it('replaces an old website preview with the profile QR from the link', () => {
		const url = buildProfileQrUrl('https://mezon.ai', 'minh.anh', { id: '123', name: 'Minh Anh', avatar: 'https://cdn.mezon.ai/anh.png' });
		const renderer = renderLink(url);
		expect(collectText(renderer.toJSON())).toContain('Minh Anh@minh.anh');
		expect(renderer.root.findAllByType('img').map(({ props }) => props.src)).toEqual(['https://cdn.mezon.ai/anh.png', 'mezon.png']);
		expect(renderer.root.findAllByType('svg')).toHaveLength(1);
		renderer.unmount();
	});

	it('never renders an external avatar from a received profile link', () => {
		const url = buildProfileQrUrl('https://mezon.ai', 'alice', { id: '123', name: 'Alice', avatar: 'https://outside.test/avatar' });
		const renderer = renderLink(url);
		expect(renderer.root.findAllByType('img').map(({ props }) => props.src)).toEqual(['mezon.png']);
		renderer.unmount();
	});

	it('keeps the join action on both invitation types and only renders a QR for the QR share link', () => {
		const url = 'https://mezon.ai/invite/1234567890123456789';
		for (const link of [url, buildClanQrShareUrl(url)]) {
			const renderer = renderLink(link);
			expect(renderer.root.findAllByType('svg')).toHaveLength(link === url ? 0 : 1);
			expect(collectText(renderer.toJSON())).toContain('join');
			renderer.unmount();
		}
	});
});

describe('MessageLine markdown blocks and named links', () => {
	it('keeps plain messages without block markers or named links inline with exact textContent', () => {
		const t = 'hello world\nsecond line';
		const renderer = create(<MessageLine content={{ t }} isTokenClickAble={true} isJumMessageEnabled={false} isEditted={false} messageId="m1" />);
		expect(collectText(renderer.toJSON())).toBe(t);
		expect(renderer.root.findAllByType('div')).toHaveLength(1);
		renderer.unmount();
	});

	it('renders ul, ol, and quote blocks with aligned indentation and preserves textContent offsets for mentions and edited suffix', () => {
		const olAndQuote = 'intro\n1. first\n  2) @alice hi\n> quoted\noutro';
		const mentionStart = olAndQuote.indexOf('@alice');
		const mentionEnd = mentionStart + '@alice'.length;
		const renderer = create(
			<MessageLine
				content={{
					t: olAndQuote,
					mentions: [{ user_id: 'u1', s: mentionStart, e: mentionEnd, username: 'alice' }]
				}}
				isTokenClickAble={true}
				isJumMessageEnabled={false}
				isEditted={true}
				messageId="m2"
			/>
		);
		const fullText = collectText(renderer.toJSON());
		expect(fullText).toBe(`${olAndQuote}(edited)`);
		expect(fullText.slice(mentionStart, mentionEnd)).toBe('@alice');
		renderer.unmount();

		const ulText = '- one\n  * @bob ok';
		const bobStart = ulText.indexOf('@bob');
		const bobEnd = bobStart + '@bob'.length;
		const ulRenderer = create(
			<MessageLine
				content={{
					t: ulText,
					mentions: [{ user_id: 'u2', s: bobStart, e: bobEnd, username: 'bob' }]
				}}
				isTokenClickAble={true}
				isJumMessageEnabled={false}
				isEditted={false}
				messageId="m3"
			/>
		);
		const renderedUlText = collectText(ulRenderer.toJSON());
		expect(renderedUlText).toBe('• one\n  • @bob ok');
		expect(renderedUlText.length).toBe(ulText.length);
		expect(renderedUlText.slice(bobStart, bobEnd)).toBe('@bob');
		ulRenderer.unmount();
	});

	it('renders named links with label, title tooltip, style wrapping, skipped social/maps swap, and exact textContent', () => {
		const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
		const t = `watch [Mezon video](${url}) now`;
		const labelStart = t.indexOf('Mezon video');
		const labelEnd = labelStart + 'Mezon video'.length;
		const urlStart = t.indexOf(url);
		const urlEnd = urlStart + url.length;
		const renderer = create(
			<MessageLine
				content={{
					t,
					mk: [
						{ type: EBacktickType.BOLD, s: labelStart, e: labelEnd },
						{ type: EBacktickType.LINKYOUTUBE, s: urlStart, e: urlEnd }
					]
				}}
				isTokenClickAble={true}
				isJumMessageEnabled={false}
				isEditted={false}
				messageId="m4"
			/>
		);
		expect(collectText(renderer.toJSON())).toBe(t);
		const anchors = renderer.root.findAllByType('a');
		expect(anchors).toHaveLength(1);
		expect(anchors[0].props.href).toBe(url);
		expect(anchors[0].props.title).toBe(url);
		expect(anchors[0].props.children).toBe('Mezon video');
		expect(renderer.root.findAllByType('strong')).toHaveLength(1);
		expect(renderer.root.findAllByType('lite-youtube')).toHaveLength(0);
		renderer.unmount();
		const mapsUrl = 'https://www.google.com/maps?q=10.76,106.66';
		const mapsText = `at [office map](${mapsUrl})`;
		const ms = mapsText.indexOf(mapsUrl);
		const me = ms + mapsUrl.length;
		const mapsRenderer = create(
			<MessageLine
				content={{ t: mapsText, mk: [{ type: EBacktickType.LINK, s: ms, e: me }] }}
				isTokenClickAble={true}
				isJumMessageEnabled={false}
				isEditted={false}
				messageId="m4b"
			/>
		);
		expect(collectText(mapsRenderer.toJSON())).toBe(mapsText);
		expect(mapsRenderer.root.findAllByType('a')[0].props.children).toBe('office map');
		mapsRenderer.unmount();
	});

	it('renders task items, rules, tables, images, underline and click-to-reveal spoilers with exact textContent', () => {
		const imageUrl = 'https://x.example/c.png';
		const t = ['- [ ] todo', '- [x] done', '---', '| A | B |', '| :-- | --: |', `| a \\| b | ![cat](${imageUrl}) |`, 'see secret and under'].join(
			'\n'
		);
		const urlStart = t.indexOf(imageUrl);
		const secretStart = t.indexOf('secret');
		const underStart = t.indexOf('under');
		const renderer = create(
			<MessageLine
				content={{
					t,
					mk: [
						{ type: EBacktickType.LINK, s: urlStart, e: urlStart + imageUrl.length },
						{ type: EBacktickType.SPOILER, s: secretStart, e: secretStart + 6 },
						{ type: EBacktickType.UNDERLINE, s: underStart, e: underStart + 5 }
					]
				}}
				isTokenClickAble={true}
				isJumMessageEnabled={false}
				isEditted={false}
				messageId="m7"
			/>
		);
		expect(collectText(renderer.toJSON())).toBe(t);
		expect(renderer.root.findAllByType('input').map((input) => input.props.checked)).toEqual([false, true]);
		expect(renderer.root.findAllByType('hr')).toHaveLength(1);
		expect(renderer.root.findAllByType('th')).toHaveLength(2);
		const cells = renderer.root.findAllByType('td');
		expect(cells).toHaveLength(2);
		expect(cells[1].props.style).toEqual({ textAlign: 'right' });
		const image = renderer.root.findAllByType('img')[0];
		expect(image.props.src).toBe(imageUrl);
		expect(image.props.alt).toBe('cat');
		expect(renderer.root.findAllByType('u')).toHaveLength(1);

		const spoiler = renderer.root.findAll((node) => typeof node.props.onClickCapture === 'function')[0];
		expect(spoiler.props.className).toContain('text-transparent');
		act(() => {
			(spoiler.props.onClickCapture as (event: object) => void)({ preventDefault: () => undefined, stopPropagation: () => undefined });
		});
		expect(renderer.root.findAll((node) => node.type === 'span' && node.props.className === 'rounded px-0.5 bg-item-theme')).toHaveLength(1);
		expect(renderer.root.findAll((node) => typeof node.props.onClickCapture === 'function')).toHaveLength(0);
		expect(collectText(renderer.toJSON())).toBe(t);
		renderer.unmount();
	});

	it('hides the backslash of line-start block escapes and renders those lines as plain text with exact textContent', () => {
		const t = [
			'\\# not heading',
			'\\- not list',
			'\\1. not ordered',
			'\\> not quote',
			'\\***',
			'\\| a | b |',
			'- \\[ ] not task',
			'> \\# quoted',
			'a \\- b'
		].join('\n');
		const boldStart = t.indexOf('heading');
		const renderer = create(
			<MessageLine
				content={{ t, mk: [{ type: EBacktickType.BOLD, s: boldStart, e: boldStart + 7 }] }}
				isTokenClickAble={true}
				isJumMessageEnabled={false}
				isEditted={false}
				messageId="m8"
			/>
		);
		expect(collectText(renderer.toJSON())).toBe(t.replace('- \\[', '• \\['));
		expect(
			renderer.root.findAll((node) => node.type === 'span' && node.props.className === 'hidden' && node.props.children === '\\')
		).toHaveLength(8);
		['h1', 'hr', 'table', 'input'].forEach((tag) => expect(renderer.root.findAllByType(tag)).toHaveLength(0));
		expect(renderer.root.findAllByType('strong')).toHaveLength(1);
		renderer.unmount();
	});

	it('skips block rendering in jump/reply preview mode while still converting named links and leaving channel links untouched', () => {
		const docUrl = 'https://mezon.ai/docs';
		const replyText = `- see [docs](${docUrl})`;
		const s = replyText.indexOf(docUrl);
		const e = s + docUrl.length;
		const replyRenderer = create(
			<MessageLine
				content={{ t: replyText, mk: [{ type: EBacktickType.LINK, s, e }] }}
				isTokenClickAble={false}
				isJumMessageEnabled={true}
				isEditted={false}
				messageId="m5"
			/>
		);
		expect(collectText(replyRenderer.toJSON())).toBe(replyText);
		const anchors = replyRenderer.root.findAllByType('a');
		expect(anchors).toHaveLength(1);
		expect(anchors[0].props.children).toBe('docs');
		expect(replyRenderer.root.findAllByType('div').length).toBeLessThanOrEqual(2);
		replyRenderer.unmount();

		const ogpUrl = 'https://github.com/mezonai/mezon/pull/1';
		const ogpText = `check ${ogpUrl}`;
		const ogpContent = {
			t: ogpText,
			mk: [
				{ type: EBacktickType.LINK, s: 6, e: ogpText.length },
				{ type: EBacktickType.OGP_PREVIEW, s: ogpText.length, e: ogpText.length + 1, url: ogpUrl, title: 'PR' }
			]
		};
		const ogpReplyRenderer = create(
			<MessageLine content={ogpContent} isTokenClickAble={false} isJumMessageEnabled={true} isEditted={false} messageId="m5o" isReply={true} />
		);
		expect(collectText(ogpReplyRenderer.toJSON())).toBe(ogpText);
		expect(ogpReplyRenderer.root.findAllByType(OgpEmbed as unknown as string)).toHaveLength(0);
		ogpReplyRenderer.unmount();
		const ogpMessageRenderer = create(
			<MessageLine content={ogpContent} isTokenClickAble={true} isJumMessageEnabled={false} isEditted={false} messageId="m5o" />
		);
		expect(ogpMessageRenderer.root.findAllByType(OgpEmbed as unknown as string)).toHaveLength(1);
		ogpMessageRenderer.unmount();

		const chanUrl = 'https://mezon.ai/chat/clans/1111111111111111111/channels/2222222222222222222';
		const chanText = `go [general](${chanUrl})`;
		const cs = chanText.indexOf(chanUrl);
		const ce = cs + chanUrl.length;
		const previousRedirectUri = process.env.NX_CHAT_APP_REDIRECT_URI;
		process.env.NX_CHAT_APP_REDIRECT_URI = 'https://mezon.ai';
		const chanRenderer = create(
			<MessageLine
				content={{ t: chanText, mk: [{ type: EBacktickType.LINK, s: cs, e: ce }] }}
				isTokenClickAble={true}
				isJumMessageEnabled={false}
				isEditted={false}
				messageId="m6"
			/>
		);
		expect(chanRenderer.root.findAllByType('a')).toHaveLength(0);
		expect(collectText(chanRenderer.toJSON())).toBe(chanText);
		chanRenderer.unmount();
		if (previousRedirectUri === undefined) delete process.env.NX_CHAT_APP_REDIRECT_URI;
		else process.env.NX_CHAT_APP_REDIRECT_URI = previousRedirectUri;
	});
});

describe('MessageLine memoization', () => {
	const {
		findMarkdownBlockLines: findMarkdownBlockLinesSpy,
		findBlockEscapes: findBlockEscapesSpy,
		findNamedLinks: findNamedLinksSpy
	} = jest.requireMock<{
		findMarkdownBlockLines: jest.Mock;
		findBlockEscapes: jest.Mock;
		findNamedLinks: jest.Mock;
	}>('@mezon/utils');
	const { useTranslation: useTranslationSpy } = jest.requireMock<{
		useTranslation: jest.Mock;
	}>('react-i18next');

	beforeEach(() => {
		findMarkdownBlockLinesSpy.mockClear();
		findBlockEscapesSpy.mockClear();
		findNamedLinksSpy.mockClear();
		useTranslationSpy.mockClear();
	});

	it('skips re-parsing when re-rendered with identical props or after internal spoiler state updates', () => {
		const t = '> quoted\nsee secret';
		const secretStart = t.indexOf('secret');
		const content = {
			t,
			mk: [{ type: EBacktickType.SPOILER, s: secretStart, e: secretStart + 6 }]
		};

		const renderer = create(
			<MessageLine content={content} isTokenClickAble={true} isJumMessageEnabled={false} isEditted={false} messageId="m9" />
		);

		expect(useTranslationSpy).toHaveBeenCalledTimes(1);
		expect(findMarkdownBlockLinesSpy).toHaveBeenCalledTimes(1);
		expect(findBlockEscapesSpy).toHaveBeenCalledTimes(1);
		expect(findNamedLinksSpy).toHaveBeenCalledTimes(1);

		act(() => {
			renderer.update(<MessageLine content={content} isTokenClickAble={true} isJumMessageEnabled={false} isEditted={false} messageId="m9" />);
		});

		expect(useTranslationSpy).toHaveBeenCalledTimes(1);
		expect(findMarkdownBlockLinesSpy).toHaveBeenCalledTimes(1);
		expect(findBlockEscapesSpy).toHaveBeenCalledTimes(1);
		expect(findNamedLinksSpy).toHaveBeenCalledTimes(1);

		const spoiler = renderer.root.findAll((node) => typeof node.props.onClickCapture === 'function')[0];
		act(() => {
			(spoiler.props.onClickCapture as (event: object) => void)({ preventDefault: () => undefined, stopPropagation: () => undefined });
		});

		expect(useTranslationSpy).toHaveBeenCalledTimes(2);
		expect(findMarkdownBlockLinesSpy).toHaveBeenCalledTimes(1);
		expect(findBlockEscapesSpy).toHaveBeenCalledTimes(1);
		expect(findNamedLinksSpy).toHaveBeenCalledTimes(1);

		act(() => {
			renderer.update(
				<MessageLine content={{ ...content }} isTokenClickAble={true} isJumMessageEnabled={false} isEditted={false} messageId="m9" />
			);
		});

		expect(useTranslationSpy).toHaveBeenCalledTimes(3);
		expect(findMarkdownBlockLinesSpy).toHaveBeenCalledTimes(1);
		expect(findBlockEscapesSpy).toHaveBeenCalledTimes(1);
		expect(findNamedLinksSpy).toHaveBeenCalledTimes(1);

		renderer.unmount();
	});
});

describe('MessageLine range scan performance (ASTRA-F2-09)', () => {
	it('avoids rescanning every token per list line on a 150-line bullet list with inline emojis', () => {
		const lines: string[] = [];
		const ej: Array<{ emojiid: string; s: number; e: number }> = [];
		let offset = 0;
		for (let i = 0; i < 150; i++) {
			const prefix = `- item ${i} `;
			const token = ':smile:';
			const line = `${prefix}${token}`;
			lines.push(line);
			ej.push({ emojiid: `e-${i}`, s: offset + prefix.length, e: offset + line.length });
			offset += line.length + 1;
		}
		const t = lines.join('\n');

		let tokenArrayForEachCalls = 0;
		let tokenArrayForEachIterations = 0;
		const origForEach = Array.prototype.forEach;
		const forEachSpy = jest.spyOn(Array.prototype, 'forEach').mockImplementation(function (
			this: unknown[],
			callback: (value: unknown, index: number, array: unknown[]) => void,
			thisArg?: unknown
		) {
			if (this.length === 150 && (this[0] as { kindOf?: string } | undefined)?.kindOf === 'ej') {
				tokenArrayForEachCalls += 1;
				return origForEach.call(
					this,
					function (this: unknown, value: unknown, index: number, array: unknown[]) {
						tokenArrayForEachIterations += 1;
						return callback.call(this, value, index, array);
					},
					thisArg
				);
			}
			return origForEach.call(this, callback, thisArg);
		});

		try {
			const renderer = create(
				<MessageLine content={{ t, ej }} isTokenClickAble={true} isJumMessageEnabled={false} isEditted={false} messageId="perf-list" />
			);
			expect(tokenArrayForEachCalls).toBe(0);
			expect(tokenArrayForEachIterations).toBe(0);
			const expectedListText = lines.map((_, i) => `• item ${i} :smile:`).join('\n');
			expect(collectText(renderer.toJSON())).toBe(expectedListText);
			renderer.unmount();
		} finally {
			forEachSpy.mockRestore();
		}
	});

	it('avoids linear token scans in table escaped-pipe checks and preserves quotes and trailing OGP previews', () => {
		const header = '| col1 | col2 | col3 | col4 |';
		const sep = '|---|---|---|---|';
		const rows: string[] = [header, sep];
		const ej: Array<{ emojiid: string; s: number; e: number }> = [];
		const mk: Array<{ type: EBacktickType; s: number; e: number; url?: string }> = [];

		let offset = header.length + 1 + sep.length + 1;
		for (let r = 0; r < 29; r++) {
			const c1 = 'a\\|b';
			const c2 = ':ok:';
			const c3 = '`x\\|y`';
			const c4 = `v${r}`;
			const row = `| ${c1} | ${c2} | ${c3} | ${c4} |`;
			const c2Start = offset + `| ${c1} | `.length;
			ej.push({ emojiid: `e-${r}`, s: c2Start, e: c2Start + c2.length });
			const c3Start = c2Start + c2.length + ' | '.length;
			mk.push({ type: EBacktickType.SINGLE, s: c3Start, e: c3Start + c3.length });
			rows.push(row);
			offset += row.length + 1;
		}
		const quote = '> quoted tail';
		const quoteEmojiStart = offset + '> quoted '.length;
		const t = `${rows.join('\n')}\n${quote}`;
		ej.push({ emojiid: 'e-quote', s: quoteEmojiStart, e: offset + quote.length });
		mk.push({ type: EBacktickType.OGP_PREVIEW, s: t.length, e: t.length + 20, url: 'https://example.com' });

		let tokenArraySomeCalls = 0;
		const origSome = Array.prototype.some;
		const someSpy = jest.spyOn(Array.prototype, 'some').mockImplementation(function (
			this: unknown[],
			predicate: (value: unknown, index: number, array: unknown[]) => unknown,
			thisArg?: unknown
		) {
			if (this.length === ej.length + mk.length && (this[0] as { kindOf?: string } | undefined)?.kindOf !== undefined) {
				tokenArraySomeCalls += 1;
			}
			return origSome.call(this, predicate as never, thisArg);
		});

		try {
			const renderer = create(
				<MessageLine content={{ t, ej, mk }} isTokenClickAble={true} isJumMessageEnabled={false} isEditted={false} messageId="perf-table" />
			);
			expect(tokenArraySomeCalls).toBe(0);
			expect(renderer.root.findAllByType('table')).toHaveLength(1);
			expect(renderer.root.findAll((node) => node.type === OgpEmbed)).toHaveLength(1);
			expect(collectText(renderer.toJSON())).toBe(t);
			renderer.unmount();
		} finally {
			someSpy.mockRestore();
		}
	});
});

describe('InvitePreviewCard navigation guards', () => {
	const inviteUrl = 'https://mezon.ai/invite/1234567890123456789';

	const renderInviteCard = () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MessageLine
					content={{
						t: inviteUrl,
						mk: [
							{ type: EBacktickType.LINK, s: 0, e: inviteUrl.length },
							{
								type: EBacktickType.OGP_PREVIEW,
								s: inviteUrl.length,
								e: inviteUrl.length + 1,
								url: inviteUrl,
								clanId: 'clan-1',
								title: 'Test Clan',
								member_count: 10
							}
						]
					}}
					isTokenClickAble
					isJumMessageEnabled={false}
					isEditted={false}
					messageId="invite-guard-msg"
				/>
			);
		});
		return renderer;
	};

	const clickJoinButton = (renderer: TestRenderer) => {
		const button = renderer.root.findAllByType('button')[0];
		return (button.props.onClick as (event: { stopPropagation: () => void }) => Promise<void>)({ stopPropagation: jest.fn() });
	};

	const flushMicrotasks = async () => {
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
	};

	beforeEach(() => {
		jest.clearAllMocks();
		mockLocation = { pathname: '/chat/clans/1/channels/1', search: '' };
		mockGetLinkInvite.mockImplementation(() => ({ unwrap: async () => ({ clan_id: 'clan-1', user_joined: false }), args: undefined }));
		mockInviteUser.mockImplementation(() => ({ unwrap: async () => ({ clan_id: 'clan-1', channel_id: '0' }), args: undefined }));
		mockResolveAcceptedInvitePath.mockImplementation(() => ({ unwrap: async () => '/chat/clans/clan-1/channels/99', args: undefined }));
		mockResolveClanInvitePath.mockImplementation(() => ({ unwrap: async () => '/chat/clans/clan-1/channels/99', args: undefined }));
	});

	it('navigates to the resolved accepted invite path when user remains on the view', async () => {
		const renderer = renderInviteCard();
		await act(async () => {
			await clickJoinButton(renderer);
		});
		expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan-1/channels/99');
		act(() => renderer.unmount());
	});

	it('skips navigate when unmounted while resolveAcceptedInvitePath is pending', async () => {
		let resolvePath: (path: string) => void = () => undefined;
		mockResolveAcceptedInvitePath.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<string>((resolve) => {
					resolvePath = resolve;
				}),
			args: undefined
		}));

		const renderer = renderInviteCard();
		let joinPromise!: Promise<void>;
		act(() => {
			joinPromise = clickJoinButton(renderer);
		});
		await act(async () => {
			await flushMicrotasks();
		});
		expect(mockResolveAcceptedInvitePath).toHaveBeenCalledTimes(1);

		act(() => renderer.unmount());
		await act(async () => {
			resolvePath('/chat/clans/clan-1/channels/99');
			await joinPromise;
		});
		expect(mockNavigate).not.toHaveBeenCalled();
	});

	it('skips navigate when route changes while resolveAcceptedInvitePath is pending', async () => {
		let resolvePath: (path: string) => void = () => undefined;
		mockResolveAcceptedInvitePath.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<string>((resolve) => {
					resolvePath = resolve;
				}),
			args: undefined
		}));

		const renderer = renderInviteCard();
		let joinPromise!: Promise<void>;
		act(() => {
			joinPromise = clickJoinButton(renderer);
		});
		await act(async () => {
			await flushMicrotasks();
		});
		expect(mockResolveAcceptedInvitePath).toHaveBeenCalledTimes(1);

		mockLocation = { pathname: '/chat/clans/1/channels/2', search: '' };
		act(() => {
			renderer.update(
				<MessageLine
					content={{
						t: inviteUrl,
						mk: [
							{ type: EBacktickType.LINK, s: 0, e: inviteUrl.length },
							{
								type: EBacktickType.OGP_PREVIEW,
								s: inviteUrl.length,
								e: inviteUrl.length + 1,
								url: inviteUrl,
								clanId: 'clan-1',
								title: 'Test Clan',
								member_count: 10
							}
						]
					}}
					isTokenClickAble
					isJumMessageEnabled={false}
					isEditted={false}
					messageId="invite-guard-msg"
				/>
			);
		});

		await act(async () => {
			resolvePath('/chat/clans/clan-1/channels/99');
			await joinPromise;
		});
		expect(mockNavigate).not.toHaveBeenCalled();
		act(() => renderer.unmount());
	});

	it('skips navigate when unmounted while resolveClanInvitePath is pending', async () => {
		let resolvePath: (path: string) => void = () => undefined;
		mockGetLinkInvite.mockImplementationOnce(() => ({
			unwrap: async () => ({ clan_id: 'clan-1', user_joined: true }),
			args: undefined
		}));
		mockResolveClanInvitePath.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<string>((resolve) => {
					resolvePath = resolve;
				}),
			args: undefined
		}));

		const renderer = renderInviteCard();
		let joinPromise!: Promise<void>;
		act(() => {
			joinPromise = clickJoinButton(renderer);
		});
		await act(async () => {
			await flushMicrotasks();
		});
		expect(mockResolveClanInvitePath).toHaveBeenCalledTimes(1);

		act(() => renderer.unmount());
		await act(async () => {
			resolvePath('/chat/clans/clan-1/channels/99');
			await joinPromise;
		});
		expect(mockNavigate).not.toHaveBeenCalled();
	});

	it('refreshes clans and skips resolveAcceptedInvitePath and navigate when unmounted while inviteUser is pending', async () => {
		let resolveInvite: (value: { clan_id: string; channel_id: string }) => void = () => undefined;
		mockInviteUser.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<{ clan_id: string; channel_id: string }>((resolve) => {
					resolveInvite = resolve;
				}),
			args: undefined
		}));

		const renderer = renderInviteCard();
		let joinPromise!: Promise<void>;
		act(() => {
			joinPromise = clickJoinButton(renderer);
		});
		await act(async () => {
			await flushMicrotasks();
		});
		expect(mockInviteUser).toHaveBeenCalledTimes(1);

		act(() => renderer.unmount());
		await act(async () => {
			resolveInvite({ clan_id: 'clan-1', channel_id: '0' });
			await joinPromise;
		});
		expect(mockFetchClans).toHaveBeenCalledWith({ noCache: true });
		expect(mockResolveAcceptedInvitePath).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
	});
});
