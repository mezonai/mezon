import { selectVoiceUserVolumes, useAppSelector } from '@mezon/store';
import type { SfuRemoteMedia } from '../../types';
import { SfuAudioTrack } from './SfuAudioTrack';
import type { AudioPlaybackBlockedChange, AudioPlaybackFailure } from './audioPlayback';

export const SfuRoomAudioRenderer = ({
	participants,
	mutedParticipantIds,
	sinkId,
	onPlaybackFailure,
	onPlaybackBlockedChange,
	onSinkIdFailure
}: {
	participants: SfuRemoteMedia[];
	mutedParticipantIds: Set<string>;
	sinkId?: string;
	onPlaybackFailure?: AudioPlaybackFailure;
	onPlaybackBlockedChange?: AudioPlaybackBlockedChange;
	onSinkIdFailure?: (sinkId?: string) => void;
}) => {
	const volumes = useAppSelector(selectVoiceUserVolumes);
	return (
		<div className="sr-only" aria-hidden="true">
			{participants.map((participant) =>
				participant.audio ? (
					<SfuAudioTrack
						key={`${participant.id}-${participant.peerId || participant.userId || 'unknown'}-${participant.audio.id}`}
						track={participant.audio}
						volume={participant.userId ? (volumes[participant.userId] ?? 100) / 100 : 1}
						sinkId={sinkId}
						onPlaybackFailure={onPlaybackFailure}
						onBlockedChange={onPlaybackBlockedChange}
						onSinkIdFailure={onSinkIdFailure}
						muted={participant.userId ? mutedParticipantIds.has(participant.userId) : false}
					/>
				) : null
			)}
		</div>
	);
};
