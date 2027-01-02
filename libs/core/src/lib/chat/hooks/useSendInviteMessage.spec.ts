import { selectOgpData } from '@mezon/store';
import { EBacktickType } from '@mezon/utils';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { useSendInviteMessage, type SendInviteOgpPreview } from './useSendInviteMessage';

const mockSend = jest.fn();
const mockUploadFile = jest.fn();
jest.mock(
	'@mezon/store',
	() => ({
		getStore: () => ({ getState: () => ({}) }),
		selectDirectById: () => ({ id: 'dm' }),
		selectOgpData: jest.fn()
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/transport',
	() => ({
		handleUploadFile: (...args: unknown[]) => mockUploadFile(...args),
		useMezon: () => ({ clientRef: { current: { sendChannelMessage: mockSend } }, sessionRef: { current: {} } })
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../../utils/src/lib/types/messageLine'),
	...jest.requireActual('../../../../../utils/src/lib/utils/detectTokenMessage'),
	EOgpType: { image: 'image' },
	sleep: () => Promise.resolve(),
	withImageQrFlag: (content: object) => ({ ...content, is_qr: 'true' })
}));

const url = 'https://mezon.ai/chat/alice?data=profile';
const draft = { channel_id: 'dm', url, image: '', title: 'Alice', index: 0 };

async function send(text: string, preview?: SendInviteOgpPreview | null) {
	let hook!: ReturnType<typeof useSendInviteMessage>;
	function Harness() {
		hook = useSendInviteMessage();
		return null;
	}
	let renderer!: ReturnType<typeof create>;
	act(() => {
		renderer = create(React.createElement(Harness));
	});
	await hook.sendInviteMessage(text, 'dm', 1, undefined, preview);
	act(() => renderer.unmount());
	return JSON.parse(mockSend.mock.lastCall[5]).mk.filter((item: { type: string }) => item.type === EBacktickType.OGP_PREVIEW);
}

beforeEach(() => {
	jest.clearAllMocks();
	jest.mocked(selectOgpData).mockReturnValue(draft);
});

it('does not send a profile draft with unrelated text or an identical URL in a different DM', async () => {
	expect(await send('hello')).toEqual([]);
	jest.mocked(selectOgpData).mockReturnValue({ ...draft, channel_id: 'other' });
	expect(await send(url)).toEqual([]);
});

it('keeps a preview for the same URL and destination', async () => {
	expect(await send(url)).toEqual([expect.objectContaining({ url, title: 'Alice' })]);
});

it('respects an explicit opt-out and the canonical URL of a short invitation', async () => {
	expect(await send(url, null)).toEqual([]);
	const canonical = 'https://mezon.ai/invite/1234567890123456789';
	expect(await send('https://mezon.ai/s/short', { url: canonical })).toEqual([expect.objectContaining({ url: canonical })]);
	expect(selectOgpData).not.toHaveBeenCalled();
});

it('uploads the QR image scoped to channel_id and sends it with link text, link markdown, and is_qr flag', async () => {
	const uploaded = { url: 'https://cdn.mezon.ai/qr.png', filename: 'mezon-meet-qr.png', filetype: 'image/png', width: 512, height: 512 };
	mockUploadFile.mockResolvedValueOnce(uploaded);
	const qrBlob = new Blob(['png-bytes'], { type: 'image/png' });
	const roomUrl = 'https://s.mezon.ai/Room1';

	let hook!: ReturnType<typeof useSendInviteMessage>;
	function Harness() {
		hook = useSendInviteMessage();
		return null;
	}
	let renderer!: ReturnType<typeof create>;
	act(() => {
		renderer = create(React.createElement(Harness));
	});
	await hook.sendInviteQrMessage(qrBlob, 'dm-42', 3, roomUrl);
	act(() => renderer.unmount());

	expect(mockUploadFile).toHaveBeenCalledTimes(1);
	const [, , filename, file, index, channelId] = mockUploadFile.mock.calls[0];
	expect(filename).toBe('mezon-meet-qr.png');
	expect(file).toBeInstanceOf(File);
	expect(file.width).toBe(512);
	expect(file.height).toBe(512);
	expect(index).toBeUndefined();
	expect(channelId).toBe('dm-42');

	expect(mockSend).toHaveBeenCalledTimes(1);
	expect(mockSend.mock.calls[0][2]).toBe('dm-42');
	expect(mockSend.mock.calls[0][3]).toBe(3);
	expect(mockSend.mock.calls[0][5]).toBe(
		JSON.stringify({ t: roomUrl, mk: [{ type: EBacktickType.LINK, e: roomUrl.length, s: 0 }], is_qr: 'true' })
	);
	expect(mockSend.mock.calls[0][7]).toEqual([uploaded]);
});

it('sends empty text without markdown when sendInviteQrMessage is called without a url', async () => {
	const uploaded = { url: 'https://cdn.mezon.ai/qr.png', filename: 'mezon-meet-qr.png', filetype: 'image/png', width: 512, height: 512 };
	mockUploadFile.mockResolvedValueOnce(uploaded);
	const qrBlob = new Blob(['png-bytes'], { type: 'image/png' });

	let hook!: ReturnType<typeof useSendInviteMessage>;
	function Harness() {
		hook = useSendInviteMessage();
		return null;
	}
	let renderer!: ReturnType<typeof create>;
	act(() => {
		renderer = create(React.createElement(Harness));
	});
	await hook.sendInviteQrMessage(qrBlob, 'dm-42', 3);
	act(() => renderer.unmount());

	expect(mockSend).toHaveBeenCalledTimes(1);
	expect(mockSend.mock.calls[0][5]).toBe(JSON.stringify({ t: '', is_qr: 'true' }));
	expect(mockSend.mock.calls[0][7]).toEqual([uploaded]);
});

it('rejects sendInviteQrMessage when channel_id is empty', async () => {
	let hook!: ReturnType<typeof useSendInviteMessage>;
	function Harness() {
		hook = useSendInviteMessage();
		return null;
	}
	let renderer!: ReturnType<typeof create>;
	act(() => {
		renderer = create(React.createElement(Harness));
	});
	await expect(hook.sendInviteQrMessage(new Blob(['png'], { type: 'image/png' }), '', 3)).rejects.toThrow('Client is not initialized');
	act(() => renderer.unmount());
	expect(mockUploadFile).not.toHaveBeenCalled();
	expect(mockSend).not.toHaveBeenCalled();
});
