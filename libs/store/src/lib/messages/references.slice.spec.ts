import { revokePreSendAttachmentUrls } from '@mezon/utils';
import { referencesActions, referencesReducer } from './references.slice';

jest.mock('@mezon/utils', () => ({ MAX_FILE_ATTACHMENTS: 10, AttachmentTypeUpload: {}, revokePreSendAttachmentUrls: jest.fn() }));
jest.mock('mezon-js', () => ({ safeJSONParse: JSON.parse }));

const released: unknown[] = [];
beforeEach(() => {
	jest.clearAllMocks();
	released.length = 0;
	jest.mocked(revokePreSendAttachmentUrls).mockImplementation((attachment) => {
		released.push({ ...attachment });
	});
});

const files = [{ url: 'blob:file', thumbnail: 'blob:thumbnail', local_source: 'blob:preview' }, { url: 'blob:other' }];

it.each(['escape', 'empty-list'])('releases every attachment when clearing a draft via %s', (method) => {
	let state = referencesReducer(undefined, referencesActions.setAtachmentAfterUpload({ channelId: 'channel', files }));
	state = referencesReducer(state, referencesActions.setAtachmentAfterUpload({ channelId: 'other', files: [{ url: 'blob:keep' }] }));
	state = referencesReducer(
		state,
		method === 'escape'
			? referencesActions.clearAttachmentDraft('channel')
			: referencesActions.setAtachmentAfterUpload({ channelId: 'channel', files: [] })
	);
	expect(state.attachmentAfterUpload.channel).toBeUndefined();
	expect(state.attachmentAfterUpload.other.files).toEqual([{ url: 'blob:keep' }]);
	expect(revokePreSendAttachmentUrls).toHaveBeenCalledTimes(2);
	expect(released).toEqual(files);
});

it('transfers cleanup responsibility to the send without revoking URLs that uploads still use', () => {
	const state = referencesReducer(undefined, referencesActions.setAtachmentAfterUpload({ channelId: 'channel', files }));
	expect(referencesReducer(state, referencesActions.clearAttachmentDraftAfterSend('channel')).attachmentAfterUpload.channel).toBeUndefined();
	expect(revokePreSendAttachmentUrls).not.toHaveBeenCalled();
});

it('can clear an already empty draft', () => {
	expect(() => referencesReducer(undefined, referencesActions.clearAttachmentDraft('channel'))).not.toThrow();
	expect(revokePreSendAttachmentUrls).not.toHaveBeenCalled();
});
