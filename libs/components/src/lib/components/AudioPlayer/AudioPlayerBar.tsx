import type { AudioTrack } from '@mezon/store';
import {
	selectAudioBarTrack,
	selectAudioMuted,
	selectAudioTrackStatus,
	selectAudioVolume,
	selectLearnedAudioDuration,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { isVoiceMessageFile } from '@mezon/utils';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AudioSeekLine } from '../MessageWithUser/MessageAudio/AudioSeekLine';
import { selectInCall } from './AudioPlayerSession';
import { setAudioBarRoom } from './audioBarRoom';
import { getAudioPosition, seekAudioTrack, setAudioVolume, stopAudioPlayer, toggleAudioMuted, toggleAudioTrack } from './audioPlayer';
import { useAudioMediaSession } from './useAudioMediaSession';
import { formatAudioProgress } from './useAudioProgress';

const BUTTON_CLASS =
	'relative z-[2] flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-theme-primary hover:text-theme-secondary bg-item-hover';

const PLACE_CLASS: Record<string, string> = {
	thread: 'xl:left-[344px] xl:right-[var(--mz-thread-panel-w,510px)] xl:w-auto',
	topic: 'xl:left-[344px] xl:right-[var(--mz-topic-panel-w,500px)] xl:w-auto',
	stream: 'xl:left-[344px] xl:right-[var(--mz-stream-panel-w,500px)] xl:w-auto'
};

const AudioBarVolume = () => {
	const { t } = useTranslation('channelStream');
	const volume = useAppSelector(selectAudioVolume);
	const muted = useAppSelector(selectAudioMuted);
	const label = muted ? t('unmute') : t('mute');
	const volumeBefore = useRef(volume);
	const keepVolume = () => {
		volumeBefore.current = volume;
	};

	return (
		<div className="group/volume relative z-20 hidden shrink-0 [@container(min-width:720px)]:block">
			<button type="button" className={BUTTON_CLASS} title={label} aria-label={label} onClick={toggleAudioMuted}>
				<MezonIcon icon={muted ? MzIcons20.mzSpeakerOff : volume < 0.5 ? MzIcons20.mzSpeakerLow : MzIcons20.mzSpeaker} />
			</button>
			<div className="invisible absolute right-0 top-full pt-1 transition-[visibility] delay-300 duration-0 group-hover/volume:visible group-hover/volume:delay-0 group-has-[:focus-visible]/volume:visible group-has-[:focus-visible]/volume:delay-0">
				<div className="mz-glass-elevated border-theme-primary bg-theme-contexify flex h-9 items-center rounded-xl px-3 shadow-lg">
					<input
						type="range"
						min="0"
						max="1"
						step="0.01"
						value={muted ? 0 : volume}
						onPointerDown={keepVolume}
						onKeyDown={(event) => !event.repeat && keepVolume()}
						onChange={(event) => {
							const next = Number(event.target.value);
							setAudioVolume(next || volumeBefore.current, !next);
						}}
						aria-label={t('volume')}
						className="h-1 w-24 cursor-pointer accent-[var(--button-theme-primary,#5265ec)]"
					/>
				</div>
			</div>
		</div>
	);
};

