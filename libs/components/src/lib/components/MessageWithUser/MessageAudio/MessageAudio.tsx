import type { AudioTrack, AudioTrackKind } from '@mezon/store';
import { getAudioTrackId, selectAudioTrackStatus, selectLearnedAudioDuration, useAppSelector } from '@mezon/store';
import { downloadBlob, getAudioFileExtension, isSoundStickerFile, isVoiceMessageFile } from '@mezon/utils';
import type { ApiMessageAttachment } from 'mezon-js';
import React, { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { getAudioPosition, getCurrentAudioTrackId, holdAudioTrack, seekAudioTrack, toggleAudioTrack } from '../../AudioPlayer/audioPlayer';
import { AudioFileCard } from './AudioFileCard';
import { MessageAudioUI } from './MessageAudioUI';

type MessageAudioProps = {
	attachment: ApiMessageAttachment;
	src: string;
	cover?: string;
	channelId?: string;
	topicId?: string;
	messageId?: string;
	senderName?: string;
	kind?: AudioTrackKind;
	posInPopUp?: boolean;
	/** The row exists but the object is not on the CDN yet. */
	isPresignPending?: boolean;
	quickReaction?: React.ReactNode;
};

function AudioUploadingPill() {
	const { t } = useTranslation('media');
	return (
		<>
			<hr className="opacity-0 w-full" />
			<div className="mt-[10px] flex items-center gap-2 rounded-lg bg-item-theme border-theme-primary px-3 py-3 w-fit">
				<div className="w-4 h-4 border-2 border-textSecondary800 dark:border-textSecondary border-t-transparent rounded-full animate-spin" />
				<span className="text-xs text-theme-primary">{t('attachment.uploading')}</span>
			</div>
		</>
	);
}

export const getAudioTrackKind = (attachment: ApiMessageAttachment): AudioTrackKind =>
	isVoiceMessageFile(attachment.filename) || isSoundStickerFile(attachment.filetype, attachment.filename) ? 'voice' : 'music';

export const MessageAudio: React.FC<MessageAudioProps> = React.memo(
	({ attachment, src, cover, channelId, topicId, messageId, senderName, kind, posInPopUp = false, isPresignPending = false, quickReaction }) => {
		const url = attachment.url || src;
		const id = getAudioTrackId(messageId, url);
		const status = useAppSelector((state) => selectAudioTrackStatus(state, id));
		const learnedDuration = useAppSelector((state) => selectLearnedAudioDuration(state, id));
		const trackKind = kind ?? getAudioTrackKind(attachment);
		const filename = attachment.filename || '';
		const duration = attachment.duration || learnedDuration;

		useEffect(() => holdAudioTrack(id), [id]);

		const track = useMemo<AudioTrack>(
			() => ({
				id,
				url,
				channelId,
				topicId,
				messageId,
				senderName,
				filename,
				size: attachment.size,
				duration: attachment.duration || undefined,
				cover: cover || undefined,
				kind: trackKind
			}),
			[id, url, channelId, topicId, messageId, senderName, filename, attachment.size, attachment.duration, cover, trackKind]
		);

		const handleToggle = useCallback(() => {
			if (src) toggleAudioTrack(track, src);
		}, [src, track]);

		const handleSeek = useCallback(
			(seconds: number, relative?: boolean) => {
				if (getCurrentAudioTrackId() !== id) return;
				seekAudioTrack(id, relative ? getAudioPosition() + seconds : seconds);
			},
			[id]
		);

		const handleDownload = useCallback(async () => {
			try {
				const res = await fetch(src);
				if (!res.ok) throw new Error('Cannot fetch file');
				const blob = await res.blob();
				downloadBlob(blob, filename || `audio-file.${getAudioFileExtension(blob.type, src)}`);
			} catch (err) {
				console.error('Download failed:', err);
			}
		}, [filename, src]);

		if (isPresignPending) {
			return <AudioUploadingPill />;
		}

		const View = trackKind === 'voice' ? MessageAudioUI : AudioFileCard;
		return (
			<View
				filename={filename}
				size={attachment.size}
				duration={duration}
				cover={track.cover}
				status={status}
				onToggle={handleToggle}
				onSeek={handleSeek}
				onDownload={handleDownload}
				posInPopUp={posInPopUp}
				quickReaction={quickReaction}
			/>
		);
	}
);
