import { isMezonMediaUrl, useIsIntersecting, type ObserveFn } from '@mezon/utils';
import { useEffect, useRef } from 'react';

type EmbedAnimationProps = {
	url_image?: string;
	url_position?: string;
	pool?: Array<string[]>;
	messageId: string;
	repeat?: number;
	duration?: number;
	vertical?: boolean;
	isResult?: number;
	channelId: string;
	observeIntersectionForLoading?: ObserveFn;
};
const BREAK_POINT_RESPONSIVE = 1200;
const DEFAULT_HEIGH = 133;
const DEFAULT_WIDTH = 133;
const WIDTH_BOX_ANIMATION_SMALL = 80;
const HEIGH_BOX_ANIMATION_SMALL = 80;
export const EmbedAnimation = ({
	url_image,
	url_position,
	pool,
	messageId,
	repeat,
	duration = 2,
	vertical = false,
	isResult,
	channelId: _channelId,
	observeIntersectionForLoading
}: EmbedAnimationProps) => {
	const ref = useRef<HTMLDivElement>(null);
	const safeMessageId = messageId.replace(/[^a-zA-Z0-9_-]/g, '_');
	const isIntersecting = useIsIntersecting(ref, observeIntersectionForLoading);

	useEffect(() => {
		const positionUrl = getSafeHttpUrl(url_position);
		const imageUrl = getSafeHttpUrl(url_image);
		if (!isIntersecting || !positionUrl || !imageUrl || !pool?.length) return;

		const controller = new AbortController();
		const styleElements: HTMLStyleElement[] = [];
		let isCancelled = false;

		const fetchAnimationData = async () => {
			const response = await fetch(positionUrl, {
				signal: controller.signal,
				credentials: 'omit',
				referrerPolicy: 'no-referrer',
				redirect: 'error'
			});
			if (!response.ok) return;
			const jsonPosition = (await response.json()) as TDataAnimation;
			if (!isValidAnimationData(jsonPosition)) return;

			pool.forEach((poolItem, index) => {
				if (isCancelled || !poolItem.length) return;

				const frames = poolItem.map((key) => jsonPosition.frames[key]?.frame);
				if (frames.some((frame) => !isValidFrame(frame))) return;
				const validFrames = frames as AnimationFrame[];
				const firstFrame = validFrames[0];
				const lastFrame = validFrames[validFrames.length - 1];
				const widthItem = firstFrame.w;
				const heightItem = firstFrame.h;
				const defaultSizeBig = widthItem < heightItem ? DEFAULT_WIDTH : DEFAULT_HEIGH;
				const defaultSizeSmall = widthItem < heightItem ? WIDTH_BOX_ANIMATION_SMALL : HEIGH_BOX_ANIMATION_SMALL;
				const boxSize = (ref.current?.offsetWidth || 0) > defaultSizeBig * pool.length ? defaultSizeBig : defaultSizeSmall;
				const ratioWidthBig = boxSize / Math.min(widthItem, heightItem);
				const ratioWidthSmall = WIDTH_BOX_ANIMATION_SMALL / Math.min(widthItem, heightItem);
				const target = document.getElementById(`${messageId}_animation_${index}`);
				if (!target) return;

				const animationId = `${index}_${safeMessageId}`;
				const animationName = `animation_embed_${animationId}`;
				const smallAnimationName = `${animationName}_small`;
				const animationClass = `box_animation_${index}_${safeMessageId}`;
				const resizeClass = `box_resize_${index}_${safeMessageId}`;
				const styleElement = document.createElement('style');
				styleElement.dataset.embedAnimation = 'true';
				target.appendChild(styleElement);
				styleElements.push(styleElement);
				const sheet = styleElement.sheet;
				if (!sheet) return;

				const baseRuleIndex = sheet.insertRule(`.${animationClass} {}`, sheet.cssRules.length);
				const baseStyle = (sheet.cssRules[baseRuleIndex] as CSSStyleRule).style;
				baseStyle.setProperty('background-image', `url("${imageUrl}")`);
				baseStyle.setProperty('background-repeat', 'no-repeat');
				baseStyle.setProperty(
					'background-size',
					`${jsonPosition.meta.size.w * ratioWidthBig}px ${jsonPosition.meta.size.h * ratioWidthBig}px`
				);
				const sizePriority = isResult ? '' : 'important';
				baseStyle.setProperty('width', `${heightItem * ratioWidthBig}px`, sizePriority);
				baseStyle.setProperty('height', `${widthItem * ratioWidthBig}px`, sizePriority);
				const safeDuration = Number.isFinite(duration) ? Math.max(0.1, Math.min(duration, 60)) : 2;
				const safeRepeat = Number.isFinite(repeat) && (repeat ?? 0) > 0 ? String(Math.min(Math.floor(repeat as number), 1000)) : 'infinite';

				if (isResult) {
					baseStyle.setProperty('background-position', `-${lastFrame.x * ratioWidthBig}px -${lastFrame.y * ratioWidthBig}px`);
				} else {
					insertKeyframes(sheet, animationName, validFrames, ratioWidthBig);
					insertKeyframes(sheet, smallAnimationName, validFrames, ratioWidthSmall);
					baseStyle.setProperty('animation', `${animationName} ${safeDuration}s steps(1) forwards`);
					baseStyle.setProperty('animation-iteration-count', safeRepeat);
				}

				const mediaRuleIndex = sheet.insertRule(`@media (max-width: ${BREAK_POINT_RESPONSIVE}px) {}`, sheet.cssRules.length);
				const mediaRule = sheet.cssRules[mediaRuleIndex] as CSSMediaRule;
				const smallRuleIndex = mediaRule.insertRule(`.${resizeClass} {}`, mediaRule.cssRules.length);
				const smallStyle = (mediaRule.cssRules[smallRuleIndex] as CSSStyleRule).style;
				smallStyle.setProperty(
					'background-size',
					`${jsonPosition.meta.size.w * ratioWidthSmall}px ${jsonPosition.meta.size.h * ratioWidthSmall}px`
				);
				if (isResult) {
					smallStyle.setProperty('width', `${WIDTH_BOX_ANIMATION_SMALL}px`);
					smallStyle.setProperty('height', `${(WIDTH_BOX_ANIMATION_SMALL * heightItem) / widthItem}px`);
					smallStyle.setProperty('background-position', `-${lastFrame.x * ratioWidthSmall}px -${lastFrame.y * ratioWidthSmall}px`);
				} else {
					smallStyle.setProperty('width', `${widthItem * ratioWidthSmall}px`, sizePriority);
					smallStyle.setProperty('height', `${heightItem * ratioWidthSmall}px`, sizePriority);
					const smallAnimationRuleIndex = mediaRule.insertRule(`.${animationClass} {}`, mediaRule.cssRules.length);
					const smallAnimationStyle = (mediaRule.cssRules[smallAnimationRuleIndex] as CSSStyleRule).style;
					smallAnimationStyle.setProperty('animation', `${smallAnimationName} ${safeDuration}s steps(1) forwards`);
					smallAnimationStyle.setProperty('animation-iteration-count', safeRepeat);
				}
			});
		};

		void fetchAnimationData().catch((error) => {
			if (!controller.signal.aborted) console.error('Failed to load embed animation:', error);
		});

		return () => {
			isCancelled = true;
			controller.abort();
			styleElements.forEach((styleElement) => styleElement.remove());
		};
	}, [duration, isIntersecting, isResult, messageId, pool, repeat, safeMessageId, url_image, url_position]);

	return (
		<div ref={ref} id={`${messageId}_wrap_animation`} className={`rounded-md flex gap-2 ${vertical ? 'flex-col' : ''}`}>
			{!Array.isArray(pool) || !pool
				? null
				: pool?.map((poolItem, index) => (
						<div
							key={`${messageId}_animation_${index}`}
							id={`${messageId}_animation_${index}`}
							className={`h-[133px] w-[133px] box_animation_${index}_${safeMessageId} box_resize_${index}_${safeMessageId}`}
						></div>
					))}
		</div>
	);
};
export default EmbedAnimation;

