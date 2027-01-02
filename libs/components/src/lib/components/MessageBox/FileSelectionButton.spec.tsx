/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react';
import FileSelectionButton from './FileSelectionButton';

const mockDispatch = jest.fn();
const mockSetAtachmentAfterUpload = jest.fn((payload: unknown) => ({ type: 'references/setAtachmentAfterUpload', payload }));
const mockStartEagerPreUploads = jest.fn();
const mockProcessFilesForAttachment = jest.fn(async (files: File[]) =>
	files.map((file) => ({ filename: file.name, filetype: file.type, size: file.size, url: 'blob:file', _draftUploadId: 'd1', _sourceFile: file }))
);
let mockChannels: Record<string, { type: number; clan_id: string }> = {};
let mockDirects: Record<string, { type: number; clan_id: string }> = {};
let mockAnonymousMode = false;
let mockTopicAnonymousMode = false;
const mockClient = { multipartUploadAttachmentFileFinish: jest.fn() };
const mockSession = { token: 'tok' };

jest.mock('@mezon/core', () => ({ useDragAndDrop: () => ({ setOverUploadingState: jest.fn() }) }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		createChannelPoll: jest.fn(),
		referencesActions: { setAtachmentAfterUpload: (payload: unknown) => mockSetAtachmentAfterUpload(payload) },
		selectAnonymousMode: () => mockAnonymousMode,
		selectAttachmentByChannelId: () => undefined,
		selectChannelById: (_state: unknown, id: string) => mockChannels[id],
		selectDirectById: (_state: unknown, id: string) => mockDirects[id],
		selectTopicAnonymousMode: () => mockTopicAnonymousMode,
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/transport',
	() => ({
		useMezon: () => ({ clientRef: { current: mockClient }, sessionRef: { current: mockSession } })
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: { mzPlusCircle: 'plus' } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		IMAGE_MAX_FILE_SIZE: 10 * 1024 * 1024,
		MAX_FILE_ATTACHMENTS: 10,
		MAX_FILE_SIZE: 100 * 1024 * 1024,
		UploadLimitReason: { COUNT: 'count', SIZE: 'size' },
		generateE2eId: (id: string) => id,
		processFilesForAttachment: (files: File[]) => mockProcessFilesForAttachment(files),
		startEagerPreUploads: (params: unknown) => mockStartEagerPreUploads(params)
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelStreamMode: { STREAM_MODE_THREAD: 6 }, ChannelType: { CHANNEL_TYPE_THREAD: 4, CHANNEL_TYPE_DM: 3 } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn(), jest.fn()] }));
jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }));
jest.mock('./CreatePollModal', () => ({ __esModule: true, default: () => null }));
jest.mock('./FileSelectionModal', () => ({ __esModule: true, default: () => null }));

describe('FileSelectionButton eager upload target channel', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockChannels = { '12345': { type: 1, clan_id: '777' } };
		mockDirects = {};
		mockAnonymousMode = false;
		mockTopicAnonymousMode = false;
	});

	const pickFile = async (container: HTMLElement) => {
		const input = container.querySelector('input[type="file"]') as HTMLInputElement;
		const file = new File(['abc'], 'a.txt', { type: 'text/plain' });
		fireEvent.change(input, { target: { files: [file] } });
		await waitFor(() => expect(mockSetAtachmentAfterUpload).toHaveBeenCalledTimes(1));
	};

	it('stores drafts under the topic id and starts eager upload on parentChannelId with ingest false', async () => {
		const { container } = render(<FileSelectionButton currentChannelId="999001" parentChannelId="12345" />);
		await pickFile(container);

		expect(mockSetAtachmentAfterUpload).toHaveBeenCalledWith(expect.objectContaining({ channelId: '999001' }));
		expect(mockStartEagerPreUploads).toHaveBeenCalledWith(
			expect.objectContaining({
				channelId: '12345',
				ingest: false
			})
		);
	});

	it('skips eager upload in a topic when topicAnonymousMode is enabled', async () => {
		mockTopicAnonymousMode = true;
		const { container } = render(<FileSelectionButton currentChannelId="999001" parentChannelId="12345" />);
		await pickFile(container);

		expect(mockStartEagerPreUploads).not.toHaveBeenCalled();
	});

	it('skips eager upload for an unmapped topic without parentChannelId', async () => {
		const { container } = render(<FileSelectionButton currentChannelId="999001" />);
		await pickFile(container);

		expect(mockStartEagerPreUploads).not.toHaveBeenCalled();
	});

	it('starts eager upload on the channel with ingest true for a regular channel', async () => {
		const { container } = render(<FileSelectionButton currentChannelId="12345" />);
		await pickFile(container);

		expect(mockStartEagerPreUploads).toHaveBeenCalledWith(
			expect.objectContaining({
				channelId: '12345',
				ingest: true
			})
		);
	});
});
