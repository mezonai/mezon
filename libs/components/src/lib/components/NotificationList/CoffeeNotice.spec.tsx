import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { CoffeeNoticeJump, CoffeeNoticePlace } from './CoffeeNotice';
import type { CoffeeNoticeTarget } from './coffeeNoticeTarget';

type TestInstance = { props: Record<string, unknown> };
type TestRenderer = { root: { findByType: (type: unknown) => TestInstance }; toJSON: () => unknown; unmount: () => void };
type Entity = { type?: number; channel_label?: string; parent_id?: string };

const { act, create } = jest.requireActual<{
	act: { (callback: () => void): void; (callback: () => Promise<void>): Promise<void> };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockState: {
	clans: Record<string, { clan_name: string }>;
	channels: Record<string, Entity>;
	otherClanChannels: Record<string, Entity>;
	details: Record<string, Entity | null>;
	directs: Record<string, Entity>;
} = { clans: {}, channels: {}, otherClanChannels: {}, details: {}, directs: {} };
const mockJump = jest.fn<(args: Record<string, unknown>) => Promise<unknown>>();
const mockFetchDetail = jest.fn<(args: { channelId: string }) => Promise<unknown>>();
const mockFetchDirect = jest.fn<(args: { directId: string }) => Promise<unknown>>();
const mockFetchTopic = jest.fn<(args: { topicId: string }) => Promise<unknown>>();
const mockToast = jest.fn();
const mockNavigate = jest.fn();

jest.mock(
	'@mezon/store',
	() => {
		const match = { fulfilled: { match: (action?: { ok?: boolean }) => Boolean(action?.ok) } };
		return {
			appActions: { setIsShowSettingFooterStatus: jest.fn(), setIsShowCanvas: jest.fn() },
			directActions: { fetchDirectDetail: Object.assign((args: { directId: string }) => mockFetchDirect(args), match) },
			getFirstMessageOfTopic: Object.assign((args: { topicId: string }) => mockFetchTopic(args), match),
			getStore: () => ({ getState: () => mockState }),
			listChannelsByUserActions: { fetchChannelDetail: (args: { channelId: string }) => mockFetchDetail(args) },
			messagesActions: { jumpToMessage: Object.assign((args: Record<string, unknown>) => mockJump(args), match) },
			selectChannelById: (state: typeof mockState, id: string) => state.channels[id] ?? null,
			selectChannelByIdAndClanId: (state: typeof mockState, clanId: string, id: string) =>
				clanId === 'c2' ? (state.otherClanChannels[id] ?? null) : null,
			selectChannelDetailById: (state: typeof mockState, id: string) => state.details[id],
			selectClanById: (id: string) => (state: typeof mockState) => state.clans[id],
			selectDirectById: (state: typeof mockState, id: string) => state.directs[id],
			toastActions: { addToast: (toast: { message: string }) => mockToast(toast.message) },
			useAppDispatch: () => (action: unknown) => action,
			useAppSelector: (selector: (state: unknown) => unknown) => selector(mockState)
		};
	},
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ CLOSE_CLAN_SETTINGS_EVENT: 'close' }), { virtual: true });
jest.mock('@mezon/utils', () => ({ generateE2eId: () => '', isRealClanId: (id?: string) => Boolean(id) && id !== '0' }), { virtual: true });
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_THREAD: 7 } }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });

const clanTarget: CoffeeNoticeTarget = { clanId: 'c1', channelId: 'ch1', messageId: 'm1' };
const directTarget: CoffeeNoticeTarget = { clanId: '0', channelId: 'dm1', messageId: 'm1' };

const mount = (element: ReactElement) => {
	let renderer: TestRenderer | undefined;
	act(() => {
		renderer = create(element);
	});
	return renderer as TestRenderer;
};

const jump = async (target: CoffeeNoticeTarget) => {
	const renderer = mount(<CoffeeNoticeJump target={target} />);
	await act(async () => {
		await (renderer.root.findByType('button').props.onClick as () => Promise<void>)();
	});
	act(() => renderer.unmount());
};

const placeText = (target: CoffeeNoticeTarget) => {
	const renderer = mount(<CoffeeNoticePlace target={target} />);
	const json = renderer.toJSON() as { children: string[] } | null;
	act(() => renderer.unmount());
	return json?.children.join('');
};

