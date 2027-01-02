import { hasImageQrFlag, scanImageQr, waitForImageQr, withImageQrFlag } from './imageQr';

jest.mock('../constant', () => ({ MAX_FILE_ATTACHMENTS: 10 }));
jest.mock('../helper/videoPoster', () => ({ captureVideoPosterFromUrl: jest.fn() }));

it('adds the is_qr flag without dropping other content fields', () => {
	expect(withImageQrFlag({ t: 'hi', presign_finish: ['a'] })).toEqual({ t: 'hi', presign_finish: ['a'], is_qr: 'true' });
});

it('reads the is_qr flag from object and string content', () => {
	expect(hasImageQrFlag({ t: 'hi', is_qr: 'true' })).toBe(true);
	expect(hasImageQrFlag({ is_qr: true })).toBe(true);
	expect(hasImageQrFlag('{"t":"hi","is_qr":"true"}')).toBe(true);
	expect(hasImageQrFlag({ t: 'hi' })).toBe(false);
	expect(hasImageQrFlag('not json')).toBe(false);
	expect(hasImageQrFlag(undefined)).toBe(false);
});

it('resolves false when scanning is unavailable', async () => {
	await expect(scanImageQr([{ url: 'blob:x', filetype: 'image/png', filename: 'a.png' }]).result).resolves.toBe(false);
	await expect(scanImageQr(undefined).result).resolves.toBe(false);
	expect(scanImageQr(undefined).hasFound()).toBe(false);
	await expect(waitForImageQr(undefined)).resolves.toBe(false);
});

it('cancels the scan when the wait times out', async () => {
	jest.useFakeTimers();
	try {
		const scan = { result: new Promise<boolean>(() => undefined), cancel: jest.fn(), hasFound: () => false };
		const pending = waitForImageQr(scan, 50);
		jest.advanceTimersByTime(50);
		await expect(pending).resolves.toBe(false);
		expect(scan.cancel).toHaveBeenCalled();
	} finally {
		jest.useRealTimers();
	}
});

it('keeps a QR already found when the wait times out', async () => {
	jest.useFakeTimers();
	try {
		const scan = { result: new Promise<boolean>(() => undefined), cancel: jest.fn(), hasFound: () => true };
		const pending = waitForImageQr(scan, 50);
		jest.advanceTimersByTime(50);
		await expect(pending).resolves.toBe(true);
		expect(scan.cancel).toHaveBeenCalled();
	} finally {
		jest.useRealTimers();
	}
});

it('returns the scan result when it finishes in time', async () => {
	const scan = { result: Promise.resolve(true), cancel: jest.fn(), hasFound: () => true };
	await expect(waitForImageQr(scan, 50)).resolves.toBe(true);
	expect(scan.cancel).not.toHaveBeenCalled();
});
