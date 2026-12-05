import { appLoader } from './appLoader';

const mockSetInitialParams = jest.fn((params: URLSearchParams) => ({ type: 'app/setInitialParams', payload: params }));
const mockSetSession = jest.fn((session: unknown) => ({ type: 'auth/setSession', payload: session }));

jest.mock(
	'@mezon/store',
	() => ({
		appActions: { setInitialParams: (params: URLSearchParams) => mockSetInitialParams(params) },
		authActions: { setSession: (session: unknown) => mockSetSession(session) }
	}),
	{ virtual: true }
);

const setLocation = (url: string) => {
	const parsed = new URL(url);
	Object.defineProperty(globalThis, 'window', {
		value: {
			location: {
				href: parsed.href,
				pathname: parsed.pathname,
				search: parsed.search
			},
			history: {
				replaceState: jest.fn()
			},
			document: { title: 'Mezon' }
		},
		configurable: true
	});
};

describe('appLoader', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('ignores deepLinkUrl session payloads and does not dispatch setSession or redirect', async () => {
		const attackerPayload = encodeURIComponent(JSON.stringify({ token: 'attacker-jwt', session_id: 'attacker-sid', ws_url: 'evil.example' }));
		setLocation(`https://dev-mezon.nccsoft.vn/?deepLinkUrl=${attackerPayload}`);
		const dispatch = jest.fn();

		const result = await appLoader({ dispatch } as never);

		expect(mockSetSession).not.toHaveBeenCalled();
		expect(result).toEqual({ pathname: '/', redirectTo: '' });
		expect(mockSetInitialParams).toHaveBeenCalledTimes(1);
	});

	it('allows relative notificationPath and rejects open-redirect paths', async () => {
		const dispatch = jest.fn();

		setLocation('https://dev-mezon.nccsoft.vn/?notificationPath=%2Fchat%2Fclans%2F1%2Fchannels%2F2');
		await expect(appLoader({ dispatch } as never)).resolves.toEqual({
			pathname: '/',
			redirectTo: '/chat/clans/1/channels/2'
		});

		for (const badPath of ['//evil.example/chat', '/\\evil.example/chat', 'https://evil.example/chat', ['javascript', 'alert(1)'].join(':')]) {
			setLocation(`https://dev-mezon.nccsoft.vn/?notificationPath=${encodeURIComponent(badPath)}`);
			await expect(appLoader({ dispatch } as never)).resolves.toEqual({
				pathname: '/',
				redirectTo: ''
			});
		}
	});
});
