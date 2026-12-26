import type { ReactElement, ReactNode } from 'react';
import { memo } from 'react';
import { ProAvatarFrame } from './ProAvatarFrame';
import { useUserDecor } from './useUserDecor';

export type UserAvatarFrameProps = {
	userId?: string;
	anonymous?: boolean;
	hovered?: boolean;
	className?: string;
	children: ReactNode;
};

const UserAvatarFrameBase = ({ userId, anonymous, hovered, className, children }: UserAvatarFrameProps) => {
	const { frameId } = useUserDecor(userId, { anonymous });

	if (!frameId) {
		return children as ReactElement;
	}

	return (
		<ProAvatarFrame isPro userId="" frameId={frameId} hovered={hovered} className={className}>
			{children}
		</ProAvatarFrame>
	);
};

export const UserAvatarFrame = memo(UserAvatarFrameBase);
