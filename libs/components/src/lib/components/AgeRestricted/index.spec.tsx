/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { DatePicker } from '@mezon/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ModalProvider } from 'react-modal-hook';
import AgeRestricted from './index';

const mockUpdateUser = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useAccount: () => ({ updateUser: mockUpdateUser }),
		useAuth: () => ({ userProfile: { user: { dob_seconds: 0 } } }),
		useAppNavigation: () => ({})
	}),
	{ virtual: true }
);
jest.mock('@mezon/store', () => ({}), { virtual: true });
jest.mock('@mezon/ui', () => ({ DatePicker: jest.requireActual<{ default: typeof DatePicker }>('../../../../../ui/src/lib/DatePicker').default }), {
	virtual: true
});
jest.mock('react-redux', () => ({ useSelector: () => undefined }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('mezon-js', () => ({ safeJSONParse: JSON.parse }));
jest.mock('../../components', () => ({ ModalLayout: ({ children }: { children: ReactNode }) => children }));

describe('AgeRestricted date of birth', () => {
	beforeEach(() => {
		mockUpdateUser.mockClear();
		render(
			<ModalProvider>
				<AgeRestricted closeAgeRestricted={jest.fn()} />
			</ModalProvider>
		);
	});

	it.each(['29/02/2001', '29/02/200', '29/02/20001', '01/01/1800', ''])('never submits the previous birthday after editing it to "%s"', (value) => {
		const input = screen.getByRole('textbox', { name: 'dateOfBirth' }) as HTMLInputElement;
		const submit = screen.getByRole('button', { name: 'submit' }) as HTMLButtonElement;
		expect(submit.disabled).toBe(true);
		fireEvent.change(input, { target: { value: '29/02/2000' } });
		expect(submit.disabled).toBe(false);

		fireEvent.change(input, { target: { value } });
		expect(input.value).toBe(value);
		expect(submit.disabled).toBe(true);
		fireEvent.blur(input);
		fireEvent.click(submit);
		expect(mockUpdateUser).not.toHaveBeenCalled();
		expect(input.value).toBe(value);

		fireEvent.change(input, { target: { value: '28/02/2001' } });
		expect(submit.disabled).toBe(false);
		fireEvent.click(submit);
		expect(mockUpdateUser).toHaveBeenCalledTimes(1);
		expect(mockUpdateUser.mock.calls[0][4]).toBe(Date.UTC(2001, 1, 28) / 1000);
	});

	it('submits the new calendar day even when Submit is clicked immediately after selection', async () => {
		const input = screen.getByRole('textbox', { name: 'dateOfBirth' });
		const submit = screen.getByRole('button', { name: 'submit' });
		fireEvent.change(input, { target: { value: '29/02/2000' } });
		fireEvent.blur(input);
		fireEvent.click(screen.getByRole('button', { name: 'datePicker.calendar' }));
		const day = within(await screen.findByRole('dialog')).getByText('28');

		// Submit before a separate effect can propagate the selection through the modal provider.
		act(() => {
			flushSync(() => day.click());
			submit.click();
		});

		expect(mockUpdateUser).toHaveBeenCalledTimes(1);
		expect(mockUpdateUser.mock.calls[0][4]).toBe(Date.UTC(2000, 1, 28) / 1000);
	});

	it('disables Submit during composition and accepts the completed birthday', () => {
		const input = screen.getByRole('textbox', { name: 'dateOfBirth' }) as HTMLInputElement;
		const submit = screen.getByRole('button', { name: 'submit' }) as HTMLButtonElement;
		fireEvent.change(input, { target: { value: '29/02/2000' } });
		fireEvent.compositionStart(input);
		fireEvent.change(input, { target: { value: '28022001' } });
		expect(input.value).toBe('28022001');
		expect(submit.disabled).toBe(true);
		fireEvent.compositionEnd(input);
		expect(input.value).toBe('28/02/2001');
		expect(submit.disabled).toBe(false);
	});
});
