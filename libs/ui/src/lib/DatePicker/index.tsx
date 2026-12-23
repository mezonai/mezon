import {
	FloatingFocusManager,
	FloatingPortal,
	autoUpdate,
	flip,
	offset,
	shift,
	size,
	useClick,
	useDismiss,
	useFloating,
	useInteractions,
	useRole
} from '@floating-ui/react';
import { format, isValid } from 'date-fns';
import type { ChangeEvent } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MezonIcon } from '../mezon-icons';
import { mzCalendar } from '../mezon-icons/20';
import { Calendar } from './Calendar';
import { DATE_FORMAT, dateBounds, formatDraft, parseDraft } from './dateInput';

const pickerColors =
	'border-[color:var(--border-primary,#d1d5db)] text-[color:var(--text-secondary,#111827)] dark:border-[color:var(--border-primary,#4d4f52)] dark:text-[color:var(--text-secondary,#f3f4f6)]';

type DatePickerProps = {
	selected: Date | null;
	onChange: (date: Date) => void;
	onClear?: () => void;
	commitOnEnter?: boolean;
	minDate?: Date;
	maxDate?: Date;
	today?: Date;
	label?: string;
	wrapperClassName?: string;
	disabled?: boolean;
};

export default function DatePicker({
	selected,
	onChange,
	onClear,
	commitOnEnter,
	minDate,
	maxDate,
	today,
	label,
	wrapperClassName,
	disabled
}: DatePickerProps) {
	const { t } = useTranslation('common');
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState<string | null>(null);
	const [invalid, setInvalid] = useState(false);
	const bounds = dateBounds(minDate, maxDate);
	const value = selected && isValid(selected) ? format(selected, DATE_FORMAT) : '';
	const { refs, floatingStyles, context } = useFloating({
		open,
		onOpenChange: setOpen,
		placement: 'bottom-end',
		strategy: 'fixed',
		middleware: [
			offset(8),
			flip({ padding: 8 }),
			size({
				padding: 8,
				apply({ availableHeight, elements }) {
					elements.floating.style.setProperty('--calendar-space', `${availableHeight}px`);
				}
			}),
			shift({ padding: 8, crossAxis: true })
		],
		whileElementsMounted: autoUpdate
	});
	const { getReferenceProps, getFloatingProps } = useInteractions([useClick(context), useDismiss(context), useRole(context)]);

	const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
		const input = event.currentTarget;
		const next = formatDraft(input.value, input.selectionStart !== input.value.length);
		const date = next?.length === 10 ? parseDraft(next, bounds) : null;
		if (next === null || (next.length === 10 && !date)) {
			setInvalid(true);
			return;
		}
		setInvalid(false);
		setDraft(next);
		if (commitOnEnter) return;
		if (date) onChange(date);
		if (!next && value) onClear?.();
	};

	const finishInput = () => {
		if (!commitOnEnter && draft?.length === 8 && !invalid) {
			const date = parseDraft(draft, bounds);
			if (date) onChange(date);
		}
		setDraft(null);
		setInvalid(false);
	};

	const chooseDate = (date: Date | null) => {
		setDraft(null);
		setInvalid(false);
		if (date) onChange(date);
		else onClear?.();
		setOpen(false);
	};

	return (
		<div
			className={`relative min-w-0 ${wrapperClassName ?? ''}`}
			ref={refs.setPositionReference}
			onKeyDown={(event) => {
				// Enter should operate the picker without submitting the surrounding modal.
				if (event.key === 'Enter') event.stopPropagation();
			}}
		>
			<input
				type="text"
				inputMode="numeric"
				autoComplete="off"
				placeholder="DD/MM/YYYY"
				aria-label={label ?? t('datePicker.date')}
				aria-invalid={invalid}
				disabled={disabled}
				value={draft ?? value}
				onFocus={(event) => event.currentTarget.select()}
				onChange={handleInput}
				onBlur={finishInput}
				onKeyDown={(event) => {
					if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
					event.preventDefault();
					if (commitOnEnter && draft !== null) {
						const date = parseDraft(draft, bounds);
						if (invalid || (draft && !date)) {
							setInvalid(true);
							return;
						}
						chooseDate(date);
					}
					event.currentTarget.blur();
				}}
				className={`${pickerColors} w-full min-w-0 rounded-lg border bg-[color:var(--theme-input,#fff)] py-2 pl-3 pr-10 text-sm tabular-nums outline-none focus:ring-1 focus:ring-buttonPrimary aria-[invalid=true]:!ring-2 aria-[invalid=true]:!ring-red-500 disabled:opacity-50 dark:bg-[color:var(--theme-input,#1e1f22)]`}
			/>
			<button
				type="button"
				ref={refs.setReference}
				{...getReferenceProps()}
				disabled={disabled}
				aria-label={t('datePicker.calendar')}
				className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-lg text-[color:var(--mz-icon,#80848e)] hover:text-buttonPrimary focus-visible:ring-2 focus-visible:ring-buttonPrimary disabled:opacity-50"
			>
				<MezonIcon icon={mzCalendar} />
			</button>
			{open && (
				<FloatingPortal>
					<FloatingFocusManager context={context} modal={false}>
						<div
							ref={refs.setFloating}
							style={floatingStyles}
							data-floating-dropdown="true"
							{...getFloatingProps({
								'aria-label': label ?? t('datePicker.calendar'),
								onClick: (event) => event.stopPropagation()
							})}
							className={`${pickerColors} mz-glass-elevated z-[10001] w-[320px] max-w-[calc(100vw-16px)] max-h-[calc(100dvh-16px)] overflow-y-auto rounded-3xl border [background:var(--bg-surface,#fff)] p-3 text-sm shadow-xl dark:[background:var(--bg-surface,#2b2d31)]`}
						>
							<Calendar
								selected={value ? selected : null}
								bounds={bounds}
								today={today}
								onChange={chooseDate}
								onClear={onClear && (() => chooseDate(null))}
							/>
						</div>
					</FloatingFocusManager>
				</FloatingPortal>
			)}
		</div>
	);
}
