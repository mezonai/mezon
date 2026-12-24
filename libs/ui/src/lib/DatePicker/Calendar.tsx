import {
	addDays,
	addMonths,
	addYears,
	clamp,
	getDaysInMonth,
	isSameDay,
	isSameMonth,
	isSameYear,
	startOfDay,
	startOfMonth,
	startOfWeek,
	startOfYear
} from 'date-fns';
import type { KeyboardEvent } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MezonIcon } from '../mezon-icons';
import { mzArrowDown, mzArrowUp } from '../mezon-icons/16';
import type { DateBounds } from './dateInput';

type CalendarProps = {
	selected: Date | null;
	bounds: DateBounds;
	today?: Date;
	onChange: (date: Date) => void;
	onClear?: () => void;
};

type View = 'days' | 'months' | 'years';
const localeCodes: Record<string, string> = { ukr: 'uk', jpn: 'ja', kr: 'ko', swe: 'sv', blr: 'be' };
const navClass = 'flex size-8 items-center justify-center rounded-full opacity-75 enabled:hover:bg-indigo-500/15 disabled:opacity-30';
const cellClass = 'rounded-xl enabled:hover:bg-indigo-500/15 focus-visible:ring-2 focus-visible:ring-buttonPrimary disabled:opacity-30';

export function Calendar({ selected, bounds, today: currentDay, onChange, onClear }: CalendarProps) {
	const { t, i18n } = useTranslation('common');
	const locale = localeCodes[i18n.language] ?? i18n.language;
	const today = startOfDay(currentDay ?? new Date());
	const [view, setView] = useState<View>('days');
	const [cursor, setCursor] = useState(() => clamp(startOfDay(selected ?? today), bounds));
	const activeCell = useRef<HTMLButtonElement>(null);
	const focusGrid = useRef(false);

	useLayoutEffect(() => {
		if (focusGrid.current) {
			activeCell.current?.focus();
			focusGrid.current = false;
		}
	}, [view, cursor]);

	const showingDays = view === 'days';
	const showingYears = view === 'years';
	const year = cursor.getFullYear();
	const firstYear = year - ((year - 1) % 12);
	const start = showingDays ? startOfMonth(cursor) : addYears(startOfYear(cursor), showingYears ? firstYear - year : 0);
	const movePage = (date: Date, direction: number) =>
		showingDays ? addMonths(date, direction) : addYears(date, direction * (showingYears ? 12 : 1));
	const canChangePage = (pageStart: Date, direction: number) => (direction < 0 ? pageStart > bounds.start : movePage(pageStart, 1) <= bounds.end);
	const title = showingDays
		? cursor.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
		: showingYears
			? `${firstYear} – ${Math.min(firstYear + 11, 9999)}`
			: year;
	const sameCell = showingDays ? isSameDay : showingYears ? isSameYear : isSameMonth;
	const move = showingDays ? addDays : showingYears ? addYears : addMonths;
	const dayFormatter = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
	const count = showingDays ? getDaysInMonth(cursor) : showingYears ? Math.min(12, 10000 - firstYear) : 12;

	const changePage = (direction: number) => {
		// A disabled navigation button loses focus, letting Escape reach the surrounding modal.
		focusGrid.current = !canChangePage(movePage(start, direction), direction);
		setCursor(clamp(movePage(cursor, direction), bounds));
	};

	const selectCell = (date: Date) => {
		if (showingDays) {
			onChange(date);
			return;
		}
		focusGrid.current = true;
		setCursor(clamp(date, bounds));
		setView(showingYears ? 'months' : 'days');
	};

	const handleGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
		const columns = showingDays ? 7 : 3;
		const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
		const step = steps[event.key];
		if (!step) return;
		event.preventDefault();
		event.stopPropagation();
		focusGrid.current = true;
		setCursor(clamp(move(cursor, step), bounds));
	};

	return (
		<>
			<div className="flex items-center justify-between gap-1">
				<button
					type="button"
					className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-base font-semibold hover:bg-indigo-500/10"
					onClick={() => setView(showingDays ? 'months' : showingYears ? 'days' : 'years')}
				>
					<span className="first-letter:uppercase" aria-live="polite">
						{title}
					</span>
					<MezonIcon icon={showingYears ? mzArrowUp : mzArrowDown} className="opacity-60" />
				</button>
				<div className="flex">
					<button
						type="button"
						className={navClass}
						aria-label={t('datePicker.previous')}
						disabled={!canChangePage(start, -1)}
						onClick={() => changePage(-1)}
					>
						<MezonIcon icon={mzArrowUp} />
					</button>
					<button
						type="button"
						className={navClass}
						aria-label={t('datePicker.next')}
						disabled={!canChangePage(start, 1)}
						onClick={() => changePage(1)}
					>
						<MezonIcon icon={mzArrowDown} />
					</button>
				</div>
			</div>
			<div
				className={`my-2 grid h-[clamp(196px,calc(var(--calendar-space,358px)-106px),252px)] ${showingDays ? 'grid-cols-7 grid-rows-7' : 'grid-cols-3 grid-rows-4'}`}
				onKeyDown={handleGridKey}
			>
				{showingDays &&
					Array.from({ length: 7 }, (_, day) => (
						<span key={day} className="flex items-center justify-center text-xs opacity-80">
							{addDays(startOfWeek(start), day).toLocaleDateString(locale, { weekday: 'narrow' })}
						</span>
					))}
				{Array.from({ length: count }, (_, index) => {
					const date = move(start, index);
					const active = sameCell(date, cursor);
					const chosen = selected && sameCell(date, selected);
					const disabled = date > bounds.end || (date < bounds.start && !sameCell(date, bounds.start));
					const text = showingDays ? index + 1 : showingYears ? date.getFullYear() : date.toLocaleDateString(locale, { month: 'short' });
					return (
						<button
							type="button"
							key={date.getTime()}
							ref={active ? activeCell : undefined}
							tabIndex={active ? 0 : -1}
							style={showingDays && index === 0 ? { gridColumnStart: start.getDay() + 1 } : undefined}
							aria-current={showingDays && isSameDay(date, today) ? 'date' : undefined}
							aria-label={showingDays ? dayFormatter.format(date) : undefined}
							aria-pressed={!!chosen}
							disabled={disabled}
							className={`${cellClass} ${chosen ? 'bg-indigo-500/10 font-semibold text-indigo-600 dark:text-indigo-300' : ''}`}
							onClick={() => selectCell(date)}
						>
							{text}
						</button>
					);
				})}
			</div>
			<div className="flex items-center justify-between">
				{onClear && (
					<button type="button" className="rounded-md px-1 py-1.5 hover:underline" onClick={onClear}>
						{t('datePicker.clear')}
					</button>
				)}
				<button
					type="button"
					className="ml-auto rounded-md px-1 py-1.5 font-medium text-indigo-600 enabled:hover:underline disabled:opacity-30 dark:text-indigo-300"
					disabled={today < bounds.start || today > bounds.end}
					onClick={() => onChange(today)}
				>
					{t('today')}
				</button>
			</div>
		</>
	);
}
