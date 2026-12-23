import { useTypingUsersByChannel } from '@mezon/store';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';

type ChannelTypingProps = {
	channelId: string;
	mode: number;
	isPublic: boolean;
	isDM?: boolean;
};

export function ChannelTyping({ channelId }: ChannelTypingProps) {
	const { t } = useTranslation('common');
	const typingUsers = useTypingUsersByChannel(channelId);
	const typingRef = useRef<HTMLDivElement | null>(null);
	const hasTyping = typingUsers.length > 0;
	const boxWidthClass = 'w-full sbm:max-w-wrappBoxChatView';

	useLayoutEffect(() => {
		if (!hasTyping || typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
			return;
		}
		if (document.documentElement.getAttribute('data-mz-material') !== 'liquid-glass') {
			return;
		}
		const mainCol = typingRef.current?.closest('.mz-chat-island .mz-chat-main-col, .mz-topic-box');
		const scroller = mainCol?.querySelector<HTMLElement>('.mz-chat-stage-card .messages-scroll, .mz-topic-box .messages-scroll');
		if (!scroller) {
			return;
		}
		const wrap = scroller.querySelector<HTMLElement>('.messages-wrap');
		const padBottom = wrap ? parseFloat(getComputedStyle(wrap).paddingBottom) || 0 : 0;
		if (padBottom <= 0) {
			return;
		}
		const remaining = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
		if (remaining > 0 && remaining <= padBottom + 24) {
			scroller.scrollTop = scroller.scrollHeight;
		}
	}, [hasTyping, channelId]);

	const typingLabel = useMemo(() => {
		if (!typingUsers.length) {
			return '';
		}
		const dots = (
			<span className="mz-typing-dots" aria-hidden>
				<span />
				<span />
				<span />
			</span>
		);
		if (typingUsers.length === 1) {
			return (
				<>
					{dots}
					<span className="min-w-0 text-theme-primary-active font-semibold mr-[2px] truncate">{typingUsers[0].typingName}</span>
					<span className="shrink-0 text-theme-primary">{t('isTyping').replace(/[.…]+\s*$/, '')}</span>
				</>
			);
		}
		return (
			<>
				{dots}
				<span className="min-w-0 truncate">{t('severalPeopleTyping').replace(/[.…]+\s*$/, '')}</span>
			</>
		);
	}, [typingUsers, t]);

	return (
		<div
			ref={typingRef}
			className={`mz-channel-typing mx-3 box-border flex h-4 max-h-4 shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap pr-1 text-xs leading-4 text-theme-primary ${boxWidthClass}`}
		>
			{typingLabel}
		</div>
	);
}
