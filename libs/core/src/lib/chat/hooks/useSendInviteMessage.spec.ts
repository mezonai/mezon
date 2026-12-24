import { selectOgpData } from '@mezon/store';
import { EBacktickType } from '@mezon/utils';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { useSendInviteMessage, type SendInviteOgpPreview } from './useSendInviteMessage';

const mockSend = jest.fn();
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
		useMezon: () => ({ clientRef: { current: { sendChannelMessage: mockSend } }, sessionRef: { current: {} } })
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../../utils/src/lib/types/messageLine'),
	...jest.requireActual('../../../../../utils/src/lib/utils/detectTokenMessage'),
	EOgpType: { image: 'image' }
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
