import type { AvatarFrameId } from '@mezon/utils';
import { avatarFrameUrl, defaultAvatarFrameForUser } from '@mezon/utils';
import type { CSSProperties, HTMLAttributes, PointerEvent, ReactElement, ReactNode } from 'react';
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export type ProAvatarFrameProps = {
	isPro: boolean;
	userId: string;
	frameId?: AvatarFrameId;
	animated?: boolean;
	hovered?: boolean;
	className?: string;
	children: ReactNode;
};

type AvatarFrameAreaProps = HTMLAttributes<HTMLDivElement> & {
	speaking?: boolean;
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

const AreaPlayingContext = createContext<boolean | undefined>(undefined);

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

const useHoverIntent = (alreadyPlaying = false) => {
	const [hovered, setHovered] = useState(false);
	const intentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const clearIntent = useCallback(() => {
		if (intentTimer.current) {
			clearTimeout(intentTimer.current);
			intentTimer.current = null;
		}
	}, []);

	const handlePointerEnter = useCallback(
		(event: PointerEvent<HTMLDivElement>) => {
			if (intentTimer.current || event.pointerType !== 'mouse' || prefersReducedMotion()) {
				return;
			}
			if (alreadyPlaying) return setHovered(true);
			intentTimer.current = setTimeout(() => setHovered(true), HOVER_INTENT_MS);
		},
		[alreadyPlaying]
	);

	const handlePointerLeave = useCallback(() => {
		clearIntent();
		setHovered(false);
	}, [clearIntent]);

	useEffect(() => clearIntent, [clearIntent]);

	return { hovered, handlePointerEnter, handlePointerLeave };
};

export const AvatarFrameArea = ({ speaking = false, children, ...divProps }: AvatarFrameAreaProps) => {
	const { hovered, handlePointerEnter, handlePointerLeave } = useHoverIntent(speaking);
	const playing = hovered || (speaking && !prefersReducedMotion());

	return (
		<div {...divProps} onPointerOver={handlePointerEnter} onPointerLeave={handlePointerLeave}>
			<AreaPlayingContext.Provider value={playing}>{children}</AreaPlayingContext.Provider>
		</div>
	);
};

const HoverFrame = ({ frameId, hovered: externalHovered, className, children }: FrameProps) => {
	const { hovered, handlePointerEnter, handlePointerLeave } = useHoverIntent();
	const [externalReady, setExternalReady] = useState(false);
	const [loadedAnimatedSrc, setLoadedAnimatedSrc] = useState<string | null>(null);
	const areaPlaying = useContext(AreaPlayingContext);
	const playing = (areaPlaying ?? hovered) || externalReady;

	const staticSrc = useMemo(() => avatarFrameUrl(frameId, false), [frameId]);
	const animatedSrc = useMemo(() => avatarFrameUrl(frameId, true), [frameId]);

	const handleAnimatedLoad = useCallback(() => {
		setLoadedAnimatedSrc(animatedSrc);
	}, [animatedSrc]);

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
		if (!playing) {
			setLoadedAnimatedSrc(null);
		}
	}, [playing]);

	const showAnimated = playing && loadedAnimatedSrc === animatedSrc;
	const staticStyle = showAnimated ? FRAME_HIDDEN_STYLE : FRAME_OVERLAY_STYLE;
	const animatedOverlay = playing ? (
		<img
			key={animatedSrc}
			src={animatedSrc}
			alt=""
			aria-hidden
			draggable={false}
			loading="lazy"
			decoding="async"
			onLoad={handleAnimatedLoad}
			onError={(event) => {
				event.currentTarget.style.display = 'none';
			}}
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
