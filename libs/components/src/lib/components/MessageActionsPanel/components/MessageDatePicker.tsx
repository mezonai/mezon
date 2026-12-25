import { embedActions, selectDataFormEmbedByMessageId, useAppDispatch } from '@mezon/store';
import { DatePicker } from '@mezon/ui';
import { format, isValid, parseISO } from 'date-fns';
import { useEffect } from 'react';
import { useSelector } from 'react-redux';

type MessageDatePickerProps = {
	messageId: string;
	buttonId: string;
	defaultValue?: string | Date;
	disabled?: boolean;
	label?: string;
};

export function MessageDatePicker({ messageId, buttonId, defaultValue, disabled, label }: MessageDatePickerProps) {
	const dispatch = useAppDispatch();
	const stored = useSelector((state) => selectDataFormEmbedByMessageId(state, messageId)?.[buttonId]);
	const value = typeof stored === 'string' ? stored : defaultValue;
	const date = typeof value === 'string' ? parseISO(value) : value;
	const selected = date && isValid(date) ? date : null;
	const initialValue = selected ? format(selected, 'yyyy-MM-dd') : '';

	useEffect(() => {
		if (stored === undefined && initialValue) {
			dispatch(embedActions.addEmbedValue({ message_id: messageId, data: { id: buttonId, value: initialValue } }));
		}
	}, [buttonId, dispatch, initialValue, messageId, stored]);

	const handleChange = (date: Date | null) => {
		dispatch(embedActions.addEmbedValue({ message_id: messageId, data: { id: buttonId, value: date ? format(date, 'yyyy-MM-dd') : '' } }));
	};

	return (
		<DatePicker
			label={label}
			selected={selected}
			onChange={handleChange}
			onClear={() => handleChange(null)}
			disabled={disabled}
			wrapperClassName="min-w-[156px]"
		/>
	);
}
