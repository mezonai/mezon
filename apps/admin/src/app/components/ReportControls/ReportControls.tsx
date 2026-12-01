import { DatePickerWrapper } from '@mezon/components';
import { useTranslation } from 'react-i18next';
import { formatDateInput, parseDateInput } from '../../utils/dashboard/reportUtils';
import Button from '../controls/Button';
import SelectControl from '../controls/SelectControl';

export type Granularity = 'daily' | 'weekly' | 'monthly';

interface Props {
	dateRange: string;
	setDateRange: (v: string) => void;
	customStartDate: string;
	setCustomStartDate: (v: string) => void;
	customEndDate: string;
	setCustomEndDate: (v: string) => void;
	periodFilter: Granularity;
	setPeriodFilter: (v: Granularity) => void;
	allowedGranularities: Granularity[];
	onRun: () => void;
	onReset: () => void;
	onDateRangeChange?: (v: string) => void;
}

export default function ReportControls({
	dateRange,
	setDateRange,
	customStartDate,
	setCustomStartDate,
	customEndDate,
	setCustomEndDate,
	periodFilter,
	setPeriodFilter,
	allowedGranularities,
	onRun,
	onReset,
	onDateRangeChange
}: Props) {
	const { t } = useTranslation('dashboard');

	const handleStartDateChange = (date: Date) => {
		const v = formatDateInput(date);
		setCustomStartDate(v);
		if (customEndDate && v > customEndDate) setCustomEndDate(v);
	};

	const handleEndDateChange = (date: Date) => {
		const v = formatDateInput(date);
		setCustomEndDate(v);
		if (customStartDate && v < customStartDate) setCustomStartDate(v);
	};

	return (
		<div className="bg-white dark:bg-[#2b2d31] p-6 rounded-lg border dark:border-[#4d4f52]">
			<div className="flex flex-wrap gap-4 items-end">
				<div>
					<h2 className="text-xl font-semibold mb-1">{t('reportControls.timePeriod')}</h2>
					<SelectControl
						value={dateRange}
						onChange={(val) => {
							setDateRange(val);
							if (onDateRangeChange) onDateRangeChange(val);
							if (val === 'custom') {
								const today = formatDateInput(new Date());
								setCustomStartDate(customStartDate || today);
								setCustomEndDate(customEndDate || today);
							}
						}}
						options={[
							{ value: '7', label: t('reportControls.last7Days') },
							{ value: '30', label: t('reportControls.last30Days') },
							{ value: '90', label: t('reportControls.last90Days') },
							{ value: 'custom', label: t('reportControls.customDateRange') }
						]}
						className="w-full sm:w-[200px] px-3 py-2 border dark:border-[#4d4f52] bg-white dark:bg-[#1e1f22] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
					/>
				</div>

				{dateRange === 'custom' && (
					<>
						<div>
							<label className="block text-sm font-medium dark:text-textSecondary mb-2">{t('reportControls.startDate')}</label>
							<DatePickerWrapper
								selected={customStartDate ? parseDateInput(customStartDate) : new Date()}
								onChange={handleStartDateChange}
								dateFormat="yyyy-MM-dd"
								maxDate={customEndDate ? parseDateInput(customEndDate) : new Date()}
								className="px-3 py-2 border dark:border-[#4d4f52] bg-white dark:bg-[#1e1f22] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
							/>
						</div>
						<div>
							<label className="block text-sm font-medium dark:text-textSecondary mb-2">{t('reportControls.endDate')}</label>
							<DatePickerWrapper
								selected={customEndDate ? parseDateInput(customEndDate) : new Date()}
								onChange={handleEndDateChange}
								dateFormat="yyyy-MM-dd"
								minDate={customStartDate ? parseDateInput(customStartDate) : undefined}
								maxDate={new Date()}
								className="px-3 py-2 border dark:border-[#4d4f52] bg-white dark:bg-[#1e1f22] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
							/>
						</div>
					</>
				)}

				<div>
					{allowedGranularities.length > 0 && (
						<div>
							<h2 className="text-xl font-semibold mb-1">{t('reportControls.rangeType')}</h2>
							<SelectControl
								value={periodFilter}
								onChange={(val) => setPeriodFilter(val as Granularity)}
								options={allowedGranularities.map((g) => ({ value: g, label: t(`reportControls.${g}`) }))}
								className="w-full sm:w-[200px] px-3 py-2 border dark:border-[#4d4f52] bg-white dark:bg-[#1e1f22] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
							/>
						</div>
					)}
				</div>

				<Button onClick={onRun}>{t('reportControls.runReport')}</Button>
				<Button onClick={onReset}>{t('reportControls.reset')}</Button>
			</div>
		</div>
	);
}
