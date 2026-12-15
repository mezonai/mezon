import { inviteLoader } from './inviteLoader';

const mockGetLinkInvite = jest.fn((payload: unknown) => ({ type: 'invite/getLinkInvite', payload }));
const mockOpenAppDeeplink = jest.fn();
let mockIsMobile = true;

jest.mock(
	'@mezon/store',
	() => ({
		inviteActions: {
			getLinkInvite: (payload: unknown) => mockGetLinkInvite(payload)
		}
	}),
	{ virtual: true }
);

jest.mock('../utils/deeplink', () => ({
	isMobileBrowser: () => mockIsMobile,
	openAppDeeplink: (path: string) => mockOpenAppDeeplink(path)
}));

describe('inviteLoader', () => {
	beforeEach(() => {
		mockIsMobile = true;
		jest.clearAllMocks();
	});

	it('dispatches getLinkInvite and opens unchanged deeplink for numeric inviteId on mobile', async () => {
		const dispatch = jest.fn();

		await inviteLoader({ params: { inviteId: '123' }, dispatch } as never);

		expect(mockGetLinkInvite).toHaveBeenCalledWith({ inviteId: '123' });
		expect(dispatch).toHaveBeenCalledWith({ type: 'invite/getLinkInvite', payload: { inviteId: '123' } });
		expect(mockOpenAppDeeplink).toHaveBeenCalledWith('invite/123');
	});

	it('percent-encodes reserved characters into a single path segment on mobile', async () => {
		const dispatch = jest.fn();

		await inviteLoader({ params: { inviteId: '1/../login/2?x#y' }, dispatch } as never);

		expect(mockOpenAppDeeplink).toHaveBeenCalledWith('invite/1%2F..%2Flogin%2F2%3Fx%23y');
	});

	it('dispatches getLinkInvite without opening deeplink when not on mobile', async () => {
		mockIsMobile = false;
		const dispatch = jest.fn();

		await inviteLoader({ params: { inviteId: '123' }, dispatch } as never);

		expect(mockGetLinkInvite).toHaveBeenCalledWith({ inviteId: '123' });
		expect(dispatch).toHaveBeenCalledTimes(1);
		expect(mockOpenAppDeeplink).not.toHaveBeenCalled();
	});
});
