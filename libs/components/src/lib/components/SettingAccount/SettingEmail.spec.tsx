/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import type { ButtonHTMLAttributes, InputHTMLAttributes } from 'react';
import { ModalProvider } from 'react-modal-hook';
import SetEmail from './SettingEmail';
import SettingAccount from './index';

type Action = { type: string; payload?: unknown };
let mockProfileEmail = '';
const mockRequestOtp = jest.fn<() => Promise<{ req_id?: string }>>();
const mockVerifyOtp = jest.fn<() => Promise<unknown>>();
const mockDispatch = jest.fn((action: Action) => {
	if (action.type === 'account/linkEmail') return { unwrap: mockRequestOtp };
	if (action.type === 'account/confirmLinkMezonOTP') return { unwrap: mockVerifyOtp };
	if (action.type === 'account/updateEmail') mockProfileEmail = action.payload as string;
	return action;
});
const mockToastError = jest.fn();
const mockToastSuccess = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userProfile: { email: mockProfileEmail } }),
		useMezonCaptcha: () => ({ acquireCaptchaToken: () => Promise.resolve(null), captchaOverlay: null }),
		CaptchaFailedError: class CaptchaFailedError extends Error {}
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: () => 'idle' }));
jest.mock('../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../ProfileBadges', () => ({ ProNameBadge: () => null, UserAvatarFrame: () => null }));
jest.mock('./QrProfile', () => () => null);
jest.mock('./SettingPhone', () => () => null);

jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => mockDispatch,
		isLinkConflictError: () => false,
		isLinkedToAnotherAccountError: () => false,
		accountActions: {
			linkEmail: (payload: unknown) => ({ type: 'account/linkEmail', payload }),
			confirmLinkMezonOTP: (payload: unknown) => ({ type: 'account/confirmLinkMezonOTP', payload }),
			updateEmail: (payload: unknown) => ({ type: 'account/updateEmail', payload })
		},
		authActions: {
			refreshStatus: () => ({ type: 'auth/refreshStatus' }),
			confirmAuthenticateOTP: (payload: unknown) => ({ type: 'auth/confirmAuthenticateOTP', payload })
		}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => {
		const Input = ({ label, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) => (
			<>
				<label htmlFor={props.id}>{label}</label>
				<input {...props} />
				{error && <span>{error}</span>}
			</>
		);
		return {
			Input,
			MezonIcon: () => null,
			MzIcons20: {},
			MzIcons24: {},
			MzIcons32: {},
			PasswordInput: Input,
			Button: (props: ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
			ButtonLoading: ({ label, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) => <button {...props}>{label}</button>
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		validateEmail: (value: string) => (value.includes('@') ? '' : 'invalid'),
		validatePassword: () => ''
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }) };
});
jest.mock('react-toastify', () => ({
	toast: { error: (...args: unknown[]) => mockToastError(...args), success: (...args: unknown[]) => mockToastSuccess(...args) }
}));

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
}

const email = 'link@example.com';
const otpInput = (index = 0) => screen.getAllByRole<HTMLInputElement>('textbox')[index];
const formFields = () => document.querySelector('fieldset') as HTMLFieldSetElement;
const enterEmail = () => {
	fireEvent.change(screen.getByLabelText('emailSetting.updateEmail.newEmail'), { target: { value: email } });
};
const pasteOtp = (code: string) => {
	fireEvent.paste(otpInput(), { clipboardData: { getData: () => code } });
};
const otpValues = () => screen.getAllByRole<HTMLInputElement>('textbox').map((input) => input.value);
const confirmActions = () => mockDispatch.mock.calls.map(([action]) => action).filter((action) => action.type === 'account/confirmLinkMezonOTP');
const requestOtp = async () => {
	enterEmail();
	const sendButton = screen.getByRole('button', { name: 'emailSetting.send' });
	const click = createEvent.click(sendButton);
	await act(async () => {
		fireEvent(sendButton, click);
	});
	expect(click.defaultPrevented).toBe(true);
	expect(mockRequestOtp).toHaveBeenCalledTimes(1);
};
const expireResendCooldown = (seconds = 60) => {
	for (let second = 0; second < seconds; second++) {
		act(() => {
			jest.advanceTimersByTime(1000);
		});
	}
};

