import { writePngToClipboard } from './function';

type PendingItem = { items: Record<string, Promise<Blob>> };

describe('writePngToClipboard', () => {
	const write = jest.fn();
	const globals = globalThis as unknown as { window?: unknown };

	beforeEach(() => {
		write.mockReset();
		write.mockImplementation(async (items: PendingItem[]) => {
			await items[0].items['image/png'];
		});
		globals.window = {
			navigator: { clipboard: { write } },
			ClipboardItem: class {
				constructor(public items: Record<string, Promise<Blob>>) {}
			}
		};
	});

	afterEach(() => {
		delete globals.window;
	});

	it('hands the clipboard a pending image before the image is ready, inside the click', async () => {
		let resolveBlob: (blob: Blob) => void = () => undefined;
		const result = writePngToClipboard(() => new Promise<Blob>((resolve) => (resolveBlob = resolve)));

		expect(write).toHaveBeenCalledTimes(1);

		resolveBlob(new Blob(['png'], { type: 'image/png' }));
		await expect(result).resolves.toBe(true);
	});

	it('resolves false without an unhandled rejection when the clipboard item cannot be built', async () => {
		const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const unhandled = jest.fn();
		process.on('unhandledRejection', unhandled);
		globals.window = {
			navigator: { clipboard: { write } },
			ClipboardItem: class {
				constructor() {
					throw new TypeError('Failed to convert value to Blob');
				}
			}
		};

		await expect(writePngToClipboard(async () => null)).resolves.toBe(false);
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(write).not.toHaveBeenCalled();
		expect(unhandled).not.toHaveBeenCalled();
		process.off('unhandledRejection', unhandled);
		error.mockRestore();
	});

	it('reports failure when no image could be made', async () => {
		const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		await expect(writePngToClipboard(async () => null)).resolves.toBe(false);
		error.mockRestore();
	});
});
