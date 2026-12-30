import { usersClanActions } from '@mezon/store';
import { MezonIcon, MzIcons32 } from '@mezon/ui';
import { FOR_1_HOUR_SEC, FOR_24_HOURS_SEC, ONE_MILISECONDS, ONE_MINUTE_MS, generateE2eId } from '@mezon/utils';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';

const MAX_TIMEOUT_MS = 2_147_483_647;

export type BanCountDownProps = {
	banTime: number;
	clanId: string;
	channelId: string;
	userId: string;
};

const getNextTickDelayMs = (leftMs: number): number => {
	const remainingSec = Math.max(1, Math.ceil(leftMs / ONE_MILISECONDS));
	let targetRemainingMs: number;

	if (remainingSec <= 60) {
		targetRemainingMs = (remainingSec - 1) * ONE_MILISECONDS;
	} else if (remainingSec < FOR_1_HOUR_SEC) {
		const roundedMinutes = Math.max(1, Math.round(remainingSec / 60));
		targetRemainingMs = roundedMinutes <= 1 ? ONE_MINUTE_MS : Math.max(ONE_MINUTE_MS, (roundedMinutes * 60 - 31) * ONE_MILISECONDS);
	} else {
		targetRemainingMs = Math.max(ONE_MINUTE_MS, leftMs - ONE_MINUTE_MS);
	}

	const delayMs = leftMs - targetRemainingMs;
	return Math.min(Math.max(1, delayMs), leftMs, MAX_TIMEOUT_MS);
};

export const BanCountDown = ({ banTime, clanId, channelId, userId }: BanCountDownProps) => {
	const dispatch = useDispatch();
	const { t } = useTranslation('common');
	const isPermanentBan = !Number.isFinite(banTime) || banTime <= 0;
	const [, forceTick] = useState(0);

	useEffect(() => {
		if (isPermanentBan) {
			return;
		}

		const liftBanIfExpired = (): boolean => {
			if (banTime - Date.now() <= 0) {
				if (clanId && channelId && userId) {
					dispatch(
						usersClanActions.removeBannedUser({
							clanId,
							channelId,
							userIds: [userId]
						})
					);
				}
				return true;
			}
			forceTick((count) => count + 1);
			return false;
		};

		if (banTime - Date.now() <= 0) {
			liftBanIfExpired();
			return;
		}

		let timerId: ReturnType<typeof setTimeout> | null = null;
		const scheduleNextTick = () => {
			const leftMs = banTime - Date.now();
			if (leftMs <= 0) {
				liftBanIfExpired();
				return;
			}

			const nextDelayMs = getNextTickDelayMs(leftMs);
			timerId = setTimeout(() => {
				if (!liftBanIfExpired()) {
					scheduleNextTick();
				}
			}, nextDelayMs);
		};

		scheduleNextTick();

		const handleVisibilityOrFocus = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
				return;
			}
			if (timerId !== null) {
				clearTimeout(timerId);
				timerId = null;
			}
			if (!liftBanIfExpired()) {
				scheduleNextTick();
			}
		};

		if (typeof window !== 'undefined') {
			window.addEventListener('focus', handleVisibilityOrFocus);
			document.addEventListener('visibilitychange', handleVisibilityOrFocus);
		}

		return () => {
			if (timerId !== null) {
				clearTimeout(timerId);
			}
			if (typeof window !== 'undefined') {
				window.removeEventListener('focus', handleVisibilityOrFocus);
				document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
			}
		};
	}, [banTime, isPermanentBan, clanId, channelId, userId, dispatch]);

	const remainingMs = isPermanentBan ? Infinity : banTime - Date.now();
	if (!isPermanentBan && remainingMs <= 0 && clanId && channelId && userId) {
		return null;
	}

	const remainingSec = isPermanentBan ? Infinity : Math.max(1, Math.ceil(remainingMs / ONE_MILISECONDS));

	let countdownLabel: string | null = null;
	if (!isPermanentBan) {
		if (remainingSec <= 60) {
			countdownLabel = `${remainingSec}s`;
		} else if (remainingSec < FOR_1_HOUR_SEC) {
			countdownLabel = t('timeFormat.timeAgo.minutes', { count: Math.max(1, Math.round(remainingSec / 60)) });
		} else if (remainingSec <= FOR_24_HOURS_SEC) {
			countdownLabel = t('timeFormat.timeAgo.hours', { count: Math.max(1, Math.round(remainingSec / FOR_1_HOUR_SEC)) });
		} else {
			countdownLabel = t('timeFormat.timeAgo.days', { count: Math.max(1, Math.round(remainingSec / FOR_24_HOURS_SEC)) });
		}
	}

	return (
		<div
			className="mz-glass-surface mz-composer-notice relative flex h-12 gap-3 items-center opacity-80 bg-theme-contexify text-theme-primary-active ml-4 mb-4 p-2 w-widthInputViewChannelPermission rounded"
			data-e2e={generateE2eId('mention.banned')}
		>
			<MezonIcon icon={MzIcons32.mzClock} className="text-[#e03c47]" />
			<div className="flex flex-col gap-1 flex-1">
				<span className="leading-[14px] font-semibold text-sm">{t('timeout')}</span>
				<span className="leading-3 text-xs">{t('timeoutDesc')}</span>
			</div>

			<span data-e2e={generateE2eId('mention.banned.time')}>{countdownLabel}</span>
		</div>
	);
};
