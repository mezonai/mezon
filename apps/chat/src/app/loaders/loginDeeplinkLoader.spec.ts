import { loginDeeplinkLoader } from './loginDeeplinkLoader';

const setLocation = (href: string) => {
	Object.defineProperty(globalThis, 'window', {
		value: {
			location: {
				href
			}
		},
		configurable: true,
		writable: true
	});
};

describe('loginDeeplinkLoader', () => {
	beforeEach(() => {
		setLocation('https://mezon.ai/login');
	});

	it('keeps numeric loginId unchanged in the deeplink', async () => {
		await loginDeeplinkLoader({ params: { loginId: '123' } } as never);

		expect(window.location.href).toBe('mezon.ai://login/123');
	});

	it('percent-encodes reserved characters into a single path segment', async () => {
		await loginDeeplinkLoader({ params: { loginId: '1/../login/2?x#y' } } as never);

		expect(window.location.href).toBe('mezon.ai://login/1%2F..%2Flogin%2F2%3Fx%23y');
	});

	it('leaves window.location.href unchanged when loginId is missing', async () => {
		await loginDeeplinkLoader({ params: {} } as never);

		expect(window.location.href).toBe('https://mezon.ai/login');
	});
});
