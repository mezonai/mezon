import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { formatAudioFileSize, formatAudioTime } from '@mezon/utils';
import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AudioSeekLine } from './AudioSeekLine';
import type { AudioMessageViewProps } from './types';

export const MessageAudioUI: React.FC<AudioMessageViewProps> = ({
	filename,
	size,
	duration,
	status,
	onToggle,
	onSeek,
	onDownload,
	posInPopUp = false,
	quickReaction
}) => {
	const { t } = useTranslation('media');
	const timeRef = useRef<HTMLSpanElement>(null);
	const active = status === 'loading' || status === 'playing' || status === 'paused';
	const playing = status === 'playing' || status === 'loading';
	const label = status === 'error' ? t('audioPlayer.retry') : playing ? t('audioPlayer.pause') : t('audioPlayer.play');
	const idleText = status === 'error' ? t('audioPlayer.cantPlayShort') : duration ? formatAudioTime(duration) : formatAudioFileSize(size);

	return (
		<>
			<hr className="opacity-0 w-full" />
			<div
				className={`relative inline-flex items-center justify-between gap-3 bg-bgSelectItem text-white rounded-full py-1.5 pl-1.5 pr-3.5
		${posInPopUp ? ' items-end rounded-none rounded-t-md min-w-48' : 'w-[max(31%,18rem)] max-w-full shrink-0'}`}
				data-status={status}
			>
				<button
					type="button"
					onClick={onToggle}
					onKeyDown={(event) => {
						if (!active || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
						event.preventDefault();
						onSeek(event.key === 'ArrowLeft' ? -5 : 5, true);
					}}
					aria-label={`${label}: ${filename}`}
					title={label}
					className="relative w-6 h-6 shrink-0 flex items-center justify-center bg-white rounded-full text-bgSelectItem hover:bg-blue-50 transition-colors"
				>
					{status === 'loading' && (
						<span className="absolute -inset-0.5 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden />
					)}
					{status === 'error' ? (
						<MezonIcon icon={MzIcons16.mzRefresh} />
					) : playing ? (
						<MezonIcon icon={MzIcons16.mzPause} />
					) : (
						<MezonIcon icon={MzIcons16.mzPlay} className="ml-0.5" />
					)}
				</button>

				{active ? (
					<span ref={timeRef} className="text-sm whitespace-nowrap tabular-nums">
						{duration ? `0:00 / ${formatAudioTime(duration)}` : '0:00'}
					</span>
				) : (
					<span className="text-sm whitespace-nowrap tabular-nums">{idleText}</span>
				)}

				<div className="relative flex-1 flex items-center min-w-0">
					{active ? (
						<AudioSeekLine
							active={active}
							duration={duration}
							label={t('audioPlayer.seek', { name: filename })}
							onSeek={onSeek}
							timeRef={timeRef}
							trackClassName="h-1 rounded-[3px] bg-white/30"
							fillClassName="bg-white"
							knobClassName="bg-white"
							focusClassName="peer-focus-visible:outline-white"
						/>
					) : (
						<span className="relative block w-full h-1 rounded-full bg-white/30">
							<span className="absolute left-0 top-1/2 -ml-1 -mt-[5px] w-2.5 h-2.5 rounded-full bg-white" />
						</span>
					)}
				</div>

				<button type="button" onClick={onDownload} aria-label={`${t('audioPlayer.download')}: ${filename}`} title={t('audioPlayer.download')}>
					<MezonIcon icon={MzIcons20.mzDownload} />
				</button>
				{quickReaction}
			</div>
		</>
	);
};
