/** @jest-environment jsdom */
import { downloadBlob } from './downloadBlob';

beforeEach(() => {
	jest.useFakeTimers();
	URL.createObjectURL = jest.fn(() => 'blob:download');
	URL.revokeObjectURL = jest.fn();
});

afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
});

it('clicks an attached download link and keeps its URL alive after removing the link', () => {
	const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
		expect(this.isConnected).toBe(true);
		expect(this.href).toBe('blob:download');
		expect(this.download).toBe('clip.mp4');
		expect(URL.revokeObjectURL).not.toHaveBeenCalled();
	});
	downloadBlob(new Blob(['video']), 'clip.mp4');
	expect(click).toHaveBeenCalledTimes(1);
	expect(document.querySelector('a')).toBeNull();
	jest.advanceTimersByTime(59_999);
	expect(URL.revokeObjectURL).not.toHaveBeenCalled();
	jest.advanceTimersByTime(1);
	expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:download');
	expect(jest.getTimerCount()).toBe(0);
});

it('still releases the link and URL if starting the download throws', () => {
	jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
		throw new Error('download failed');
	});
	expect(() => downloadBlob(new Blob(), 'file')).toThrow('download failed');
	expect(document.querySelector('a')).toBeNull();
	jest.runAllTimers();
	expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
});