const AudioBar = ({ track, sidePanel }: { track: AudioTrack; sidePanel: string }) => {
	const { t } = useTranslation(['media', 'common', 'clanSettings']);
	const status = useAppSelector((state) => selectAudioTrackStatus(state, track.id));
	const learnedDuration = useAppSelector((state) => selectLearnedAudioDuration(state, track.id));
	const inCall = useAppSelector(selectInCall);
	const [brokenCover, setBrokenCover] = useState<string>();
	const timeRef = useRef<HTMLSpanElement>(null);
	const failed = status === 'error';
	const playing = status === 'playing' || status === 'loading';
	const active = playing || status === 'paused';
	const duration = track.duration || learnedDuration;
	const isVoice = track.kind === 'voice';
	const voiceTitle = isVoiceMessageFile(track.filename) ? t('audioPlayer.voiceMessage') : t('clanSettings:sidebar.items.voiceStickers');
	const title = isVoice ? voiceTitle : track.filename || t('audioPlayer.voiceMessage');
	const detail = (isVoice && track.senderName) || track.place;
	const label = failed ? t('audioPlayer.retry') : playing ? t('audioPlayer.pause') : t('audioPlayer.play');

	useLayoutEffect(() => {
		setAudioBarRoom(true);
		return () => setAudioBarRoom(false);
	}, []);

	useAudioMediaSession({ track, title, artist: detail, duration, playing, shown: playing || (status === 'paused' && !inCall) });

	return (
		<div
			role="region"
			aria-label={title}
			data-side-panel={sidePanel}
			className={`mz-audio-bar fixed top-[var(--mobile-open-app-banner-offset,0px)] right-0 z-30 flex h-11 w-full items-center gap-0.5 bg-theme-chat px-1.5 [container-type:inline-size] md:w-widthThumnailAttachment ${PLACE_CLASS[sidePanel] ?? ''}`}
		>
			<div
				aria-hidden="true"
				className="mz-topbar-glass-bg mz-glass-surface mz-glass-bar pointer-events-none absolute inset-0 rounded-[inherit]"
			/>
			<button type="button" className={BUTTON_CLASS} title={label} aria-label={`${label}: ${title}`} onClick={() => toggleAudioTrack(track)}>
				{status === 'loading' && (
					<span className="absolute inset-0.5 animate-spin rounded-full border-2 border-transparent border-t-current" aria-hidden />
				)}
				<MezonIcon icon={failed ? MzIcons20.mzRefresh : playing ? MzIcons20.mzPause : MzIcons20.mzPlay} />
			</button>
			<div className="relative z-[2] mx-1.5 flex min-w-0 flex-1 items-center gap-2 px-2">
				{track.cover && track.cover !== brokenCover ? (
					<img src={track.cover} alt="" onError={() => setBrokenCover(track.cover)} className="h-6 w-6 shrink-0 rounded-md object-cover" />
				) : (
					<span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--button-theme-primary,#5265ec)] text-white">
						<MezonIcon icon={isVoice ? MzIcons16.mzMic : MzIcons16.mzMusic} />
					</span>
				)}
				<span className="truncate text-sm font-semibold text-theme-secondary" title={title}>
					{title}
				</span>
				{failed ? (
					<span className="shrink-0 text-[13px] text-[#b42318] dark:text-[#ff9a9a]">{t('audioPlayer.cantPlayShort')}</span>
				) : (
					detail && (
						<span
							className={`min-w-0 max-w-[50%] shrink-0 truncate text-[13px] text-theme-message ${isVoice ? '' : 'hidden [@container(min-width:720px)]:block'}`}
							title={detail}
						>
							{detail}
						</span>
					)
				)}
			</div>
			{!failed && (
				<span ref={timeRef} className="relative z-[2] mr-2 shrink-0 text-[13px] tabular-nums text-theme-message">
					{formatAudioProgress(0, duration || 0)}
				</span>
			)}
			<AudioBarVolume />
			<button type="button" className={BUTTON_CLASS} title={t('common:close')} aria-label={t('common:close')} onClick={stopAudioPlayer}>
				<MezonIcon icon={MzIcons20.mzClose} />
			</button>
			{active && (
				<AudioSeekLine
					key={track.id}
					active
					duration={duration}
					label={t('audioPlayer.seek', { name: title })}
					onSeek={(seconds, relative) => seekAudioTrack(track.id, relative ? getAudioPosition() + seconds : seconds)}
					timeRef={timeRef}
					showTimeAtPointer
					className="mz-audio-bar-line absolute inset-x-0 bottom-0 z-[3] flex h-2 items-end"
					trackClassName="h-[3px] bg-[var(--border-primary)] peer-hover:h-1.5"
					knobClassName="hidden"
				/>
			)}
		</div>
	);
};

export const AudioPlayerBar = ({ sidePanel }: { sidePanel: string }) => {
	const track = useAppSelector(selectAudioBarTrack);
	return track ? <AudioBar track={track} sidePanel={sidePanel} /> : null;
};
