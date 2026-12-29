import { isValid, parse, parseISO, startOfDay } from 'date-fns';

export const DATE_FORMAT = 'dd/MM/yyyy';

export const dateBounds = (minDate?: Date, maxDate?: Date) => ({
	start: minDate ? startOfDay(minDate) : parseISO('0001-01-01'),
	end: maxDate ? startOfDay(maxDate) : parseISO('9999-12-31')
});

export type DateBounds = ReturnType<typeof dateBounds>;

// Insert separators only when the next digit arrives so Backspace can remove them.
export function formatDraft(value: string, editingPart: boolean) {
	const text = value.replace(/^(\d{2})(?=\d)/, '$1/').replace(/^(\d{2}\/\d{2})(?=\d)/, '$1/');
	// A day or month may be temporarily incomplete while replacing that part of an existing date.
	const pattern = editingPart ? /^\d{0,2}\/\d{0,2}(?:\/\d{0,4})?$/ : /^\d{0,2}$|^\d{2}\/\d{0,2}$|^\d{2}\/\d{2}\/\d{0,4}$/;
	if (!pattern.test(text)) return null;

	const [day, month] = text.split('/');
	// When editing in place, the remaining digit may be the units digit.
	if (!editingPart && (Number(day[0]) > 3 || (month && Number(month[0]) > 1))) return null;
	if (day === '00' || Number(day) > 31) return null;
	if (month && (month === '00' || Number(month) > 12)) return null;
	return text;
}

export function parseDraft(value: string) {
	if (!/^\d{2}\/\d{2}\/(\d{2}|\d{4})$/.test(value)) return null;
	const date = parse(value, value.length === 8 ? 'dd/MM/yy' : DATE_FORMAT, new Date());
	return isValid(date) ? date : null;
}
