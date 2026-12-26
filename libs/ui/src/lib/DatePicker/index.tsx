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
	/** Clear the submitted value while keeping invalid input visible for correction. */
	clearOnInvalidInput?: boolean;
	onRangeError?: (date: Date | null) => void;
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
	clearOnInvalidInput,
	onRangeError,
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
	const [composition, setComposition] = useState<string | null>(null);
	const [invalid, setInvalid] = useState(false);
	const bounds = dateBounds(minDate, maxDate);
	const value = selected && isValid(selected) ? format(selected, DATE_FORMAT) : '';
	const clearInvalidSelection = clearOnInvalidInput && !commitOnEnter && !!onClear;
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

	const inRange = (date: Date) => date >= bounds.start && date <= bounds.end;

	const checkRange = (date: Date | null) => {
		const outOfRange = date && !inRange(date);
		if (outOfRange || invalid) onRangeError?.(outOfRange ? date : null);
		return outOfRange ? null : date;
	};

	const handleInput = (input: HTMLInputElement) => {
		const next = formatDraft(input.value, input.selectionStart !== input.value.length);
		if (next === null && !clearInvalidSelection) {
			setInvalid(true);
			return;
		}
		setDraft(next ?? input.value);
		const date = checkRange(next?.length === 10 ? parseDraft(next) : null);
		setInvalid(next === null || (next.length === 10 && !date));
		if (commitOnEnter) return;
		if (date) onChange(date);
		else if (value && (!next || clearInvalidSelection)) onClear?.();
	};

	const resetInput = () => {
		setComposition(null);
		setDraft(null);
		setInvalid(false);
		if (invalid) onRangeError?.(null);
	};

	const finishInput = () => {
		const shortDate = !commitOnEnter && draft?.length === 8 && !invalid ? parseDraft(draft) : null;
		if (shortDate && inRange(shortDate)) {
			onChange(shortDate);
		} else if (clearInvalidSelection && draft && !value) {
			setInvalid(true);
			return;
		}
		resetInput();
	};

	const chooseDate = (date: Date | null) => {
		resetInput();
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
				value={composition ?? draft ?? value}
				onFocus={(event) => event.currentTarget.select()}
				onCompositionStart={(event) => setComposition(event.currentTarget.value)}
				onCompositionEnd={(event) => {
					setComposition(null);
					handleInput(event.currentTarget);
				}}
				onChange={(event) => {
					if (composition !== null || (event.nativeEvent as InputEvent).isComposing) {
						setComposition(event.currentTarget.value);
						if (clearInvalidSelection && value) onClear();
						return;
					}
					handleInput(event.currentTarget);
				}}
				onBlur={finishInput}
				onKeyDown={(event) => {
					if (event.key !== 'Enter' || composition !== null || event.nativeEvent.isComposing) return;
					event.preventDefault();
					if (invalid) return;
					if (draft !== null && (commitOnEnter || draft.length === 8)) {
						const date = checkRange(parseDraft(draft));
						if (draft && !date) {
							setInvalid(true);
							return;
						}
						if (commitOnEnter) chooseDate(date);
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
