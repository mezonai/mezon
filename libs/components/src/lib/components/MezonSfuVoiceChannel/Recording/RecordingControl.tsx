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

function formatClock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

const RecordingClock = memo(({ startedAt }: { startedAt: number | null }) => {
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, []);

	return (
		<span className="tabular-nums min-w-[4.75rem]" data-e2e={generateE2eId('clan_page.screen.voice_room.time_record')}>
			REC {formatClock(startedAt ? now - startedAt : 0)}
		</span>
	);
});

RecordingClock.displayName = 'SfuRecordingClock';

interface RecordingControlProps {
	channelLabel?: string;
}

export const RecordingControl = memo(({ channelLabel }: RecordingControlProps) => {
	const { t } = useTranslation('channelVoice');
	const recording = useSelector(selectVoiceRecording);

	const capabilities = useMemo(() => detectRecorderCapabilities(), []);
	const isBusy = recording.status === 'starting' || recording.status === 'stopping';
	const isActive = recording.status === 'recording' || recording.status === 'starting';
	const showBadge = recording.status === 'recording' || recording.status === 'stopping';

	const handleToggle = useCallback(() => {
		if (isBusy) return;

		if (isActive) {
			void sfuCallRecorder.stop();
			return;
		}

		void sfuCallRecorder.start({ channelLabel });
	}, [channelLabel, isActive, isBusy]);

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

	return (
		<div className="flex gap-1">
			<div
				role="button"
				tabIndex={0}
				aria-label={label}
				aria-pressed={isActive}
				onClick={handleToggle}
				className={`flex items-center cursor-pointer transition-colors ${isBusy ? 'opacity-60 pointer-events-none' : ''} ${
					isActive ? 'text-[var(--mz-danger)] hover:opacity-85' : 'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]'
				}`}
				data-e2e={generateE2eId('clan_page.screen.voice_room.button.record')}
			>
				<RecordGlyph active={isActive} />
			</div>

			{showBadge && (
				<div
					role="status"
					className="flex items-center gap-1.5 px-2 py-1 rounded-full border border-[var(--mz-danger)] bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-xs font-semibold text-[var(--mz-danger)] select-none whitespace-nowrap"
				>
					<span className="h-2 w-2 rounded-full bg-current" />
					<RecordingClock startedAt={recording.startedAt} />
					{!!notes.length && (
						<span className="flex items-center text-[var(--mz-idle)]" aria-label={notes.join(' ')}>
							<StalledGlyph />
						</span>
					)}
				</div>
			)}
		</div>
	);
});

RecordingControl.displayName = 'SfuRecordingControl';