describe('SetEmail OTP linking', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.clearAllMocks();
		mockProfileEmail = '';
		mockRequestOtp.mockReset().mockResolvedValue({ req_id: 'request-1' });
		mockVerifyOtp.mockReset().mockResolvedValue({});
	});

	afterEach(() => {
		cleanup();
		jest.clearAllTimers();
		jest.useRealTimers();
	});

	it('allows setting a password with the newly linked email without reopening account settings', async () => {
		render(
			<ModalProvider>
				<SettingAccount onSettingProfile={jest.fn()} menuIsOpen={false} />
			</ModalProvider>
		);
		fireEvent.click(screen.getByText('setEmail'));
		await requestOtp();
		await act(async () => {
			pasteOtp('123456');
		});

		fireEvent.click(screen.getByText('setPassword'));
		expect(screen.getByLabelText<HTMLInputElement>('setPasswordAccount.email').value).toBe(email);
		const password = 'NewPassword1!';
		fireEvent.change(screen.getByLabelText('setPasswordAccount.password'), { target: { value: password } });
		fireEvent.change(screen.getByLabelText('setPasswordAccount.confirmPassword'), { target: { value: password } });
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'setPasswordAccount.confirm' }).disabled).toBe(false);
	});

	it('only asks for an email and blocks empty or invalid addresses', async () => {
		const { container } = render(<SetEmail />);
		expect(screen.queryByLabelText('setPasswordAccount.password')).toBeNull();
		expect(screen.queryByLabelText('setPasswordAccount.confirmPassword')).toBeNull();
		const sendButton = screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.send' });
		const form = container.querySelector('form') as HTMLFormElement;
		expect(sendButton.disabled).toBe(true);
		fireEvent.submit(form);
		expect(mockRequestOtp).not.toHaveBeenCalled();

		fireEvent.change(screen.getByLabelText('emailSetting.updateEmail.newEmail'), { target: { value: 'invalid-email' } });
		expect(screen.getByText('emailSetting.error.invalid')).toBeTruthy();
		expect(sendButton.disabled).toBe(true);
		fireEvent.submit(form);
		expect(mockRequestOtp).not.toHaveBeenCalled();

		await requestOtp();
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'account/linkEmail', payload: { data: { email } } });
	});

	it('confirms with the returned request ID and updates and closes only after confirmation succeeds', async () => {
		const verification = deferred<unknown>();
		mockVerifyOtp.mockReturnValueOnce(verification.promise);
		const onClose = jest.fn();
		render(<SetEmail onClose={onClose} />);
		await requestOtp();

		expect(mockDispatch).toHaveBeenCalledWith({ type: 'account/linkEmail', payload: { data: { email } } });
		for (const [index, digit] of Array.from('12345').entries()) {
			fireEvent.change(otpInput(index), { target: { value: digit } });
		}
		expect(mockVerifyOtp).not.toHaveBeenCalled();
		fireEvent.change(otpInput(5), { target: { value: '6' } });

		expect(confirmActions()).toEqual([{ type: 'account/confirmLinkMezonOTP', payload: { otp_code: '123456', req_id: 'request-1' } }]);
		expect(mockDispatch.mock.calls.some(([action]) => action.type === 'auth/confirmAuthenticateOTP')).toBe(false);
		expect(onClose).not.toHaveBeenCalled();
		expect(mockToastSuccess).not.toHaveBeenCalled();
		expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'account/updateEmail', payload: email });
		expect(formFields().disabled).toBe(true);
		expect(screen.getByRole<HTMLButtonElement>('button', { name: /emailSetting.resendOtp/ }).disabled).toBe(true);

		// A second event arriving before the request finishes must not verify twice.
		pasteOtp('123456');
		expect(mockVerifyOtp).toHaveBeenCalledTimes(1);
		await act(async () => {
			verification.resolve({});
		});

		expect(mockDispatch).toHaveBeenCalledWith({ type: 'account/updateEmail', payload: email });
		expect(mockToastSuccess).toHaveBeenCalledWith('emailSetting.verifyEmail.success');
		expect(onClose).toHaveBeenCalledTimes(1);
		expect(mockVerifyOtp).toHaveBeenCalledTimes(1);
	});

	it('shows an invalid OTP error, clears the code, and permits retry without closing the modal', async () => {
		mockVerifyOtp.mockRejectedValueOnce(new Error('Invalid OTP'));
		const onClose = jest.fn();
		render(<SetEmail onClose={onClose} />);
		await requestOtp();
		await act(async () => {
			pasteOtp('111111');
		});

		expect(mockToastError).toHaveBeenCalledWith('emailSetting.updateEmail.failed');
		expect(mockToastError).toHaveBeenCalledTimes(1);
		expect(otpValues()).toEqual(Array(6).fill(''));
		expect(formFields().disabled).toBe(false);
		expect(document.activeElement).toBe(document.getElementById('otp-0'));
		expect(onClose).not.toHaveBeenCalled();
		expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'account/updateEmail', payload: email });
		await act(async () => {
			pasteOtp('222222');
		});

		expect(confirmActions()).toEqual([
			{ type: 'account/confirmLinkMezonOTP', payload: { otp_code: '111111', req_id: 'request-1' } },
			{ type: 'account/confirmLinkMezonOTP', payload: { otp_code: '222222', req_id: 'request-1' } }
		]);
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('uses the latest request ID after resend, clears the old code, and restarts the cooldown', async () => {
		const resend = deferred<{ req_id: string }>();
		mockRequestOtp.mockResolvedValueOnce({ req_id: 'request-1' }).mockReturnValueOnce(resend.promise);
		render(<SetEmail />);
		await requestOtp();
		expireResendCooldown();
		pasteOtp('12345');
		const resendButton = screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.resendOtp' });
		expect(resendButton.disabled).toBe(false);
		fireEvent.click(resendButton);
		expect(resendButton.disabled).toBe(true);
		expect(formFields().disabled).toBe(true);

		// Even an already queued input event cannot confirm against the old request while resending.
		pasteOtp('123456');
		expect(mockVerifyOtp).not.toHaveBeenCalled();
		await act(async () => {
			resend.resolve({ req_id: 'request-2' });
		});

		expect(otpValues()).toEqual(Array(6).fill(''));
		expect(mockVerifyOtp).not.toHaveBeenCalled();
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.resendOtp (60)' }).disabled).toBe(true);
		expireResendCooldown(1);
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.resendOtp (59)' }).disabled).toBe(true);
		expireResendCooldown(59);
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.resendOtp' }).disabled).toBe(false);
		await act(async () => {
			pasteOtp('654321');
		});
		expect(confirmActions()).toEqual([{ type: 'account/confirmLinkMezonOTP', payload: { otp_code: '654321', req_id: 'request-2' } }]);
		expect(mockRequestOtp).toHaveBeenCalledTimes(2);
		expect(mockDispatch.mock.calls.map(([action]) => action).filter((action) => action.type === 'account/linkEmail')).toEqual([
			{ type: 'account/linkEmail', payload: { data: { email } } },
			{ type: 'account/linkEmail', payload: { data: { email } } }
		]);
	});

	it('prevents form navigation and duplicate OTP requests while sending or waiting for resend', async () => {
		const request = deferred<{ req_id: string }>();
		mockRequestOtp.mockReturnValueOnce(request.promise);
		const { container } = render(<SetEmail />);
		enterEmail();
		const form = container.querySelector('form') as HTMLFormElement;
		const sendButton = screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.send' });
		expect(sendButton.type).toBe('submit');
		const submit = createEvent.submit(form);
		fireEvent(form, submit);
		expect(submit.defaultPrevented).toBe(true);
		expect(sendButton.disabled).toBe(true);
		fireEvent.click(sendButton);
		fireEvent.submit(form);
		await act(async () => {});
		expect(mockRequestOtp).toHaveBeenCalledTimes(1);
		await act(async () => {
			request.resolve({ req_id: 'request-1' });
		});

		fireEvent.submit(form);
		expect(mockRequestOtp).toHaveBeenCalledTimes(1);
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.resendOtp (60)' }).disabled).toBe(true);
	});

	it('keeps the email and allows retry when sending OTP fails', async () => {
		mockRequestOtp.mockRejectedValueOnce(new Error('Network failure'));
		const onClose = jest.fn();
		render(<SetEmail onClose={onClose} />);
		await requestOtp();

		expect(screen.getByLabelText<HTMLInputElement>('emailSetting.updateEmail.newEmail').value).toBe(email);
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.send' }).disabled).toBe(false);
		expect(onClose).not.toHaveBeenCalled();
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'emailSetting.send' }));
		});
		expect(mockRequestOtp).toHaveBeenCalledTimes(2);
		expect(otpValues()).toEqual(Array(6).fill(''));
	});

	it('reports a missing request ID without opening OTP verification or closing the modal', async () => {
		mockRequestOtp.mockResolvedValueOnce({});
		const onClose = jest.fn();
		render(<SetEmail onClose={onClose} />);
		await requestOtp();

		expect(mockToastError).toHaveBeenCalledWith('emailSetting.updateEmail.failed');
		expect(document.getElementById('otp-0')).toBeNull();
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'emailSetting.send' }).disabled).toBe(false);
		expect(onClose).not.toHaveBeenCalled();
		expect(mockVerifyOtp).not.toHaveBeenCalled();
	});
});
