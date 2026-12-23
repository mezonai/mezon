/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import DatePicker from './index';

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } })
}));

function Field({ change = jest.fn(), clearable = true, commitOnEnter = false }) {
	const [date, setDate] = useState<Date | null>(new Date(2024, 1, 20));
	return (
		<DatePicker
			commitOnEnter={commitOnEnter}
			selected={date}
			onChange={(next) => {
				setDate(next);
				change(next);
			}}
			onClear={clearable ? () => setDate(null) : undefined}
			minDate={new Date(2023, 11, 4, 12)}
			maxDate={new Date(2024, 1, 29, 18)}
		/>
	);
}

const field = () => screen.getByRole('textbox') as HTMLInputElement;
const typeDate = (value: string) => fireEvent.change(field(), { target: { value } });
const openCalendar = async () => {
	fireEvent.click(screen.getByRole('button', { name: 'datePicker.calendar' }));
	return within(await screen.findByRole('dialog'));
};

describe('DatePicker', () => {
	describe('commitOnEnter', () => {
		it.each(['29/02/24', '29/02/2024'])('applies %s only on Enter and discards unconfirmed edits on blur', (value) => {
			const change = jest.fn();
			render(<Field commitOnEnter change={change} />);
			field().focus();
			typeDate(value);
			expect(field().value).toBe(value);
			expect(change).not.toHaveBeenCalled();
			fireEvent.blur(field());
			expect(change).not.toHaveBeenCalled();
			expect(field().value).toBe('20/02/2024');

			field().focus();
			typeDate('21/02/2024');
			typeDate(value);
			expect(change).not.toHaveBeenCalled();
			fireEvent.keyDown(field(), { key: 'Enter' });
			expect(change).toHaveBeenCalledTimes(1);
			expect(change).toHaveBeenCalledWith(new Date(2024, 1, 29));
			expect(field().value).toBe('29/02/2024');
		});

		it('waits for Enter to clear typed input but applies calendar selections immediately', async () => {
			const change = jest.fn();
			render(<Field commitOnEnter change={change} />);
			field().focus();
			typeDate('');
			fireEvent.blur(field());
			expect(field().value).toBe('20/02/2024');
			fireEvent.click((await openCalendar()).getByText('21'));
			expect(change).toHaveBeenCalledWith(new Date(2024, 1, 21));
			field().focus();
			typeDate('');
			fireEvent.keyDown(field(), { key: 'Enter' });
			expect(field().value).toBe('');
		});

		it('does not submit an incomplete, invalid or out-of-range date on Enter', () => {
			const change = jest.fn();
			render(<Field commitOnEnter change={change} />);
			field().focus();
			for (const value of ['29/02/2', '30/02/24', '01/03/24', '01/03/2024']) {
				typeDate(value);
				fireEvent.keyDown(field(), { key: 'Enter' });
				expect(field().getAttribute('aria-invalid')).toBe('true');
			}
			expect(change).not.toHaveBeenCalled();
			fireEvent.blur(field());
			expect(field().value).toBe('20/02/2024');
		});
	});

	it('adds separators and commits a full date once, at local midnight', () => {
		const change = jest.fn();
		render(<Field change={change} />);
		expect(field().value).toBe('20/02/2024');
		typeDate('');
		for (const digit of '29022024') typeDate(field().value + digit);
		expect(field().value).toBe('29/02/2024');
		fireEvent.blur(field());
		expect(change).toHaveBeenCalledTimes(1);
		expect(change).toHaveBeenCalledWith(new Date(2024, 1, 29));
	});

	it('accepts a two-digit year on Enter and treats the lower bound as inclusive', () => {
		const change = jest.fn();
		render(<Field change={change} />);
		field().focus();
		typeDate('04/12/23');
		expect(change).not.toHaveBeenCalled();
		fireEvent.keyDown(field(), { key: 'Enter' });
		expect(change).toHaveBeenCalledWith(new Date(2023, 11, 4));
		expect(field().value).toBe('04/12/2023');
	});

	it.each(['aa', '2/02/24', '32/01/24', '01/13/24', '00/00/24', '31/12/2', '29/02/2023', '31/12/0000', '03/12/23', '01/03/2024', '12/02/20245'])(
		'does not accept %s or overwrite the last valid date',
		(value) => {
			const change = jest.fn();
			render(<Field change={change} />);
			typeDate(value);
			fireEvent.blur(field());
			expect(change).not.toHaveBeenCalled();
			expect(field().value).toBe('20/02/2024');
		}
	);

	it('rejects a non-existent or out-of-range day while typing and accepts the corrected date', () => {
		render(<Field />);
		typeDate('30/02/2024');
		expect(field().getAttribute('aria-invalid')).toBe('true');
		expect(field().value).toBe('20/02/2024');
		typeDate('01/03/2024');
		expect(field().value).toBe('20/02/2024');
		typeDate('28/02/2024');
		expect(field().getAttribute('aria-invalid')).toBe('false');
		expect(field().value).toBe('28/02/2024');
	});

	it('honors the reporting day for Today and blocks the shortcut outside the allowed range', async () => {
		const change = jest.fn();
		const today = new Date(2026, 11, 22);
		const { rerender } = render(<DatePicker selected={null} onChange={change} today={today} maxDate={new Date(2026, 11, 21)} />);
		const calendar = await openCalendar();
		expect((calendar.getByText('today') as HTMLButtonElement).disabled).toBe(true);
		rerender(<DatePicker selected={null} onChange={change} today={today} maxDate={today} />);
		fireEvent.click(calendar.getByText('today'));
		expect(change).toHaveBeenCalledWith(today);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('selects a year, month and day without permitting out-of-range selections', async () => {
		render(<Field />);
		const calendar = await openCalendar();
		expect((calendar.getByLabelText('datePicker.next') as HTMLButtonElement).disabled).toBe(true);
		fireEvent.click(calendar.getByText('February 2024'));
		fireEvent.click(calendar.getByText('2024'));
		expect((calendar.getByText('2025') as HTMLButtonElement).disabled).toBe(true);
		fireEvent.click(calendar.getByText('2023'));
		expect((calendar.getByText('Nov') as HTMLButtonElement).disabled).toBe(true);
		fireEvent.click(calendar.getByText('Dec'));
		expect((calendar.getByText('3') as HTMLButtonElement).disabled).toBe(true);
		fireEvent.click(calendar.getByText('4'));
		expect(field().value).toBe('04/12/2023');
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('keeps required dates and allows clearing optional dates', async () => {
		const { rerender } = render(<Field clearable={false} />);
		typeDate('');
		fireEvent.blur(field());
		expect(field().value).toBe('20/02/2024');
		const calendar = await openCalendar();
		expect(calendar.queryByText('datePicker.clear')).toBeNull();
		fireEvent.keyDown(calendar.getByText('February 2024'), { key: 'Escape' });
		expect(screen.queryByRole('dialog')).toBeNull();
		rerender(<Field />);
		fireEvent.click((await openCalendar()).getByText('datePicker.clear'));
		expect(field().value).toBe('');
	});

	it('navigates between months with the arrow keys and dismisses on outside press', async () => {
		render(<Field />);
		const calendar = await openCalendar();
		fireEvent.click(calendar.getByLabelText('datePicker.previous'));
		fireEvent.keyDown(calendar.getByText('20'), { key: 'ArrowRight' });
		expect(document.activeElement).toBe(calendar.getByText('21'));
		fireEvent.pointerDown(document.body);
		expect(screen.queryByRole('dialog')).toBeNull();
	});
});
