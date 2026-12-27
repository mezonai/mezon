import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import MobileDownload from './index';

type TestInstance = {
	props: Record<string, unknown>;
	findAllByType: (type: string) => TestInstance[];
};

type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockPlatform = 'Desktop';

jest.mock('@mezon/utils', () => ({ getPlatform: () => mockPlatform }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-qr-code', () => ({
	__esModule: true,
	default: ({ value, title }: { value: string; title?: string }) => <svg data-testid="qr" data-value={value} aria-label={title} />
}));

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

function setupWindow(userAgent: string, platform: string, maxTouchPoints = 0) {
	const location = { href: 'https://mezon.ai/mobile-download' };
	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		writable: true,
		value: {
			navigator: { userAgent, platform, maxTouchPoints },
			location
		}
	});
	return location;
}

afterEach(() => {
	mockPlatform = 'Desktop';
	if (originalWindow) {
		Object.defineProperty(globalThis, 'window', originalWindow);
	} else {
		delete (globalThis as { window?: unknown }).window;
	}
});

describe('MobileDownload', () => {
	it('renders both App Store and Google Play QR cards on desktop without redirecting', () => {
		const location = setupWindow('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0);
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MobileDownload />);
		});

		const links = renderer.root.findAllByType('a').map((node) => node.props.href);
		expect(links).toEqual(['https://apps.apple.com/vn/app/mezon/id6502750046', 'https://play.google.com/store/apps/details?id=com.mezon.mobile']);
		expect(renderer.root.findAllByType('svg')).toHaveLength(2);
		expect(location.href).toBe('https://mezon.ai/mobile-download');
		renderer.unmount();
	});

	it('keeps iPads on the QR page without redirecting', () => {
		mockPlatform = 'iOS';
		const location = setupWindow('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5);
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MobileDownload />);
		});

		expect(location.href).toBe('https://mezon.ai/mobile-download');
		expect(renderer.root.findAllByType('svg')).toHaveLength(2);
		renderer.unmount();
	});

	it('redirects iPhone browsers to the App Store', () => {
		const location = setupWindow('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 'iPhone', 5);
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MobileDownload />);
		});

		expect(location.href).toBe('https://apps.apple.com/vn/app/mezon/id6502750046');
		renderer.unmount();
	});

	it('redirects Android browsers to Google Play', () => {
		const location = setupWindow('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Linux armv8l', 5);
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MobileDownload />);
		});

		expect(location.href).toBe('https://play.google.com/store/apps/details?id=com.mezon.mobile');
		renderer.unmount();
	});
});
