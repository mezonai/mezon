import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { formatAudioFileSize, formatAudioTime } from '@mezon/utils';
import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AudioSeekLine } from './AudioSeekLine';
import type { AudioMessageViewProps } from './types';

const splitName = (name: string) => {
	const ending = name.match(/\.[a-z0-9]{1,6}$/i)?.[0] ?? '';
	const tailLength = Math.min(Math.floor(name.length / 2), ending.length + 6);
	return [name.slice(0, name.length - tailLength), name.slice(name.length - tailLength)];
};

export const AudioFileCard: React.FC<AudioMessageViewProps> = ({
	filename,
	size,
	duration,
	cover,
	status,
	onToggle,
	onSeek,
	onDownload,
	quickReaction
}) => {
	const { t } = useTranslation('media');
	const timeRef = useRef<HTMLSpanElement>(null);
	const active = status === 'loading' || status === 'playing' || status === 'paused';
	const [head, tail] = splitName(filename);
	const icon = status === 'error' ? MzIcons20.mzRefresh : status === 'playing' || status === 'loading' ? MzIcons20.mzPause : MzIcons20.mzPlay;
	const label =
		status === 'error' ? t('audioPlayer.retry') : status === 'playing' || status === 'loading' ? t('audioPlayer.pause') : t('audioPlayer.play');
	const details = [duration ? formatAudioTime(duration) : '', formatAudioFileSize(size)].filter(Boolean);

	return (
		<>
			<hr className="opacity-0 w-full" />
			<div
				className="relative flex items-center gap-3 w-[min(100%,400px)] min-h-16 mt-1 py-2.5 pr-2.5 pl-3 rounded-[14px] bg-item-theme border-theme-primary"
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
					className="relative w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-white bg-[var(--button-theme-primary,#5265ec)] bg-cover bg-center overflow-hidden"
					style={cover ? { backgroundImage: `url("${cover}")` } : undefined}
				>
					{cover && <span className="absolute inset-0 bg-black/[0.36]" aria-hidden />}
					{status === 'loading' && (
						<span className="absolute inset-[3px] rounded-full border-[2.5px] border-white/30 border-t-white animate-spin" aria-hidden />
					)}
					<MezonIcon icon={icon} className={`relative ${icon === MzIcons20.mzPlay ? 'ml-0.5' : ''}`} />
				</button>

				<div className="flex-1 min-w-0">
					<p
						className={`flex min-w-0 text-sm leading-5 font-semibold ${active ? 'text-theme-link' : 'text-theme-secondary'}`}
						title={filename}
					>
						<span className="truncate">{head}</span>
						<span className="shrink-0 whitespace-pre">{tail}</span>
					</p>
					{status === 'error' ? (
						<p className="text-[12.5px] leading-[17px] text-[#b42318] dark:text-[#ff9a9a]">{t('audioPlayer.cantPlay')}</p>
					) : active ? (
						<>
							<AudioSeekLine
								active={active}
								duration={duration}
								label={t('audioPlayer.seek', { name: filename })}
								onSeek={onSeek}
								timeRef={timeRef}
							/>
							<span ref={timeRef} className="block text-[12.5px] leading-[17px] text-theme-message tabular-nums">
								{duration ? `0:00 / ${formatAudioTime(duration)}` : '0:00'}
							</span>
						</>
					) : (
						<p className="text-[12.5px] leading-[17px] text-theme-message tabular-nums">
							{details.map((part, index) => (
								<span key={part}>
									{index > 0 && <span className="mx-1 opacity-70">·</span>}
									{part}
								</span>
							))}
						</p>
					)}
				</div>

				<button
					type="button"
					onClick={onDownload}
					aria-label={`${t('audioPlayer.download')}: ${filename}`}
					title={t('audioPlayer.download')}
					className="w-8 h-8 shrink-0 flex items-center justify-center rounded-[9px] text-theme-primary hover:text-theme-secondary bg-item-hover"
				>
					<MezonIcon icon={MzIcons20.mzDownload} />
				</button>
				{quickReaction}
			</div>
		</>
	);
};
