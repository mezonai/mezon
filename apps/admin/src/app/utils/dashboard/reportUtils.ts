import type { ChartDataPoint, UsageMetrics } from '../../pages/dashboard/types';

export const formatDateInput = (date: Date): string => {
	const year = String(date.getFullYear()).padStart(4, '0');
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
};

export const formatUtcDateInput = (date: Date): string => {
	const year = String(date.getUTCFullYear()).padStart(4, '0');
	const month = String(date.getUTCMonth() + 1).padStart(2, '0');
	const day = String(date.getUTCDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
};

export const getCurrentUtcDateInput = (): string => formatUtcDateInput(new Date());

export const parseDateInput = (value: string): Date => {
	const [year, month, day] = value.split('-').map(Number);
	const date = new Date(0);
	date.setFullYear(year, month - 1, day);
	date.setHours(0, 0, 0, 0);
	return date;
};

export const calculateMetrics = (chartData: ChartDataPoint[]): UsageMetrics => {
	if (chartData.length === 0) {
		return {
			totalActiveUsers: '0',
			totalActiveChannels: '0',
			totalMessages: '0'
		};
	}

	const totalActiveUsers = chartData.reduce((sum, day) => sum + day.activeUsers, 0);
	const totalActiveChannels = chartData.reduce((sum, day) => sum + day.activeChannels, 0);
	const totalMessages = chartData.reduce((sum, day) => sum + day.messages, 0);

	return {
		totalActiveUsers: Math.floor(totalActiveUsers).toString(),
		totalActiveChannels: Math.floor(totalActiveChannels).toString(),
		totalMessages: Math.floor(totalMessages).toString()
	};
};

export const getDateRangeFromPreset = (dateRange: string, customStartDate?: string, customEndDate?: string) => {
	if (dateRange === 'custom') {
		const latestUtcDate = getCurrentUtcDateInput();
		const endStr = customEndDate ? (customEndDate > latestUtcDate ? latestUtcDate : customEndDate) : '';
		const boundedStartDate = customStartDate && customStartDate > latestUtcDate ? latestUtcDate : customStartDate;
		const startStr = boundedStartDate && endStr && boundedStartDate > endStr ? endStr : boundedStartDate || '';

		return {
			startStr,
			endStr
		};
	}

	const days = parseInt(dateRange);
	const safeDays = Number.isNaN(days) ? 7 : days;
	const endDate = parseDateInput(getCurrentUtcDateInput());
	const startDate = new Date(endDate);
	startDate.setDate(endDate.getDate() - safeDays + 1);

	return {
		startStr: formatDateInput(startDate),
		endStr: formatDateInput(endDate)
	};
};

export const formatDateRangeText = (dateRange: string, customStartDate?: string, customEndDate?: string): string => {
	if (dateRange === 'custom') {
		if (customStartDate && customEndDate) {
			const start = parseDateInput(customStartDate);
			const end = parseDateInput(customEndDate);
			return `${start.toLocaleDateString('en-GB')} - ${end.toLocaleDateString('en-GB')}`;
		}
		// Incomplete custom range -> show fallback last 7 days
		const endDate = parseDateInput(getCurrentUtcDateInput());
		const startDate = new Date(endDate);
		startDate.setDate(startDate.getDate() - 6);
		return `${startDate.toLocaleDateString('en-GB')} - ${endDate.toLocaleDateString('en-GB')}`;
	}

	const days = parseInt(dateRange);
	const endDate = parseDateInput(getCurrentUtcDateInput());
	const startDate = new Date(endDate);
	const safeDays = Number.isNaN(days) ? 7 : days;
	startDate.setDate(startDate.getDate() - (safeDays - 1));
	return `${startDate.toLocaleDateString('en-GB')} - ${endDate.toLocaleDateString('en-GB')}`;
};

export const calculateAllowedGranularities = (
	dateRange: string,
	customStartDate: string,
	customEndDate: string
): ('daily' | 'weekly' | 'monthly')[] => {
	let days = 0;
	if (dateRange === 'custom') {
		if (!customStartDate || !customEndDate) {
			days = 0; // incomplete custom range
		} else {
			const start = new Date(customStartDate);
			const end = new Date(customEndDate);
			days = Math.max(0, Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);
		}
	} else {
		const parsed = parseInt(dateRange, 10);
		days = Number.isNaN(parsed) ? 0 : parsed;
	}

	if (days === 0) return [];
	if (days < 7) return [];
	if (days <= 7) return ['daily'];
	if (days <= 30) return ['daily', 'weekly'];
	return ['daily', 'weekly', 'monthly'];
};