type AnimationFrame = {
	x: number;
	y: number;
	w: number;
	h: number;
};

const getSafeHttpUrl = (value?: string): string | undefined => {
	if (!value) return undefined;
	try {
		const url = new URL(value.trim());
		if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname || url.username || url.password) return undefined;
		const isSameOrigin = typeof window !== 'undefined' && url.origin === window.location.origin;
		const isTrustedMediaOrigin = !url.port && isMezonMediaUrl(url.href);
		if (!isSameOrigin && !isTrustedMediaOrigin) return undefined;
		return url.href;
	} catch {
		return undefined;
	}
};

const isValidFrame = (frame?: AnimationFrame): frame is AnimationFrame => {
	return Boolean(
		frame &&
			Number.isFinite(frame.x) &&
			Number.isFinite(frame.y) &&
			Number.isFinite(frame.w) &&
			Number.isFinite(frame.h) &&
			frame.w > 0 &&
			frame.h > 0
	);
};

const isValidAnimationData = (data: TDataAnimation): boolean => {
	return Boolean(
		data &&
			data.frames &&
			data.meta?.size &&
			Number.isFinite(data.meta.size.w) &&
			Number.isFinite(data.meta.size.h) &&
			data.meta.size.w > 0 &&
			data.meta.size.h > 0
	);
};

const insertKeyframes = (sheet: CSSStyleSheet, name: string, frames: AnimationFrame[], ratio: number) => {
	const ruleIndex = sheet.insertRule(`@keyframes ${name} {}`, sheet.cssRules.length);
	const keyframesRule = sheet.cssRules[ruleIndex] as CSSKeyframesRule;
	frames.forEach((frame, index) => {
		const offset = index === 0 ? 0 : 100 - (frames.length - 1 - index) * (100 / frames.length);
		keyframesRule.appendRule(`${offset}% { background-position: -${frame.x * ratio}px -${frame.y * ratio}px; }`);
	});
};
type TDataAnimation = {
	frames: {
		[key: string]: {
			frame: {
				x: number;
				y: number;
				w: number;
				h: number;
			};
			rotated: boolean;
			trimmed: boolean;
			spriteSourceSize: {
				x: number;
				y: number;
				w: number;
				h: number;
			};
			sourceSize: {
				w: number;
				h: number;
			};
		};
	};
	meta: {
		app: string;
		version: string;
		image: string;
		format: string;
		size: {
			w: number;
			h: number;
		};
		scale: string;
	};
};
