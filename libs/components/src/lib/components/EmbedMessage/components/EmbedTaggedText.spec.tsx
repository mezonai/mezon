import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { RadioComponent } from '@mezon/utils';
import type { ReactElement } from 'react';
import ChannelHashtag from '../../MarkdownFormatText/HashTag';
import { EmbedMessage } from '../EmbedMessage';
import { EmbedDescription } from './EmbedDescription';
import { EmbedFields } from './EmbedFields';
import { EmbedTagMembers, EmbedTaggedText } from './EmbedTaggedText';

type TestNode = { type: string; props: Record<string, unknown>; children: Array<TestNode | string> };
type TestRenderer = {
	toJSON: () => TestNode | Array<TestNode | string> | null;
	root: { findAll: (predicate: (node: TestNode) => boolean) => TestNode[]; findByType: (type: string) => TestNode };
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{ act: (cb: () => void) => void; create: (el: ReactElement) => TestRenderer }>('react-test-renderer');

const mockState = {
	currentClanId: 'clan-1',
	currentDmId: 'dm-1',
	currentDmType: 2,
	fetchSuccess: true,
	clans: { 'clan-1': { id: 'clan-1' }, 'clan-2': { id: 'clan-2' } } as Record<string, { id: string }>,
	channels: {
		'101': { id: '101', channel_id: '101', channel_label: 'general', clan_id: 'clan-1', type: 1, channel_private: 0 },
		'1': { id: '1', channel_id: '1', channel_label: 'one', clan_id: 'clan-1', type: 1, channel_private: 0 },
		'1234567890123456789': {
			id: '1234567890123456789',
			channel_id: '1234567890123456789',
			channel_label: 'longest',
			clan_id: 'clan-1',
			type: 1,
			channel_private: 0
		}
	} as Record<string, Record<string, unknown>>,
	channelDetails: {} as Record<string, Record<string, unknown>>,
	members: {
		'clan-1': {
			'201': { clan_nick: 'Nick', user: { id: '201', display_name: 'Display201', username: 'user201' } },
			'9': { user: { id: '9', display_name: 'Nine', username: 'u9' } },
			'1234567890123456789': { user: { id: '1234567890123456789', username: 'longest_user' } }
		}
	} as Record<string, Record<string, { clan_nick?: string; user?: { id?: string; display_name?: string; username?: string } }>>,
	groupMembers: { 'dm-1': { '401': { user: { id: '401', display_name: 'GroupAlice', username: 'alice' } } } } as Record<
		string,
		Record<string, { clan_nick?: string; user?: { id?: string; display_name?: string; username?: string } }>
	>,
	dmUsers: { '402': { id: '402', display_name: 'DirectBob', username: 'bob' } } as Record<
		string,
		{ id: string; display_name?: string; username?: string }
	>,
	directPeers: {} as Record<string, { id: string; display_name?: string; username?: string }>,
	clanUsers: {} as Record<string, { id: string; display_name?: string; username?: string }>,
	knownUsers: { '403': { id: '403', display_name: '', username: 'colleague' } } as Record<
		string,
		{ id: string; display_name?: string; username?: string }
	>,
	account: { user: { id: '500', display_name: 'SelfUser', username: 'self' } }
};

const mockUseAppSelector = jest.fn((selector: (state: typeof mockState) => unknown) => selector(mockState));
const mockUseEnsureClanMembers = jest.fn();
const mockDispatch = jest.fn();
const mockNavigate = jest.fn();
const mockNavigation = {
	navigate: mockNavigate,
	toChannelPage: (channelId: string, clanId: string) => `/chat/clans/${clanId}/channels/${channelId}`,
	toDmGroupPage: (dmId: string, type: number) => `/chat/direct/message/${dmId}/${type}`
};
const mockShowModal = jest.fn();
const mockCloseModal = jest.fn();
let mockPopup: () => ReactElement;

const domGlobal = globalThis as unknown as Record<string, unknown>;
const prevGlobals = {
	window: domGlobal.window,
	document: domGlobal.document,
	Node: domGlobal.Node,
	NodeFilter: domGlobal.NodeFilter,
	HTMLElement: domGlobal.HTMLElement
};

jest.mock('canvas', () => ({}));
jest.mock('http-proxy-agent', () => jest.fn());
jest.mock('https-proxy-agent', () => jest.fn());
jest.mock('../../../../../../utils/src/lib/utils/index', () => ({ isYouTubeLink: () => false }));
jest.mock('../../../../../../utils/src/lib/types', () => jest.requireActual('../../../../../../utils/src/lib/types/messageLine'));

jest.mock(
	'@mezon/utils',
	() => {
		const { JSDOM } = jest.requireActual<{
			JSDOM: new (html: string) => {
				window: Window & { close: () => void; Node: unknown; NodeFilter: unknown; HTMLElement: typeof HTMLElement };
			};
		}>('jsdom');
		const dom = new JSDOM('<!doctype html><html><body></body></html>');
		Object.defineProperty(dom.window.HTMLElement.prototype, 'innerText', {
			configurable: true,
			get() {
				return this.textContent;
			}
		});
		const g = globalThis as unknown as Record<string, unknown>;
		g.window = dom.window;
		g.document = dom.window.document;
		g.Node = dom.window.Node;
		g.NodeFilter = dom.window.NodeFilter;
		g.HTMLElement = dom.window.HTMLElement;
		const parsed = jest.requireActual<Record<string, unknown>>('../../../../../../utils/src/lib/utils/parseHtmlAsFormattedText');
		const { EBacktickType } = jest.requireActual<{ EBacktickType: Record<string, string> }>('../../../../../../utils/src/lib/types/messageLine');
		return {
			...parsed,
			EBacktickType,
			EMessageComponentType: { RADIO: 5 },
			TITLE_MENTION_HERE: '@here',
			WIDTH_CHANNEL_LIST_BOX: 240,
			WIDTH_CLAN_SIDE_BAR: 72,
			WIDTH_PANEL_PROFILE: 300,
			generateE2eId: (id: string) => id,
			getNameForPrioritize: (nick?: string, display?: string, username?: string) => nick || display || username,
			getPanelProfileTopStyle: () => ({}),
			isRealClanId: (id?: string | null) => Boolean(id && id !== '0' && !String(id).startsWith('-')),
			sanitizeHref: (url?: string) => (url && /^https?:\/\//i.test(url) ? url : undefined)
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		categoriesActions: { setCtrlKFocusChannel: (payload: unknown) => ({ type: 'categories/setCtrlKFocusChannel', payload }) },
		getStore: () => ({ getState: () => mockState }),
		getStoreAsync: async () => ({ getState: () => mockState }),
		listChannelsByUserActions: { fetchChannelDetail: Object.assign(jest.fn(), { fulfilled: { match: () => false } }) },
		putFetchedChannel: jest.fn(),
		selectAllAccount: (state: typeof mockState) => state.account,
		selectChannelById: (state: typeof mockState, id: string) => state.channels[id] || null,
		selectChannelDetailById: (state: typeof mockState, id: string) => state.channelDetails[id],
		selectChannelFetchSuccessByClanId: (state: typeof mockState) => state.fetchSuccess,
		selectChannelMemberByUserIds: () => [{ id: '402', user: { id: '402', username: 'bob', avatar_url: 'old.png' } }],
		selectClanById: (id: string) => (state: typeof mockState) => state.clans[id],
		selectClanExists: (state: typeof mockState, id: string) => Boolean(state.clans[id]),
		selectClanMemberInLoadedClans: (state: typeof mockState, userId: string) => ({ user: state.clanUsers[userId] }),
		selectClanView: (state: typeof mockState) => state.currentClanId !== '0',
		selectCurrentChannelId: () => '101',
		selectCurrentChannelType: () => 1,
		selectCurrentClanId: (state: typeof mockState) => state.currentClanId,
		selectCurrentDmType: (state: typeof mockState) => state.currentDmType,
		selectDirectById: () => undefined,
		selectDirectPeer: (state: typeof mockState, userId: string) => state.directPeers[userId],
		selectDmGroupCurrentId: (state: typeof mockState) => state.currentDmId,
		selectKnownUser: (state: typeof mockState, userId: string) => state.knownUsers[userId],
		selectMemberByIdAndClanId: (state: typeof mockState, clanId: string, userId: string) => state.members[clanId]?.[userId] || null,
		selectMemberByUsername: () => undefined,
		selectMemberDMByUserId: (state: typeof mockState, userId: string) => state.dmUsers[userId],
		selectMemberGroupByUserId: (state: typeof mockState, dmId: string, userId: string) => state.groupMembers[dmId]?.[userId],
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: typeof mockState) => unknown) => mockUseAppSelector(selector)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/core',
	() => ({
		getTagById: (id?: string) => (id ? mockState.channels[id] : undefined),
		selectShownUser: jest.requireActual<Record<string, unknown>>('../../../../../../core/src/lib/chat/hooks/useUserById').selectShownUser,
		useAppNavigation: () => mockNavigation,
		useEnsureClanMember: jest.fn(),
		useEnsureClanMembers: (...args: unknown[]) => mockUseEnsureClanMembers(...args)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
		MzIcons16: new Proxy({}, { get: (_, key) => String(key) })
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({ useSelector: (selector: (state: typeof mockState) => unknown) => mockUseAppSelector(selector) }));
jest.mock('react-i18next', () => ({ useTranslation: (ns: string) => ({ t: (key: string) => `${ns}:${key}` }) }));
jest.mock('react-modal-hook', () => ({
	useModal: (popup: () => ReactElement) => {
		mockPopup = popup;
		return [mockShowModal, mockCloseModal];
	}
}));
jest.mock('../../ContextMenu', () => ({ useMessageContextMenu: () => ({ showMessageContextMenu: jest.fn() }) }));
jest.mock('../../MarkdownFormatText/ModalUnknowChannel', () => () => null);
jest.mock('../../ModalUserProfile', () => () => null);
jest.mock('../../MarkdownFormatText/MarkdownContent', () => ({
	MarkdownContent: ({ content, isLink, isBacktick }: { content?: string; isLink?: boolean; isBacktick?: boolean }) => (
		<span data-md-link={isLink ? 'true' : undefined} data-md-code={isBacktick ? 'true' : undefined}>
			{content}
		</span>
	)
}));
jest.mock('../../MessageActionsPanel/components/MessageButton', () => ({ MessageButton: () => null }));
jest.mock('../../MessageActionsPanel/components/MessageDatePicker', () => ({ MessageDatePicker: () => null }));
jest.mock('../../MessageActionsPanel/components/MessageInput', () => ({ MessageInput: () => null }));
jest.mock('../../MessageActionsPanel/components/MessageSelect', () => ({ MessageSelect: () => null }));
jest.mock('./EmbedAnimation', () => ({ EmbedAnimation: () => null }));
jest.mock('./EmbedGrid', () => ({ EmbedGrid: () => null }));
jest.mock('./EmbedOptionRatio', () => ({ EmbedOptionRatio: () => null }));

const collectText = (node: TestNode | string | null | Array<TestNode | string>): string => {
	if (!node) return '';
	if (typeof node === 'string') return node;
	if (Array.isArray(node)) return node.map(collectText).join('');
	return (node.children || []).map(collectText).join('');
};

const render = (element: ReactElement): TestRenderer => {
	let renderer!: TestRenderer;
	act(() => {
		renderer = create(element);
	});
	return renderer;
};

beforeEach(() => {
	mockState.currentClanId = 'clan-1';
	mockState.currentDmId = 'dm-1';
	mockState.currentDmType = 2;
	mockState.fetchSuccess = true;
	delete mockState.members['clan-1']['301'];
	delete mockState.members['clan-1']['302'];
	mockUseAppSelector.mockClear();
	mockUseEnsureClanMembers.mockClear();
	mockDispatch.mockClear();
	mockNavigate.mockClear();
	mockShowModal.mockClear();
	mockCloseModal.mockClear();
});

afterAll(() => {
	(domGlobal.window as { close?: () => void } | undefined)?.close?.();
	Object.assign(domGlobal, prevGlobals);
});

describe('EmbedTaggedText', () => {
	it('returns plain text without store subscriptions when there is no tag', () => {
		const tagged = render(<EmbedTaggedText text="plain embed text" />);
		expect(tagged.toJSON()).toBe('plain embed text');
		const desc = render(<EmbedDescription description="plain embed text" />);
		expect(desc.toJSON()).toEqual({
			type: 'div',
			props: { className: 'mt-2 text-sm text-theme-primary whitespace-pre-line [overflow-wrap:anywhere] [&_*]:[overflow-wrap:anywhere]' },
			children: [{ type: 'span', props: {}, children: ['plain embed text'] }]
		});
		const fields = render(<EmbedFields fields={[{ name: 'Status', value: 'All green' }]} message_id="m1" senderId="s1" channelId="101" />);
		const members = render(<EmbedTagMembers description="plain embed text" fields={[{ name: 'Status', value: 'All green' }]} />);
		expect(members.toJSON()).toBeNull();
		expect(collectText(fields.toJSON())).toBe('StatusAll green');
		expect(mockUseAppSelector).toHaveBeenCalledTimes(0);
		expect(mockUseEnsureClanMembers).toHaveBeenCalledTimes(0);
		tagged.unmount();
		desc.unmount();
		fields.unmount();
		members.unmount();
	});

	it('renders clickable channel and user tags at boundaries, side by side, and for 1 and 19 digit ids', async () => {
		const renderer = render(<EmbedTaggedText text="<#101> hi <@201><#1><@9><#1234567890123456789><@1234567890123456789>" />);
		const channels = renderer.root.findAll((node) => node.props['data-entity-type'] === 'MessageEntityHashtag');
		const users = renderer.root.findAll((node) => node.props['data-entity-type'] === 'MessageEntityMentionName');
		expect(channels.map((n) => [n.props['data-id'], collectText(n)])).toEqual([
			['101', 'general'],
			['1', 'one'],
			['1234567890123456789', 'longest']
		]);
		expect(users.map((n) => [n.props['data-user-id'], collectText(n)])).toEqual([
			['201', '@Nick'],
			['9', '@Nine'],
			['1234567890123456789', '@longest_user']
		]);
		await act(async () => {
			await (channels[0].props.onClick as () => Promise<void>)();
		});
		expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan-1/channels/101');
		act(() => {
			(users[0].props.onMouseDown as (e: { clientX: number; clientY: number; currentTarget: { offsetWidth: number } }) => void)({
				clientX: 100,
				clientY: 100,
				currentTarget: { offsetWidth: 40 }
			});
		});
		expect(mockShowModal).toHaveBeenCalledTimes(1);
		renderer.unmount();
	});

	it.each(['<#abc>', '<@>', '<#>', '<#12345678901234567890>', '<@12345678901234567890>', '<@0>', '<@042>', '<script>alert(1)</script>'])(
		'keeps malformed tag %s literal with no store hook calls',
		(text) => {
			const renderer = render(<EmbedTaggedText text={text} />);
			expect(renderer.toJSON()).toBe(text);
			expect(mockUseAppSelector).toHaveBeenCalledTimes(0);
			expect(mockUseEnsureClanMembers).toHaveBeenCalledTimes(0);
			renderer.unmount();
		}
	);

	it.each([true, false])('renders hidden channel as private with lock icon when fetchSuccess is %s', (fetchSuccess) => {
		mockState.fetchSuccess = fetchSuccess;
		const renderer = render(<EmbedTaggedText text="<#999>" />);
		expect(collectText(renderer.toJSON())).toBe('message:noAccess');
		expect(renderer.root.findAll((node) => node.props['data-icon'] === 'mzLock')).toHaveLength(1);
		expect(renderer.root.findAll((node) => node.props['data-entity-type'] === 'MessageEntityHashtag')).toHaveLength(0);
		renderer.unmount();
	});

	const channelOf = (clan_id: string) => ({ id: '888', channel_id: '888', channel_label: 'secrets', clan_id, type: 1, channel_private: 0 });
	const clickFirst = (renderer: ReturnType<typeof render>) =>
		act(async () => {
			await (renderer.root.findAll((node) => Boolean(node.props.onClick))[0].props.onClick as () => Promise<void>)();
		});

	it.each([
		{ kept: 'channels', currentClanId: 'clan-1', notices: 1 },
		{ kept: 'channels', currentClanId: '0', notices: 0 },
		{ kept: 'channelDetails', currentClanId: 'clan-1', notices: 1 },
		{ kept: 'channelDetails', currentClanId: '0', notices: 0 }
	] as const)('neither names nor opens a channel of a clan the reader left (%o)', async ({ kept, currentClanId, notices }) => {
		mockState.currentClanId = currentClanId;
		mockState[kept]['888'] = channelOf('clan-left');
		const renderer = render(<EmbedTaggedText text="<#888>" />);
		expect(collectText(renderer.toJSON())).toBe('message:noAccess');
		await clickFirst(renderer);
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockShowModal).toHaveBeenCalledTimes(notices);
		renderer.unmount();
		delete mockState[kept]['888'];
	});

	it('names and opens a channel whose detail came without a clan', async () => {
		mockState.channelDetails['888'] = channelOf('0');
		const renderer = render(<EmbedTaggedText text="<#888>" />);
		expect(collectText(renderer.toJSON())).toBe('secrets');
		await clickFirst(renderer);
		expect(mockNavigate.mock.calls).toEqual([['/chat/clans/clan-1/channels/888']]);
		renderer.unmount();
		delete mockState.channelDetails['888'];
	});

	it('goes straight to a channel of another clan while the channels of this clan are loading', async () => {
		mockState.fetchSuccess = false;
		mockState.channels['888'] = channelOf('clan-2');
		const renderer = render(<EmbedTaggedText text="<#888>" />);
		await clickFirst(renderer);
		expect(mockNavigate.mock.calls).toEqual([['/chat/clans/clan-2/channels/888']]);
		renderer.unmount();
		delete mockState.channels['888'];
	});

	it('opens a channel in its own clan when a link names a clan the reader is not in', async () => {
		const renderer = render(<ChannelHashtag channelHashtagId="101" clanId="clan-left" isTokenClickAble={true} isJumMessageEnabled={false} />);
		expect(collectText(renderer.toJSON())).toContain('general');
		await clickFirst(renderer);
		expect(mockNavigate.mock.calls).toEqual([['/chat/clans/clan-1/channels/101']]);
		renderer.unmount();
	});

	it('does not open the clan that was just left when a hidden channel is clicked', async () => {
		mockState.fetchSuccess = false;
		const renderer = render(<EmbedDescription description="<#999>" />);
		const click = () =>
			renderer.root.findAll((node) => node.type === 'span' && Boolean(node.props.onClick))[0].props.onClick as () => Promise<void>;
		await act(async () => {
			await click()();
		});
		expect(mockNavigate.mock.calls).toEqual([['/chat/clans/clan-1/channels/999']]);
		mockState.currentClanId = '0';
		act(() => {
			renderer.update(<EmbedDescription description="<#999> " />);
		});
		await act(async () => {
			await click()();
		});
		expect(mockNavigate).toHaveBeenCalledTimes(1);
		renderer.unmount();
	});

	it.each([
		['don`t run ```\n<#101> <@301>\n```', 0, []],
		['don`t run ```\nold\n``` use `<#101> <@301>`', 0, []],
		['it`s in ```\nlog\n``` see <#101> <@301> it`s urgent', 1, ['301']],
		['don`t ask <@301> in <#101> ```code```', 1, ['301']],
		['```\nSELECT `id`, 1 ` 2\n``` <#101> `<@302>` <@301>', 1, ['301']],
		['```don`t``` see <#101> and `<@302>` <@301>', 1, ['301']],
		['````\n<@302>\n```` `<@302>` <#101> <@301>', 1, ['301']],
		['a `<@302> ```code``` b` <@301> <#101>', 1, ['301']],
		['``` <@302> <#101>', 1, ['302']]
	])('reads code the same way in a field and for the names: %s', (text, channels, userIds) => {
		const field = render(<EmbedTaggedText text={text} />);
		const drawn = (type: string) => field.root.findAll((node) => node.props['data-entity-type'] === type);
		expect(drawn('MessageEntityHashtag')).toHaveLength(channels);
		expect(drawn('MessageEntityMentionName').map((node) => node.props['data-user-id'])).toEqual(userIds);
		field.unmount();
		const asked: string[] = [];
		mockUseEnsureClanMembers.mockImplementation((_, ids) => asked.push(...(ids as string[])));
		render(<EmbedTagMembers fields={[{ name: 'a', value: text }]} />).unmount();
		expect(asked).toEqual(userIds);
		mockUseEnsureClanMembers.mockReset();
	});

	it.each([
		'**as `<@301>`** or <@302>',
		'**a ``b`` <@301> ``c`` d**',
		'**a ```\n<@301>\n``` b** <@302>',
		'```\nSELECT `id`, don`t\n``` <@302> `<@301>`',
		'<@30****1>'
	])('asks for everybody a description draws: %s', (description) => {
		const renderer = render(<EmbedDescription description={description} />);
		const drawn = renderer.root
			.findAll((node) => node.props['data-entity-type'] === 'MessageEntityMentionName')
			.map((node) => node.props['data-user-id']);
		expect(drawn).toContain('301');
		renderer.unmount();
		const radio = { type: 5, id: 'r', component: [{ label: 'a', value: 'a', description }] } as unknown as RadioComponent;
		render(<EmbedTagMembers description={description} />).unmount();
		render(<EmbedTagMembers fields={[{ name: 'a', value: '', inputs: radio }]} />).unmount();
		expect(mockUseEnsureClanMembers.mock.calls).toEqual(Array(2).fill(['clan-1', expect.arrayContaining(drawn)]));
	});

	it('asks once for the people of the whole embed', () => {
		const radio = { type: 5, id: 'r', component: [{ label: 'a', value: 'a', description: '<@304>' }] } as unknown as RadioComponent;
		const fields = [
			{ name: '<@9>', value: '<@301> `<@8>`' },
			{ name: 'b', value: '<@302>', inputs: radio }
		];
		const renderer = render(<EmbedTagMembers description={'**<@303>** ```\n<@7>\n```'} fields={fields} />);
		expect(mockUseEnsureClanMembers.mock.calls).toEqual([['clan-1', ['303', '7', '304', '301', '302']]]);
		renderer.unmount();
	});

	it.each([undefined, null, {}, [null]])('does not break on a choice field whose options are %p', (component) => {
		const fields = [{ name: 'a', value: '<@301>', inputs: { type: 5, id: 'r', component } as unknown as RadioComponent }];
		const renderer = render(<EmbedTagMembers fields={fields} />);
		expect(mockUseEnsureClanMembers.mock.calls).toEqual([['clan-1', ['301']]]);
		renderer.unmount();
	});

	it.each(['', 0, false, {}])('does not break on fields that are no list: %p', (fields) => {
		const renderer = render(<EmbedMessage embed={{ description: '<@301>', fields: fields as unknown as [] }} channelId="101" />);
		expect(mockUseEnsureClanMembers.mock.calls).toEqual([['clan-1', ['301']]]);
		expect(collectText(renderer.toJSON())).toBe('@userProfile:labels.unknownUser');
		renderer.unmount();
	});

	it('shows names once members load', () => {
		const renderer = render(<EmbedTaggedText text="<@301> <@302> <@301>" />);
		expect(collectText(renderer.toJSON())).toBe(
			'@userProfile:labels.unknownUser @userProfile:labels.unknownUser @userProfile:labels.unknownUser'
		);
		mockState.members['clan-1']['301'] = { user: { id: '301', display_name: 'Display301', username: 'u301' } };
		mockState.members['clan-1']['302'] = { user: { id: '302', username: 'user302' } };
		act(() => {
			renderer.update(<EmbedTaggedText text="<@301> <@302> <@301>" />);
		});
		expect(collectText(renderer.toJSON())).toBe('@Display301 @user302 @Display301');
		renderer.unmount();
	});

	it('resolves DM users and visible channels', () => {
		mockState.currentClanId = '0';
		const renderer = render(<EmbedTaggedText text="<@401> <@402> <@403> <@404> <@500> <#101> <#999>" />);
		expect(renderer.root.findAll((node) => node.props['data-entity-type'] === 'MessageEntityMentionName').map(collectText)).toEqual([
			'@GroupAlice',
			'@DirectBob',
			'@colleague',
			'@userProfile:labels.unknownUser',
			'@SelfUser'
		]);
		expect(renderer.root.findAll((node) => node.props['data-entity-type'] === 'MessageEntityHashtag').map(collectText)).toEqual(['general']);
		expect(renderer.root.findAll((node) => node.props['data-icon'] === 'mzLock')).toHaveLength(1);
		renderer.unmount();
	});

	it('names somebody outside the clan whom the app knows', () => {
		mockState.dmUsers['403'] = { id: '403', display_name: '', username: '' };
		mockState.dmUsers['405'] = { id: '405', display_name: 'Nameless', username: '' };
		mockState.knownUsers['402'] = { id: '402', display_name: 'OldBob', username: 'bob' };
		const renderer = render(<EmbedTaggedText text="<@402> <@403> <@404> <@405> <@500> <@201>" />);
		expect(collectText(renderer.toJSON())).toBe('@DirectBob @colleague @userProfile:labels.unknownUser @Nameless @SelfUser @Nick');
		renderer.unmount();
		delete mockState.knownUsers['402'];
		delete mockState.dmUsers['403'];
		delete mockState.dmUsers['405'];
	});

	it.each([
		{ display_name: '', username: '' },
		{ display_name: 'OldBob', username: 'bob' }
	])('prefers the direct chat, which follows a rename, to the list of the group (%o)', (user) => {
		mockState.currentClanId = '0';
		mockState.groupMembers['dm-1']['402'] = { user: { id: '402', ...user } };
		mockState.directPeers['402'] = mockState.dmUsers['402'];
		const renderer = render(<EmbedTaggedText text="<@402>" />);
		expect(collectText(renderer.toJSON())).toBe('@DirectBob');
		renderer.unmount();
		delete mockState.groupMembers['dm-1']['402'];
		delete mockState.directPeers['402'];
	});

	it.each([
		{ place: 'directPeers', name: '@NewBob' },
		{ place: 'clanUsers', name: '@NewBob' },
		{ place: undefined, name: '@MemberBob' }
	] as const)('puts the lists that follow a rename first and another group after the members of the open chat (%o)', ({ place, name }) => {
		mockState.currentClanId = '0';
		mockState.groupMembers['dm-1']['402'] = { user: { id: '402', display_name: 'MemberBob', username: 'bob' } };
		if (place) mockState[place]['402'] = { id: '402', display_name: 'NewBob', username: 'bob' };
		const renderer = render(<EmbedTaggedText text="<@402>" />);
		expect(collectText(renderer.toJSON())).toBe(name);
		renderer.unmount();
		delete mockState.groupMembers['dm-1']['402'];
		if (place) delete mockState[place]['402'];
	});

	it('takes the name from the group when the direct chat has only a username', () => {
		mockState.currentClanId = '0';
		mockState.dmUsers['401'] = { id: '401', username: 'alice' };
		const renderer = render(<EmbedTaggedText text="<@401>" />);
		expect(collectText(renderer.toJSON())).toBe('@GroupAlice');
		renderer.unmount();
		delete mockState.dmUsers['401'];
	});

	it.each([
		{ currentClanId: '0', avatar: undefined },
		{ currentClanId: 'clan-1', avatar: 'old.png' }
	])('leaves the picture of a direct message to the card, which knows the newest one (%o)', ({ currentClanId, avatar }) => {
		mockState.currentClanId = currentClanId;
		const renderer = render(<EmbedTaggedText text="<@402>" />);
		const popup = render(mockPopup());
		expect(popup.root.findAll((node) => 'classBanner' in node.props)[0].props.avatar).toBe(avatar);
		popup.unmount();
		renderer.unmount();
	});

	it('parses tags in EmbedDescription plain and bold text while keeping code and links raw', () => {
		const description = '<#101> **<#101> <@201>** `<#101> <@201>` ```\n<#101>\n``` https://example.com/<#101>';
		const renderer = render(<EmbedDescription description={description} messageId="m1" />);
		expect(collectText(renderer.root.findByType('b'))).toBe('general @Nick');
		expect(renderer.root.findAll((n) => n.props['data-entity-type'] === 'MessageEntityHashtag')).toHaveLength(2);
		expect(renderer.root.findAll((n) => n.props['data-entity-type'] === 'MessageEntityMentionName')).toHaveLength(1);
		expect(renderer.root.findAll((n) => n.props['data-md-code'] === 'true').map(collectText)).toEqual(['<#101> <@201>', '\n<#101>\n']);
		expect(renderer.root.findAll((n) => n.props['data-md-link'] === 'true').map(collectText)).toEqual(['https://example.com/<#101>']);
		renderer.unmount();
	});

	it('keeps tags raw in the code of a field value', () => {
		const text = 'Type `<#101>` or ```\n<@201>\n``` for ';
		const renderer = render(<EmbedTaggedText text={`${text}<#101>`} />);
		expect(collectText(renderer.toJSON())).toBe(`${text}general`);
		renderer.unmount();
		const code = render(<EmbedTaggedText text={text} />);
		expect(code.toJSON()).toBe(text);
		code.unmount();
	});

	it('renders tags inside EmbedFields values preserving line breaks and leaving field names plain', () => {
		const renderer = render(
			<EmbedFields fields={[{ name: '<#101>', value: 'Line 1\n<#101>\n<@201>' }]} message_id="m1" senderId="s1" channelId="101" />
		);
		expect(collectText(renderer.root.findAll((n) => n.props.className === 'text-sm whitespace-pre-wrap')[0])).toBe('Line 1\ngeneral\n@Nick');
		expect(renderer.root.findAll((n) => n.props['data-entity-type'] === 'MessageEntityHashtag')).toHaveLength(1);
		expect(renderer.root.findAll((n) => n.props['data-entity-type'] === 'MessageEntityMentionName')).toHaveLength(1);
		expect(collectText(renderer.root.findAll((n) => n.props.className === 'font-semibold text-sm')[0])).toBe('<#101>');
		renderer.unmount();
	});
});