beforeEach(() => {
	jest.clearAllMocks();
	(globalThis as unknown as { window: unknown }).window = { dispatchEvent: jest.fn() };
	mockState.clans = { c1: { clan_name: 'Clan' } };
	mockState.channels = { ch1: { type: 1, channel_label: 'general', parent_id: '0' } };
	mockState.otherClanChannels = {};
	mockState.details = {};
	mockState.directs = { dm1: { type: 3 } };
	mockJump.mockResolvedValue({ ok: true, payload: true });
});

describe('CoffeeNoticeJump', () => {
	it('opens the message in its channel', async () => {
		await jump(clanTarget);
		expect(mockJump).toHaveBeenCalledWith({ clanId: 'c1', channelId: 'ch1', messageId: 'm1' });
		expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/c1/channels/ch1?messageId=m1');
		expect(mockToast).not.toHaveBeenCalled();
	});

	it('opens the channel and says the message is deleted', async () => {
		mockJump.mockResolvedValue({ ok: true, payload: false });
		await jump(clanTarget);
		expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/c1/channels/ch1');
		expect(mockToast).toHaveBeenCalledWith('messageDeleteReply');
	});

	it('stays where it is when the server refuses the messages', async () => {
		mockJump.mockResolvedValue({ ok: false });
		await jump(clanTarget);
		expect(mockNavigate).not.toHaveBeenCalled();
	});

	it('says there is no access to a clan the user left', async () => {
		mockState.clans = {};
		await jump(clanTarget);
		expect(mockToast).toHaveBeenCalledWith('modalUnknowChannel.accessDeniedDesc');
		expect(mockJump).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
	});

	it('opens the topic of a reply', async () => {
		mockFetchTopic.mockResolvedValue({ ok: true });
		await jump({ ...clanTarget, topicId: 't1' });
		expect(mockFetchTopic).toHaveBeenCalledWith({ topicId: 't1' });
		expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/c1/channels/ch1?messageId=m1&topicId=t1');
		expect(mockJump).not.toHaveBeenCalled();
	});

	it('stays where it is when the server refuses the topic', async () => {
		mockFetchTopic.mockResolvedValue({ ok: false });
		await jump({ ...clanTarget, topicId: 't1' });
		expect(mockNavigate).not.toHaveBeenCalled();
	});

	it('uses the channel type in the path of a direct message', async () => {
		await jump(directTarget);
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/message/dm1/3?messageId=m1');
	});

	it('loads the type of a group that is not in the list', async () => {
		mockState.directs = {};
		mockFetchDirect.mockResolvedValue({ ok: true, payload: { type: 2 } });
		await jump(directTarget);
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/message/dm1/2?messageId=m1');
	});

	it('does not open a direct message the server refuses', async () => {
		mockState.directs = {};
		mockFetchDirect.mockResolvedValue({ ok: false });
		await jump(directTarget);
		expect(mockJump).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
	});
});

describe('CoffeeNoticePlace', () => {
	it('names the clan and the channel', () => {
		expect(placeText(clanTarget)).toBe('Clan > #general');
	});

	it('names the parent of a thread', () => {
		mockState.channels = { ch1: { type: 7, channel_label: 'plans', parent_id: 'p1' }, p1: { type: 1, channel_label: 'general' } };
		expect(placeText(clanTarget)).toBe('Clan > #general > plans');
	});

	it('names a thread and its parent from another loaded clan without a request', () => {
		mockState.clans = { c2: { clan_name: 'Other' } };
		mockState.channels = {};
		mockState.otherClanChannels = { ch2: { type: 7, channel_label: 'plans', parent_id: 'p2' }, p2: { type: 1, channel_label: 'news' } };
		expect(placeText({ clanId: 'c2', channelId: 'ch2', messageId: 'm1' })).toBe('Other > #news > plans');
		expect(mockFetchDetail).not.toHaveBeenCalled();
	});

	it('loads a channel that is not in the store', () => {
		mockState.channels = {};
		expect(placeText(clanTarget)).toBe('Clan');
		expect(mockFetchDetail).toHaveBeenCalledWith({ channelId: 'ch1' });
	});

	it('shows nothing for a clan the user left', () => {
		mockState.clans = {};
		mockState.channels = {};
		expect(placeText(clanTarget)).toBeUndefined();
		expect(mockFetchDetail).not.toHaveBeenCalled();
	});

	it('names a group, and calls the rest a direct message', () => {
		expect(placeText(directTarget)).toBe('directMessage');
		mockState.directs = { dm1: { type: 2, channel_label: 'Lunch' } };
		expect(placeText(directTarget)).toBe('Lunch');
	});
});
