import type { ReactNode } from 'react';

export type AudioMessageStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export type AudioMessageViewProps = {
	filename: string;
	size?: number;
	duration?: number;
	cover?: string;
	status: AudioMessageStatus;
	onToggle: () => void;
	onSeek: (seconds: number, relative?: boolean) => void;
	onDownload: () => void;
	posInPopUp?: boolean;
	quickReaction?: ReactNode;
};
