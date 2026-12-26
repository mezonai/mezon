/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import FailLoginModal from './index';

const mockNavigate = jest.fn();

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons48: {} }), { virtual: true });
jest.mock('@mezon/utils', () => jest.requireActual<object>('../../../../../utils/src/lib/utils/developerPortalRedirect'), { virtual: true });
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));

describe('FailLoginModal', () => {
	afterEach(() => {
		cleanup();
		sessionStorage.clear();
		mockNavigate.mockClear();
	});

	it('retries login with the saved return target', () => {
		sessionStorage.setItem('mezon_post_login_redirect', '/chat/clans/1/channels/2?messageId=9');
		render(<FailLoginModal />);

		fireEvent.click(screen.getByRole('button'));

		expect(mockNavigate).toHaveBeenCalledWith('/login?redirect=%2Fchat%2Fclans%2F1%2Fchannels%2F2%3FmessageId%3D9');
	});

	it('retries a plain login when no target was saved', () => {
		render(<FailLoginModal />);

		fireEvent.click(screen.getByRole('button'));

		expect(mockNavigate).toHaveBeenCalledWith('/login');
	});
});
