import type { AvatarFrameId } from '@mezon/utils';
import { avatarFrameUrl, defaultAvatarFrameForUser } from '@mezon/utils';
import type { CSSProperties, PointerEvent, ReactElement, ReactNode } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type ProAvatarFrameProps = {
	isPro: boolean;
	userId: string;
	frameId?: AvatarFrameId;
	animated?: boolean;
	hovered?: boolean;
	className?: string;
	children: ReactNode;
};

type FrameProps = {
	frameId: AvatarFrameId;
	hovered?: boolean;
	className?: string;
	children: ReactNode;
};

const FRAME_OVERLAY_STYLE: CSSProperties = {
	width: '125%',
	height: '125%',
	left: '-12.5%',
	top: '-12.5%'
};

const FRAME_HIDDEN_STYLE: CSSProperties = { ...FRAME_OVERLAY_STYLE, visibility: 'hidden' };

const FRAME_IMG_CLASS = 'absolute pointer-events-none select-none max-w-none';

const HOVER_INTENT_MS = 150;

const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

const wrapperClassName = (className?: string) => (className ? `relative shrink-0 w-fit ${className}` : 'relative shrink-0 w-fit');

const AnimatedFrame = ({ frameId, className, children }: FrameProps) => {
	const frameSrc = useMemo(() => avatarFrameUrl(frameId, !prefersReducedMotion()), [frameId]);

	return (
		<div className={wrapperClassName(className)}>
			{children}
			<img
				src={frameSrc}
				alt=""
				aria-hidden
				draggable={false}
				loading="lazy"
				decoding="async"
				className={FRAME_IMG_CLASS}
				style={FRAME_OVERLAY_STYLE}
			/>
		</div>
	);
};

const HoverFrame = ({ frameId, hovered: externalHovered, className, children }: FrameProps) => {
	const [pointerHovered, setHovered] = useState(false);
	const [externalReady, setExternalReady] = useState(false);
	const hovered = pointerHovered || externalReady;
	const [loadedAnimatedSrc, setLoadedAnimatedSrc] = useState<string | null>(null);
	const intentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const staticSrc = useMemo(() => avatarFrameUrl(frameId, false), [frameId]);
	const animatedSrc = useMemo(() => avatarFrameUrl(frameId, true), [frameId]);

	const clearIntent = useCallback(() => {
		if (intentTimer.current) {
			clearTimeout(intentTimer.current);
			intentTimer.current = null;
		}
	}, []);

	const handlePointerEnter = useCallback(
		(event: PointerEvent<HTMLDivElement>) => {
			if (event.pointerType !== 'mouse' || prefersReducedMotion()) {
				return;
			}
			clearIntent();
			intentTimer.current = setTimeout(() => {
				intentTimer.current = null;
				setHovered(true);
			}, HOVER_INTENT_MS);
		},
		[clearIntent]
	);

	const handlePointerLeave = useCallback(() => {
		clearIntent();
		setHovered(false);
	}, [clearIntent]);

	const handleAnimatedLoad = useCallback(() => {
		setLoadedAnimatedSrc(animatedSrc);
	}, [animatedSrc]);

	useEffect(() => clearIntent, [clearIntent]);

	useEffect(() => {
		if (!externalHovered || prefersReducedMotion()) {
			return;
		}
		const timer = setTimeout(() => setExternalReady(true), HOVER_INTENT_MS);
		return () => {
			clearTimeout(timer);
			setExternalReady(false);
		};
	}, [externalHovered]);

	useEffect(() => {
		if (!hovered) {
			setLoadedAnimatedSrc(null);
		}
	}, [hovered]);

	const showAnimated = hovered && loadedAnimatedSrc === animatedSrc;
	const staticStyle = showAnimated ? FRAME_HIDDEN_STYLE : FRAME_OVERLAY_STYLE;
	const animatedOverlay = hovered ? (
		<img
			src={animatedSrc}
			alt=""
			aria-hidden
			draggable={false}
			decoding="async"
			onLoad={handleAnimatedLoad}
			className={FRAME_IMG_CLASS}
			style={FRAME_OVERLAY_STYLE}
		/>
	) : null;

	return (
		<div className={wrapperClassName(className)} onPointerEnter={handlePointerEnter} onPointerLeave={handlePointerLeave}>
			{children}
			<img
				src={staticSrc}
				alt=""
				aria-hidden
				draggable={false}
				loading="lazy"
				decoding="async"
				className={FRAME_IMG_CLASS}
				style={staticStyle}
			/>
			{animatedOverlay}
		</div>
	);
};

const ProAvatarFrameBase = ({ isPro, userId, frameId, animated = false, hovered, className, children }: ProAvatarFrameProps) => {
	const resolvedFrameId = frameId ?? (userId ? defaultAvatarFrameForUser(userId) : undefined);

	if (!isPro || !resolvedFrameId) {
		return children as ReactElement;
	}

	const Frame = animated ? AnimatedFrame : HoverFrame;

	return (
		<Frame frameId={resolvedFrameId} hovered={hovered} className={className}>
			{children}
		</Frame>
	);
};

export const ProAvatarFrame = memo(ProAvatarFrameBase);
