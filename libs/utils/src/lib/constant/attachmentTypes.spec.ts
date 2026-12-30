import { isFileAttachment, isImageFileType, isVideoFileType } from './index';

describe('attachment file types', () => {
	it.each(['image', 'image/png', 'image/jpeg', 'image/heic', 'sticker'])('recognizes %s as an image', (type) => {
		expect(isImageFileType(type)).toBe(true);
		expect(isVideoFileType(type)).toBe(false);
		expect(isFileAttachment(type)).toBe(false);
	});

	it.each(['video', 'video/mp4', 'video/quicktime'])('recognizes %s as a video', (type) => {
		expect(isVideoFileType(type)).toBe(true);
		expect(isImageFileType(type)).toBe(false);
		expect(isFileAttachment(type)).toBe(false);
	});

	it.each([undefined, '', 'application/pdf', 'imagefile', 'videoclip'])('keeps %s as a file', (type) => {
		expect(isFileAttachment(type)).toBe(true);
	});
});
