import { selectVoiceRecording } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { BLOB_SINK_MAX_DURATION_MS } from './RecordingSink';
import { sfuCallRecorder } from './callRecorder';
import { detectRecorderCapabilities } from './capabilities';

const RecordGlyph = ({ active }: { active: boolean }) => <MezonIcon icon={active ? MzIcons20.mzStop : MzIcons20.mzRecord} />;

const StalledGlyph = () => <MezonIcon icon={MzIcons16.mzWarning} />;

const BADGE_BUTTON_CLASS =
	'flex size-6 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-black/10 dark:hover:bg-white/[0.12]';

function formatClock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

interface RecordingClockProps {
	startedAt: number | null;
	pausedAt: number | null;
	pausedMs: number;
}

export function recordedElapsedMs({ startedAt, pausedAt, pausedMs }: RecordingClockProps, now: number): number {
	if (!startedAt) return 0;
	return Math.max(0, (pausedAt ?? now) - startedAt - pausedMs);
}

const RecordingClock = memo((props: RecordingClockProps) => {
	const [now, setNow] = useState(() => Date.now());
	const paused = props.pausedAt !== null;
	const [clockPaused, setClockPaused] = useState(paused);

	if (clockPaused !== paused) {
		setClockPaused(paused);
		setNow(Date.now());
	}

	useEffect(() => {
		if (paused) return;
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [paused]);

	return (
		<span className="tabular-nums min-w-[4.75rem]" data-e2e={generateE2eId('clan_page.screen.voice_room.time_record')}>
			REC {formatClock(recordedElapsedMs(props, now))}
		</span>
	);
});

RecordingClock.displayName = 'SfuRecordingClock';

interface RecordingControlProps {
	channelLabel?: string;
	showToggle?: boolean;
}

export const RecordingControl = memo(({ channelLabel, showToggle = true }: RecordingControlProps) => {
	const { t } = useTranslation('channelVoice');
	const recording = useSelector(selectVoiceRecording);

	const capabilities = useMemo(() => detectRecorderCapabilities(), []);
	const isBusy = recording.status === 'starting' || recording.status === 'stopping';
	const isPaused = recording.status === 'paused';
	const isActive = recording.status === 'recording' || isPaused || recording.status === 'starting';
	const canPause = recording.status === 'recording' || isPaused;
	const showBadge = recording.status === 'recording' || isPaused || recording.status === 'stopping';

	const handleToggle = useCallback(() => {
		if (isBusy) return;

		if (isActive) {
			void sfuCallRecorder.stop();
			return;
		}

		void sfuCallRecorder.start({ channelLabel });
	}, [channelLabel, isActive, isBusy]);

	const handlePauseToggle = useCallback(() => {
		if (isPaused) {
			sfuCallRecorder.resume();
			return;
		}
		sfuCallRecorder.pause();
	}, [isPaused]);

	const notes: string[] = [];
	if (recording.deadlineAt) {
		notes.push(t('recording.memoryLimitWarning', { minutes: Math.round(BLOB_SINK_MAX_DURATION_MS / 60000) }));
	}
	if (recording.degraded) {
		notes.push(t('recording.frozenWarning'));
	}

	if (!capabilities.supported) {
		return null;
	}

	const label = isActive ? t('recording.stop') : t('recording.start');
	const pauseLabel = isPaused ? t('recording.resume') : t('recording.pause');

	return (
		<div className="flex gap-1">
			{showToggle && (
				<div
					role="button"
					tabIndex={0}
					aria-label={label}
					aria-pressed={isActive}
					onClick={handleToggle}
					className={`flex items-center cursor-pointer transition-colors ${isBusy ? 'opacity-60 pointer-events-none' : ''} ${
						isActive ? 'text-[#da373c] hover:text-[#a12829]' : 'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]'
					}`}
					data-e2e={generateE2eId('clan_page.screen.voice_room.button.record')}
				>
					<RecordGlyph active={isActive} />
				</div>
			)}

			{showBadge && (
				<div
					className={`flex items-center gap-1 h-8 pl-3 ${canPause ? 'pr-1' : 'pr-3'} rounded-full border text-xs font-semibold select-none whitespace-nowrap ${
						isPaused
							? 'border-[#9a6700] bg-[#efbc3926] text-[#9a6700] dark:border-[#efbc39] dark:text-[#efbc39]'
							: 'border-[#da373c] bg-[#c4362b26] text-[#da373c]'
					}`}
				>
					<div role="status" title={isPaused ? t('recording.paused') : undefined} className="flex items-center gap-1.5">
						{isPaused ? <MezonIcon icon={MzIcons16.mzPause} /> : <span className="h-2 w-2 rounded-full bg-current" />}
						<RecordingClock startedAt={recording.startedAt} pausedAt={recording.pausedAt} pausedMs={recording.pausedMs} />
					</div>
					{!!notes.length && (
						<span className="flex items-center text-[#efbc39]" aria-label={notes.join(' ')}>
							<StalledGlyph />
						</span>
					)}
					{canPause && (
						<>
							<button
								type="button"
								aria-label={pauseLabel}
								title={pauseLabel}
								onClick={handlePauseToggle}
								className={BADGE_BUTTON_CLASS}
								data-e2e={generateE2eId('clan_page.screen.voice_room.button.pause_record')}
							>
								<MezonIcon icon={isPaused ? MzIcons16.mzPlay : MzIcons16.mzPause} />
							</button>
							<button
								type="button"
								aria-label={t('recording.stop')}
								title={t('recording.stop')}
								onClick={handleToggle}
								className={BADGE_BUTTON_CLASS}
								data-e2e={generateE2eId('clan_page.screen.voice_room.button.stop_record')}
							>
								<MezonIcon icon={MzIcons16.mzStop} />
							</button>
						</>
					)}
				</div>
			)}
		</div>
	);
});

RecordingControl.displayName = 'SfuRecordingControl';
