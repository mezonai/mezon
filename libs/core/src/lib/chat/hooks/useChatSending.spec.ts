import { EBacktickType, TypeMessage } from '@mezon/utils';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { useChatSending } from './useChatSending';

const mockDispatch = jest.fn(async () => ({ meta: { requestStatus: 'fulfilled' }, payload: true }));
const mockUpdateChannelMessage = jest.fn(async () => ({}));
let mockExistingMessage: Record<string, unknown> | undefined;
let mockDefaultCreateTimeSeconds: number | undefined;

jest.mock(
	'@mezon/store',
	() => ({
		getStore: () => ({ getState: () => ({}) }),
		messagesActions: {
			sendMessage: (payload: unknown) => ({ type: 'messages/sendMessage', payload }),
			sendEphemeralMessage: (payload: unknown) => ({ type: 'messages/sendEphemeralMessage', payload }),
			sendTypingUser: (payload: unknown) => ({ type: 'messages/sendTypingUser', payload })
		},
		topicsActions: {
			createTopic: (payload: unknown) => ({ type: 'topics/createTopic', payload }),
			setCurrentTopicId: (payload: unknown) => ({ type: 'topics/setCurrentTopicId', payload }),
			handleSendTopic: (payload: unknown) => ({ type: 'topics/handleSendTopic', payload })
		},
		selectAllAccount: () => ({ user: { id: 'user-1', username: 'alice', display_name: 'Alice' } }),
		selectAllChannelsInAllClans: () => ({}),
		selectAnonymousMode: () => false,
		selectChannelDetailById: () => undefined,
		selectCurrentTopicId: () => undefined,
		selectInitTopicMessageId: () => undefined,
		selectMemberClanByUserId: () => undefined,
		selectMessageByMessageId: () => mockExistingMessage,
		selectSearchChannelById: () => undefined,
		selectTopicAnonymousMode: () => false,
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/transport',
	() => ({
		useMezon: () => ({
			clientRef: { current: { updateChannelMessage: mockUpdateChannelMessage } },
			sessionRef: { current: { token: 'session' } }
		})
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));

jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4, STREAM_MODE_THREAD: 6 },
	ChannelType: { CHANNEL_TYPE_CHANNEL: 1, CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3, CHANNEL_TYPE_THREAD: 7 },
	NotificationType: {}
}));

jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../../utils/src/lib/types/index'),
	...jest.requireActual('../../../../../utils/src/lib/types/messageLine'),
	...jest.requireActual('../../../../../utils/src/lib/utils/clanChannel'),
	...jest.requireActual('../../../../../utils/src/lib/utils/calendarIntent'),
	...jest.requireActual('../../../../../utils/src/lib/utils/bankTransfer'),
	getMessageCreateTimeSeconds: (msg?: { create_time_seconds?: number }) => msg?.create_time_seconds ?? mockDefaultCreateTimeSeconds,
	hasImageQrFlag: () => false,
	withCreateTimeSecondsInUpdateContent: (c: unknown) => c,
	withImageQrFlag: (c: unknown) => c
}));

function renderUseChatSending(channelOverrides?: { e2ee?: number; clan_id?: string; channel_id?: string; type?: number }, mode = 2) {
	let hook!: ReturnType<typeof useChatSending>;
	function Harness() {
		hook = useChatSending({
			mode,
			channelOrDirect: { clan_id: 'clan-1', channel_id: 'chan-1', channel_private: 0, type: 1, ...channelOverrides }
		});
		return null;
	}
	let renderer!: ReturnType<typeof create>;
	act(() => {
		renderer = create(React.createElement(Harness));
	});
	return { hook, unmount: () => act(() => renderer.unmount()) };
}

describe('useChatSending calendar intent integration', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockExistingMessage = undefined;
		mockDefaultCreateTimeSeconds = Math.floor(new Date(2026, 11, 21, 10, 0, 0, 0).getTime() / 1000);
		jest.useFakeTimers();
		jest.setSystemTime(new Date(2026, 11, 21, 10, 0, 0, 0));
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('attaches cal and promotes code to TypeMessage.CalendarEvent when calendar intent is detected', async () => {
		const { hook, unmount } = renderUseChatSending();

		await hook.sendMessage({ t: 'Mọi người ơi mai 9h sáng họp review sprint nhé' });
		unmount();

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		const action = mockDispatch.mock.calls[0][0] as unknown as { payload: { code: number; content: { cal?: { title: string } } } };
		expect(action.payload.code).toBe(TypeMessage.CalendarEvent);
		expect(action.payload.content.cal).toMatchObject({
			title: 'Họp review sprint'
		});
	});

	it('masks code blocks, mentions, and skips bank transfers or explicit non-zero message codes', async () => {
		const { hook, unmount } = renderUseChatSending();

		const codeText = 'Mai 9h họp nhé';
		await hook.sendMessage({
			t: codeText,
			mk: [{ type: EBacktickType.PRE, s: 0, e: codeText.length }]
		});
		const maskedAction = mockDispatch.mock.calls[0][0] as unknown as { payload: { code?: number; content: { cal?: unknown } } };
		expect(maskedAction.payload.code).toBeUndefined();
		expect(maskedAction.payload.content.cal).toBeUndefined();

		await hook.sendMessage({ t: 'Mai 9h họp nhé', bk: { bank: 'tcb' } } as never);
		const bkAction = mockDispatch.mock.calls[1][0] as unknown as { payload: { code?: number; content: { cal?: unknown } } };
		expect(bkAction.payload.code).toBeUndefined();
		expect(bkAction.payload.content.cal).toBeUndefined();

		await hook.sendMessage({ t: 'Mai 9h họp nhé' }, undefined, undefined, undefined, undefined, undefined, undefined, TypeMessage.MessageBuzz);
		const buzzAction = mockDispatch.mock.calls[2][0] as unknown as { payload: { code?: number; content: { cal?: unknown } } };
		expect(buzzAction.payload.code).toBe(TypeMessage.MessageBuzz);
		expect(buzzAction.payload.content.cal).toBeUndefined();

		unmount();
	});

	it('keeps a message that carries a bank account out of calendar detection on send and edit', async () => {
		const { hook, unmount } = renderUseChatSending();
		const text = 'Mai 9h họp nhé, ck vcb stk 1028984042';

		await hook.sendMessage({ t: text });
		const sentAction = mockDispatch.mock.calls[0][0] as unknown as { payload: { code?: number; content: { cal?: unknown } } };
		expect(sentAction.payload.code).toBeUndefined();
		expect(sentAction.payload.content.cal).toBeUndefined();

		await hook.editSendMessage({ t: text }, 'msg-bank', []);
		const editedPayload = JSON.parse(mockUpdateChannelMessage.mock.calls[0][6]);
		expect(editedPayload.bk).toEqual({ bin: '970436', acc: '1028984042' });
		expect(editedPayload.cal).toBeUndefined();

		unmount();
	});

	it('drops a bk read from an image when an attachment is removed, and keeps only the one from the text', async () => {
		const imageBk = { bin: '970407', acc: '19035883770012', name: 'DANG QUOC VIET' };
		const remainingAttachments = [{ url: 'https://cdn.example/photo.jpg', filetype: 'image/jpeg' }];
		mockExistingMessage = {
			id: 'msg-photos',
			code: TypeMessage.Chat,
			content: { t: 'quét mã này nhé', is_qr: 'true', bk: imageBk },
			attachments: [{ url: 'https://cdn.example/vietqr.jpg', filetype: 'image/jpeg' }, ...remainingAttachments]
		};
		const { hook, unmount } = renderUseChatSending();

		await hook.editSendMessage({ t: 'quét mã này nhé', is_qr: 'true', bk: imageBk }, 'msg-photos', [], remainingAttachments, true);
		const withoutTextAccount = JSON.parse(mockUpdateChannelMessage.mock.calls[0][6]);
		expect(withoutTextAccount.bk).toBeUndefined();

		await hook.editSendMessage({ t: 'vcb stk 1028984042', is_qr: 'true', bk: imageBk }, 'msg-photos', [], remainingAttachments, true);
		const withTextAccount = JSON.parse(mockUpdateChannelMessage.mock.calls[1][6]);
		expect(withTextAccount.bk).toEqual({ bin: '970436', acc: '1028984042' });

		unmount();
	});

	it('strips stale cal and re-runs detection on editSendMessage', async () => {
		mockExistingMessage = {
			id: 'msg-1',
			code: TypeMessage.CalendarEvent,
			content: { t: 'Mai 9h họp', cal: { title: 'Họp', start: 1797904800 } }
		};
		const { hook, unmount } = renderUseChatSending();

		// Editing away the date/time removes stale cal
		await hook.editSendMessage({ t: 'Thôi không họp nữa', cal: { title: 'Stale', start: 1797904800 } }, 'msg-1', []);
		const firstEditedPayload = JSON.parse(mockUpdateChannelMessage.mock.calls[0][6]);
		expect(firstEditedPayload.cal).toBeUndefined();

		// Editing to a new calendar time updates cal
		await hook.editSendMessage({ t: 'Ngày mai 14h demo sản phẩm', cal: { title: 'Stale', start: 1797904800 } }, 'msg-1', []);
		const secondEditedPayload = JSON.parse(mockUpdateChannelMessage.mock.calls[1][6]);
		expect(secondEditedPayload.cal).toMatchObject({ title: 'Demo sản phẩm' });
		expect(secondEditedPayload.cal.start).not.toBe(1797904800);

		unmount();
	});

	it('anchors relative dates on editSendMessage to message create time and falls back to current time if missing', async () => {
		const dec21At10 = Math.floor(new Date(2026, 11, 21, 10, 0, 0, 0).getTime() / 1000);
		const dec22At09 = Math.floor(new Date(2026, 11, 22, 9, 0, 0, 0).getTime() / 1000);
		const dec23At09 = Math.floor(new Date(2026, 11, 23, 9, 0, 0, 0).getTime() / 1000);

		mockExistingMessage = {
			id: 'msg-anchor',
			code: TypeMessage.CalendarEvent,
			create_time_seconds: dec21At10,
			content: { t: 'Mai 9h họp', cal: { title: 'Họp', start: dec22At09 } }
		};
		jest.setSystemTime(new Date(2026, 11, 22, 8, 0, 0, 0));

		const { hook, unmount } = renderUseChatSending();
		await hook.editSendMessage({ t: 'Mai 9h họp sprint' }, 'msg-anchor', []);
		const anchoredPayload = JSON.parse(mockUpdateChannelMessage.mock.calls[0][6]);
		expect(anchoredPayload.cal).toMatchObject({
			title: 'Họp sprint',
			start: dec22At09
		});

		// Without a message create time, relative dates fall back to the current clock
		mockExistingMessage = undefined;
		mockDefaultCreateTimeSeconds = undefined;
		await hook.editSendMessage({ t: 'Mai 9h họp sprint' }, 'msg-no-ts', []);
		const fallbackPayload = JSON.parse(mockUpdateChannelMessage.mock.calls[1][6]);
		expect(fallbackPayload.cal).toMatchObject({
			title: 'Họp sprint',
			start: dec23At09
		});

		unmount();
	});

	it('skips calendar intent detection when message length is 1024 or longer on send and edit', async () => {
		const prefix = 'Mai 9h họp ';
		const longText = `${prefix}${'a'.repeat(1024 - prefix.length)}`;
		expect(longText.length).toBe(1024);

		mockExistingMessage = {
			id: 'msg-long',
			code: TypeMessage.CalendarEvent,
			content: { t: 'Mai 9h họp', cal: { title: 'Họp', start: 1797904800 } }
		};
		const { hook, unmount } = renderUseChatSending();

		await hook.sendMessage({ t: longText });
		const sentAction = mockDispatch.mock.calls[0][0] as unknown as { payload: { code?: number; content: { cal?: unknown } } };
		expect(sentAction.payload.code).toBeUndefined();
		expect(sentAction.payload.content.cal).toBeUndefined();

		await hook.editSendMessage({ t: longText, cal: { title: 'Stale', start: 1797904800 } }, 'msg-long', []);
		const editedPayload = JSON.parse(mockUpdateChannelMessage.mock.calls[0][6]);
		expect(editedPayload.cal).toBeUndefined();

		unmount();
	});

	it('skips calendar intent detection when editing encrypted DM messages', async () => {
		mockExistingMessage = {
			id: 'msg-e2ee',
			code: TypeMessage.Chat,
			content: { t: 'Mai 9h họp', e2ee: 1 }
		};
		const { hook, unmount } = renderUseChatSending({ clan_id: '0', channel_id: 'dm-1', type: 3, e2ee: 1 }, 4);

		await hook.editSendMessage({ t: 'Mai 9h họp sprint' }, 'msg-e2ee', []);
		const editedPayload = JSON.parse(mockUpdateChannelMessage.mock.calls[0][6]);
		expect(editedPayload.cal).toBeUndefined();

		unmount();
	});

	it('skips calendar intent detection when existingMessage content carries e2ee as an object or JSON string', async () => {
		const { hook, unmount } = renderUseChatSending({ clan_id: '0', channel_id: 'dm-1', type: 3 }, 4);

		mockExistingMessage = {
			id: 'msg-e2ee-obj',
			code: TypeMessage.Chat,
			content: { t: 'Mai 9h họp', e2ee: 1 }
		};
		await hook.editSendMessage({ t: 'Mai 9h họp sprint' }, 'msg-e2ee-obj', []);
		expect(JSON.parse(mockUpdateChannelMessage.mock.calls[0][6]).cal).toBeUndefined();

		mockExistingMessage = {
			id: 'msg-e2ee-str',
			code: TypeMessage.Chat,
			content: JSON.stringify({ t: 'Mai 9h họp', e2ee: 1 })
		};
		await hook.editSendMessage({ t: 'Mai 9h họp sprint' }, 'msg-e2ee-str', []);
		expect(JSON.parse(mockUpdateChannelMessage.mock.calls[1][6]).cal).toBeUndefined();

		unmount();
	});
});
