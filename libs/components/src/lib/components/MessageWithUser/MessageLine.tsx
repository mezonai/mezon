import {
	clansActions,
	getStore,
	inviteActions,
	resolveAcceptedInvitePath,
	resolveClanInvitePath,
	selectCanvasIdsByChannelId,
	selectClanById,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { IExtendedMessage, InlineStyleFlags, MarkdownBlockLine, MezonInviteLink, NamedLink } from '@mezon/utils';
import {
	EBacktickType,
	ETokenMessage,
	ID_MENTION_HERE,
	NX_CHAT_APP_ANNONYMOUS_USER_ID,
	TITLE_MENTION_HERE,
	TypeMessage,
	convertMarkdown,
	createImgproxyUrl,
	findBlockEscapes,
	findMarkdownBlockLines,
	findNamedLinks,
	generateE2eId,
	isChannelInvite,
	isInlineStyleType,
	parseMezonInviteUrl,
	styleAt,
	styleSegments
} from '@mezon/utils';
import { ChannelStreamMode } from 'mezon-js';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { CanvasHashtag, ChannelHashtag, EmojiMarkup, MarkdownContent, MentionUser, PlainText } from '../../components';
import { QrLinkPreview } from '../SettingAccount/QrLinkPreview';
import OgpEmbed from './OgpEmbed';
import { installMessageCopyHandler } from './messageCopy';

interface RenderContentProps {
	content: IExtendedMessage;
	mode?: number;
	isOnlyContainEmoji?: boolean;
	isSearchMessage?: boolean;
	isHideLinkOneImage?: boolean;
	isTokenClickAble: boolean;
	isJumMessageEnabled: boolean;
	parentWidth?: number;
	isEditted: boolean;
	isInPinMsg?: boolean;
	code?: number;
	onCopy?: (event: React.ClipboardEvent<HTMLDivElement>, startIndex: number, endIndex: number) => void;
	messageId?: string;
	isReply?: boolean;
	onClickToMessage?: (event: React.MouseEvent<HTMLDivElement | HTMLSpanElement>) => void;
	className?: string;
	isEphemeral?: boolean;
	isSending?: boolean;
	onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
	senderId?: string;
	isAnonymous?: boolean;
	topicId?: string;
	onCloseTooltip?: () => void;
	quickReaction?: React.ReactNode;
}

export interface ElementToken {
	s?: number;
	e?: number;
	kindOf: ETokenMessage;
	user_id?: string;
	role_id?: string;
	channelId?: string;
	emojiid?: string;
	type?: EBacktickType;
	username?: string;
	clanId?: string;
	parentId?: string;
	channelLabel?: string;
	channelType?: number;
	channelPrivate?: number;
	title?: string;
	image?: string;
	description?: string;
	banner?: string;
	index?: number;
	language?: string;
	member_count?: number;
	is_community?: boolean;
	url?: string;
}

export function extractIdsFromUrl(url: string) {
	const regex = /\/chat\/clans\/(\d{19})\/channels\/(\d{19})(?:\/canvas\/([^/]+))?/;
	const match = url?.match(regex);
	if (!match) return null;

	const [, clanId, channelId, canvasId] = match;
	return { clanId, channelId, canvasId };
}

function findFirstElementAtOrAfter(elements: ElementToken[], start: number): number {
	let lo = 0;
	let hi = elements.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if ((elements[mid].s ?? 0) < start) {
			lo = mid + 1;
		} else {
			hi = mid;
		}
	}
	return lo;
}

function hasElementCoveringPosition(elements: ElementToken[], prefixMaxEnd: number[], pos: number): boolean {
	let lo = 0;
	let hi = elements.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if ((elements[mid].s ?? 0) <= pos) {
			lo = mid + 1;
		} else {
			hi = mid;
		}
	}
	return lo > 0 && prefixMaxEnd[lo - 1] > pos;
}

const HEADING_SIZES = ['', 'text-4xl', 'text-3xl', 'text-2xl', 'text-xl', 'text-lg', 'text-base'];

const formatMarkdownHeadings = (text: string, isReply: boolean): React.ReactNode[] => {
	if (!text) return [text];

	const lines = text.split('\n');
	const formattedLines: React.ReactNode[] = [];
	let hasHeadings = false;

	lines.forEach((line: string, index: number) => {
		const prefix = index ? '\n' : '';
		const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
		if (!headingMatch) {
			formattedLines.push(prefix + line);
			return;
		}
		hasHeadings = true;
		const level = headingMatch[1].length;
		const Heading = `h${level}` as 'h1';
		formattedLines.push(
			prefix,
			<Heading key={`h${level}-${index}`} className={`inline font-bold ${isReply ? 'text-sm' : HEADING_SIZES[level]}`}>
				{headingMatch[2].trim()}
			</Heading>
		);
	});

	if (!hasHeadings) {
		return [text];
	}

	return formattedLines;
};

const FormattedPlainText: React.FC<{ text: string; isSearchMessage?: boolean; messageId?: string; keyPrefix: string; isReply: boolean }> = ({
	text,
	isSearchMessage,
	isReply
}) => {
	const formattedContent = formatMarkdownHeadings(text, isReply);
	if (formattedContent.length === 1 && typeof formattedContent[0] === 'string') {
		return <PlainText isSearchMessage={isSearchMessage} text={text} />;
	}
	return formattedContent;
};

type InvitePreviewCardProps = {
	invite: Extract<MezonInviteLink, { kind: 'clan' }>;
	element: ElementToken;
	url: string;
	quickReaction?: React.ReactNode;
};

const InvitePreviewCard = ({ element, url, invite, quickReaction }: InvitePreviewCardProps) => {
	const { t } = useTranslation('linkMessageInvite');
	const dispatch = useAppDispatch();
	const location = useLocation();
	const navigate = useNavigate();
	const [joining, setJoining] = useState(false);
	const [joinPending, setJoinPending] = useState(false);
	const [error, setError] = useState('');
	const { inviteId } = invite;
	const joinedClan = useSelector(selectClanById(element?.clanId || ''));
	const mountedRef = useRef(true);
	const viewGenRef = useRef(0);
	const joinSeqRef = useRef(0);
	const joiningRef = useRef(false);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	useEffect(() => {
		viewGenRef.current += 1;
		joinSeqRef.current += 1;
		joiningRef.current = false;
		setJoining(false);
	}, [location.pathname, location.search]);

	const clanTitle = element.title || t('unknownClan');
	const isJoined = Boolean(joinedClan);
	const isInvalidInvite = element.title === 'Invite Error';
	const clanImage = element.image || '';
	const clanInitial = (clanTitle || 'M').trim().charAt(0).toUpperCase();
	const isCommunityEnabled = !!element?.is_community;

	const handleJoinOrGoTo = async (event: React.MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (joiningRef.current || joining || (joinPending && !isJoined)) return;
		const viewGen = viewGenRef.current;
		const joinId = ++joinSeqRef.current;
		const isActiveView = () => mountedRef.current && viewGenRef.current === viewGen;
		joiningRef.current = true;
		try {
			setJoining(true);
			setError('');
			const invite = await dispatch(inviteActions.getLinkInvite({ inviteId })).unwrap();
			if (!isActiveView()) return;
			if (!invite.clan_id || invite.clan_id !== element.clanId) {
				navigate(`/invite/${inviteId}`);
				return;
			}
			if (isJoined || invite.user_joined) {
				const path = isChannelInvite(invite)
					? `/invite/${inviteId}`
					: await dispatch(resolveClanInvitePath({ clanId: invite.clan_id })).unwrap();
				if (!isActiveView()) return;
				navigate(path);
				return;
			}
			const res = await dispatch(inviteActions.inviteUser({ inviteId })).unwrap();
			if (!isActiveView()) {
				if (res?.clan_id && res.clan_id !== '0') {
					void dispatch(clansActions.fetchClans({ noCache: true }));
				}
				return;
			}
			if (res?.join_pending) {
				setJoinPending(true);
				return;
			}
			if (res?.clan_id && res.clan_id !== '0') {
				const path = await dispatch(resolveAcceptedInvitePath({ invite, accepted: res })).unwrap();
				if (!isActiveView()) return;
				navigate(path);
			}
		} catch {
			if (isActiveView()) {
				setError(t('failedToJoin'));
			}
		} finally {
			if (mountedRef.current && joinSeqRef.current === joinId) {
				joiningRef.current = false;
				setJoining(false);
			}
		}
	};

	const onOpenInvitePage = () => {
		if (url) {
			window.open(url, '_blank', 'noopener,noreferrer');
		}
	};

	if (isInvalidInvite) {
		const invalidInviteMessage = element.description || t('invalidInvite.message');
		return (
			<div className="relative flex flex-col gap-0.5 max-w-[350px]">
				<div className="mz-glass-surface relative rounded-lg p-2.5 border border-red-400/30 bg-theme-setting-nav">
					<p className="text-sm text-red-300">{invalidInviteMessage}</p>
				</div>
				{quickReaction}
			</div>
		);
	}

	const joinControls = (
		<>
			{error ? <p className="mt-2 text-xs text-red-300">{error}</p> : null}
			{joinPending && !isJoined ? <p className="mt-2 text-xs text-indigo-400">{t('requestSentDesc')}</p> : null}
			<button
				className={`mt-4 w-full h-10 rounded-lg text-white font-semibold text-base disabled:opacity-60 ${
					joinPending && !isJoined ? 'bg-indigo-600 cursor-not-allowed' : 'bg-[#0a7c45] hover:bg-[#08693b]'
				}`}
				onClick={handleJoinOrGoTo}
				disabled={joining || (joinPending && !isJoined)}
				data-e2e={generateE2eId('invite_card.button.goto_clan')}
			>
				{joining ? t('joining') : isJoined ? t('goToClan') : joinPending ? t('requestSent') : t('join')}
			</button>
		</>
	);

	if (invite.qrValue) {
		return (
			<div className="relative w-full max-w-[350px] rounded-2xl bg-item-theme p-4">
				<QrLinkPreview invite={invite} title={clanTitle} image={clanImage} memberCount={element.member_count} />
				{joinControls}
				{quickReaction}
			</div>
		);
	}

	return (
		<div className="relative flex flex-col gap-0.5 max-w-[350px]">
			<div className="mz-glass-surface relative rounded-2xl overflow-hidden border border-theme-primary bg-item-theme">
				<div className="h-[76px] relative overflow-hidden bg-theme-setting-nav bg-theme-chat">
					{element.banner ? (
						<img
							src={createImgproxyUrl(element.banner, { width: 0, height: 0, resizeType: 'force' })}
							className="absolute inset-0 w-full h-full object-cover"
							alt=""
						/>
					) : null}
				</div>
				<div className="absolute top-[40px] left-4 w-[72px] h-[72px] rounded-[22px] overflow-hidden border-4 border-theme-primary bg-theme-setting-primary shadow-lg">
					<div className="w-full h-full">
						{clanImage ? (
							<img
								src={createImgproxyUrl(clanImage, { width: 100, height: 100, resizeType: 'fill-down' })}
								alt={clanTitle}
								className="w-full h-full object-cover"
							/>
						) : (
							<div className="w-full h-full flex items-center justify-center text-theme-primary text-3xl font-semibold select-none shadow-md bg-item-theme hover:[background:var(--bg-item-hover)]">
								{clanInitial}
							</div>
						)}
					</div>
				</div>
				<div className="px-4 pb-4 pt-10 cursor-pointer" onClick={onOpenInvitePage}>
					<div className="flex items-center gap-2 min-w-0">
						<p className="text-theme-primary pt-2 text-[18px] font-extrabold leading-none uppercase tracking-tight truncate">
							{clanTitle}
						</p>
						{isCommunityEnabled ? (
							<span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#22c55e] text-theme-primary">
								<MezonIcon icon={MzIcons16.mzCheck} />
							</span>
						) : null}
					</div>
					<div className="mt-2 flex items-center gap-2 text-theme-primary text-sm">
						<span className="inline-flex items-center gap-1">
							<span className="w-2 h-2 rounded-full text-theme-primary-active bg-[#22c55e]" />
							{t('memberCount', { count: element.member_count || 0 })}
						</span>
					</div>
					{joinControls}
				</div>
			</div>
			{quickReaction}
		</div>
	);
};

// Utility functions for text selection
const getSelectionIndex = (node: Node, offset: number, containerRef: HTMLDivElement | null) => {
	let currentNode = node;
	let totalOffset = offset;

	// Traverse up the DOM tree to calculate the index
	while (currentNode && currentNode !== containerRef) {
		// Traverse previous siblings to account for their text content
		while (currentNode.previousSibling) {
			currentNode = currentNode.previousSibling;
			totalOffset += currentNode.textContent?.length ?? 0;
		}
		currentNode = currentNode.parentNode as Node;
	}
	return totalOffset;
};

const getSelectionRange = (containerRef: HTMLDivElement | null) => {
	const selection = window.getSelection();

	// Ensure selection exists and is within the div
	if (selection && selection.rangeCount > 0 && containerRef) {
		const range = selection?.getRangeAt(0);
		const { startContainer, endContainer, startOffset, endOffset } = range;

		// Check if selection is within the target div
		if (containerRef.contains(startContainer) && containerRef.contains(endContainer)) {
			const startIndex = getSelectionIndex(startContainer, startOffset, containerRef);
			const endIndex = getSelectionIndex(endContainer, endOffset, containerRef);
			return { startIndex, endIndex };
		}
	}

	return { startIndex: 0, endIndex: 0 };
};

const isNonStyleMarkdownToken = (type?: EBacktickType) =>
	type === EBacktickType.TRIPLE ||
	type === EBacktickType.SINGLE ||
	type === EBacktickType.PRE ||
	type === EBacktickType.CODE ||
	type === EBacktickType.LINK ||
	type === EBacktickType.VOICE_LINK ||
	type === EBacktickType.LINKYOUTUBE ||
	type === EBacktickType.LINKFACEBOOK ||
	type === EBacktickType.LINKTIKTOK ||
	type === EBacktickType.OGP_PREVIEW;

const markClippedTable = (element: HTMLDivElement | null) => {
	element?.toggleAttribute('data-clipped', element.scrollHeight > element.clientHeight);
};

const isLinkMarkdownType = (type?: EBacktickType) =>
	type === EBacktickType.LINK || type === EBacktickType.LINKYOUTUBE || type === EBacktickType.LINKFACEBOOK || type === EBacktickType.LINKTIKTOK;

const MessageLineComponent = ({
	content,
	mode,
	isSearchMessage,
	isJumMessageEnabled,
	isOnlyContainEmoji,
	isTokenClickAble,
	isEditted,
	isInPinMsg,
	code,
	onCopy,
	messageId,
	isReply,
	onClickToMessage,
	isEphemeral,
	isSending,
	onContextMenu,
	senderId,
	isAnonymous = senderId === NX_CHAT_APP_ANNONYMOUS_USER_ID,
	topicId,
	onCloseTooltip,
	quickReaction
}: RenderContentProps) => {
	const { t: translate } = useTranslation('common');
	mode = mode ?? ChannelStreamMode.STREAM_MODE_CHANNEL;
	const { t, mentions, hg, ej, mk, lk, vk, lky } = content || {};
	const [revealedSpoilers, setRevealedSpoilers] = useState<number[]>([]);

	const { styleTokens, mkm, elements, prefixMaxEnd } = useMemo(() => {
		const nextStyleTokens = Array.isArray(mk) ? mk.filter((item) => isInlineStyleType(item.type)) : [];
		const hgm = Array.isArray(hg) ? hg.map((item) => ({ ...item, kindOf: ETokenMessage.HASHTAGS })) : [];
		const ejm = Array.isArray(ej) ? ej.map((item) => ({ ...item, kindOf: ETokenMessage.EMOJIS })) : [];
		const nextMkm = Array.isArray(mk)
			? mk.filter((item) => isNonStyleMarkdownToken(item.type)).map((item) => ({ ...item, kindOf: ETokenMessage.MARKDOWNS }))
			: [];
		const lkm = Array.isArray(lk) ? lk.map((item) => ({ ...item, kindOf: ETokenMessage.LINKS })) : [];
		const lkym = Array.isArray(lky) ? lky.map((item) => ({ ...item, kindOf: ETokenMessage.LINKYOUTUBE })) : [];
		const vkm = Array.isArray(vk) ? vk.map((item) => ({ ...item, kindOf: ETokenMessage.VOICE_LINKS })) : [];
		const mtm = Array.isArray(mentions)
			? mentions
					.filter((item) => {
						if (!isAnonymous) return true;
						const isHereMention =
							item.user_id === ID_MENTION_HERE ||
							item.user_id === 'here' ||
							(!item.role_id &&
								(!item.user_id || item.user_id === '0') &&
								t?.substring(item.s ?? 0, item.e ?? 0) === TITLE_MENTION_HERE);
						return !isHereMention;
					})
					.map((item) => ({ ...item, kindOf: ETokenMessage.MENTIONS }))
			: [];
		const nextElements: ElementToken[] = [...mtm, ...hgm, ...ejm, ...nextMkm, ...lkm, ...lkym, ...vkm]
			.sort((a, b) => (a.s ?? 0) - (b.s ?? 0))
			.filter((element, index, sortedArray) => {
				if (index === 0) return true;
				const prevElement = sortedArray[index - 1];
				const currentStart = element.s ?? 0;
				const prevEnd = prevElement.e ?? 0;
				return currentStart >= prevEnd;
			});
		const nextPrefixMaxEnd: number[] = new Array(nextElements.length);
		let maxEnd = -Infinity;
		for (let i = 0; i < nextElements.length; i++) {
			const end = nextElements[i].e ?? 0;
			if (end > maxEnd) maxEnd = end;
			nextPrefixMaxEnd[i] = maxEnd;
		}
		return { styleTokens: nextStyleTokens, mkm: nextMkm, elements: nextElements, prefixMaxEnd: nextPrefixMaxEnd };
	}, [mk, hg, ej, lk, lky, vk, mentions, isAnonymous, t]);

	const isDeletedMessage = code === TypeMessage.ChatRemove || t === 'Original message was deleted';
	const blockLines: MarkdownBlockLine[] = useMemo(
		() => (!isJumMessageEnabled && !isDeletedMessage && t ? findMarkdownBlockLines(t, elements) : []),
		[isJumMessageEnabled, isDeletedMessage, t, elements]
	);
	const blockEscapes = useMemo(() => (!isDeletedMessage && t ? findBlockEscapes(t, blockLines) : []), [isDeletedMessage, t, blockLines]);
	const namedLinks: Map<number, NamedLink> = useMemo(() => {
		if (!t) return new Map();
		const linkElements = elements.filter((el) => el.kindOf === ETokenMessage.MARKDOWNS && isLinkMarkdownType(el.type));
		return findNamedLinks(t, linkElements, elements);
	}, [t, elements]);
	const isQuickReactionAtEnd = !!quickReaction && !isEditted;
	const trailingOgpStart =
		isQuickReactionAtEnd && !isSending
			? mkm.find((item) => item.type === EBacktickType.OGP_PREVIEW && (item.s ?? 0) >= (t?.length ?? 0))?.s
			: undefined;
	const trailingSocialStart =
		isQuickReactionAtEnd && trailingOgpStart === undefined
			? mkm.find(
					(item) =>
						(item.type === EBacktickType.LINKYOUTUBE ||
							item.type === EBacktickType.LINKFACEBOOK ||
							item.type === EBacktickType.LINKTIKTOK) &&
						!namedLinks.has(item.s ?? 0) &&
						!t?.slice(item.e ?? 0).trim()
				)?.s
			: undefined;
	const isQuickReactionInCard = trailingOgpStart !== undefined || trailingSocialStart !== undefined;
	const cardQuickReaction = isQuickReactionInCard ? <span className="absolute right-4 bottom-0 w-0 h-0">{quickReaction}</span> : undefined;
	const wrapWithStyle = (node: React.ReactNode, style: InlineStyleFlags, key: string): React.ReactNode => {
		let wrapped = node;
		if (style.strike) {
			wrapped = <s key={`${key}-st`}>{wrapped}</s>;
		}
		if (style.underline) {
			wrapped = <u key={`${key}-u`}>{wrapped}</u>;
		}
		if (style.italic) {
			wrapped = <em key={`${key}-i`}>{wrapped}</em>;
		}
		if (style.bold) {
			wrapped = <strong key={`${key}-b`}>{wrapped}</strong>;
		}
		if (style.spoiler >= 0) {
			const isRevealed = revealedSpoilers.includes(style.spoiler);
			wrapped = (
				<span
					key={`${key}-sp`}
					className={`rounded px-0.5 ${isRevealed ? 'bg-item-theme' : 'bg-[var(--text-theme-primary)] text-transparent select-none cursor-pointer [&_*]:invisible'}`}
					onClickCapture={
						isRevealed || isJumMessageEnabled
							? undefined
							: (event) => {
									event.preventDefault();
									event.stopPropagation();
									setRevealedSpoilers((prev) => [...prev, style.spoiler]);
								}
					}
				>
					{wrapped}
				</span>
			);
		}
		return wrapped;
	};
	const renderRange = (start: number, end: number, keyPrefix = '', includeTrailing = false): React.ReactNode[] => {
		const rangeNodes: React.ReactNode[] = [];
		let rangeLastIndex = start;
		const pushPlainRange = (plainStart: number, plainEnd: number, keySuffix: string, isRaw = false) => {
			if (!t || plainEnd <= plainStart) return;
			const escape = blockEscapes.find((pos) => pos >= plainStart && pos < plainEnd);
			if (escape !== undefined) {
				const lineEnd = t.indexOf('\n', escape) === -1 ? plainEnd : Math.min(plainEnd, t.indexOf('\n', escape));
				pushPlainRange(plainStart, escape, keySuffix, isRaw);
				rangeNodes.push(
					<span key={`${keyPrefix}esc-${escape}-${messageId}`} className="hidden">
						\
					</span>
				);
				pushPlainRange(escape + 1, lineEnd, keySuffix, true);
				pushPlainRange(lineEnd, plainEnd, keySuffix, isRaw);
				return;
			}
			styleSegments(styleTokens, plainStart, plainEnd).forEach((seg) => {
				const segKey = `${keyPrefix}plain-${seg.s}-${seg.e}-${keySuffix}-${messageId}`;
				const segText = t.slice(seg.s, seg.e);
				rangeNodes.push(
					wrapWithStyle(
						isRaw ? (
							<PlainText key={segKey} isSearchMessage={isSearchMessage} text={segText} />
						) : (
							<FormattedPlainText
								key={segKey}
								text={segText}
								isSearchMessage={isSearchMessage}
								messageId={messageId}
								keyPrefix="plain"
								isReply={!!isReply}
							/>
						),
						seg,
						segKey
					)
				);
			});
		};

		const startIdx = findFirstElementAtOrAfter(elements, start);
		for (let index = startIdx; index < elements.length; index++) {
			const element = elements[index];
			const s = element.s ?? 0;
			if (!includeTrailing && s >= end) {
				break;
			}
			const e = element.e ?? 0;
			const inRange = (s >= start && e <= end && s < end) || (includeTrailing && s >= start && e > end);
			if (!inRange || s < rangeLastIndex) {
				continue;
			}

			const contentInElement = t?.substring(s, e);

			if (element.kindOf === ETokenMessage.MARKDOWNS && isLinkMarkdownType(element.type)) {
				const basePath = '/chat/clans/';
				const contentHasChannelLink = contentInElement?.includes(basePath) && contentInElement?.includes('/channels/');
				let componentToRender: React.ReactNode = null;

				const appOrigin = process.env.NX_CHAT_APP_REDIRECT_URI;
				const isJumpLink = /[?&](messageId|topicId)=/.test(contentInElement || '');
				const isNamedJumpLink = isJumpLink && namedLinks.has(s);
				const ids = !isNamedJumpLink && contentInElement?.startsWith(`${appOrigin}${basePath}`) ? extractIdsFromUrl(contentInElement) : null;

				if (ids) {
					const { clanId, channelId, canvasId } = ids;

					const isCanvas = contentHasChannelLink && contentInElement?.includes('canvas');

					const canvasTitleFromPayload = content.cvtt?.[canvasId];
					let canvasTitle = canvasTitleFromPayload;

					if (!canvasTitle) {
						const state = getStore().getState();
						const canvases = selectCanvasIdsByChannelId(state, channelId);
						const foundCanvas = canvases.find((item) => item.id === canvasId);
						canvasTitle = foundCanvas?.title;
					}

					if (isCanvas && channelId && canvasTitle) {
						componentToRender = (
							<CanvasHashtag
								key={`${keyPrefix}canvas-${s}-${messageId}`}
								clanId={clanId}
								channelId={channelId}
								canvasId={canvasId}
								title={canvasTitle}
								isTokenClickAble={isTokenClickAble}
								isJumMessageEnabled={isJumMessageEnabled}
							/>
						);
					} else if (!isCanvas && contentHasChannelLink) {
						const isSentForThisLink =
							(!element.clanId || element.clanId === clanId) && (!element.channelId || element.channelId === channelId);
						componentToRender = (
							<ChannelHashtag
								key={`${keyPrefix}linkChannel${s}-${messageId}`}
								isTokenClickAble={isTokenClickAble}
								isJumMessageEnabled={isJumMessageEnabled}
								channelHashtagId={channelId}
								channelLabel={
									(isSentForThisLink && element.channelLabel) || (isJumpLink ? translate('channelLabel') : contentInElement)
								}
								channelType={isSentForThisLink ? element.channelType : undefined}
								clanId={clanId}
								parentId={isSentForThisLink ? element.parentId : undefined}
								channelId={channelId}
								isLink={true}
								linkUrl={isJumpLink ? contentInElement : undefined}
								messageId={messageId}
							/>
						);
					}
				}

				const directLink =
					!isNamedJumpLink &&
					/[?&]messageId=/.test(contentInElement || '') &&
					contentInElement?.startsWith(`${appOrigin}/chat/direct/message/`)
						? contentInElement.match(/\/chat\/direct\/message\/(\d+)\/(\d+)\?/)
						: null;
				if (directLink) {
					componentToRender = (
						<ChannelHashtag
							key={`${keyPrefix}linkDirect${s}-${messageId}`}
							isTokenClickAble={isTokenClickAble}
							isJumMessageEnabled={isJumMessageEnabled}
							channelHashtagId={directLink[1]}
							directType={Number(directLink[2])}
							linkUrl={contentInElement}
							messageId={messageId}
						/>
					);
				}

				const namedLink = !componentToRender ? namedLinks.get(s) : undefined;
				if (namedLink && t && namedLink.open >= rangeLastIndex && namedLink.close + 1 <= end) {
					if (rangeLastIndex < namedLink.open) {
						pushPlainRange(rangeLastIndex, namedLink.open, 'gap');
					}
					rangeNodes.push(
						<span key={`${keyPrefix}nl-open-${s}-${messageId}`} className="hidden">
							{t.slice(namedLink.open, namedLink.labelStart)}
						</span>
					);
					const label = t.slice(namedLink.labelStart, namedLink.labelEnd);
					const linkNode =
						namedLink.image && !isJumMessageEnabled && contentInElement ? (
							<a
								key={`${keyPrefix}image${s}-${messageId}`}
								href={contentInElement}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-block align-bottom my-0.5"
							>
								<span className="hidden">{label}</span>
								<img
									src={createImgproxyUrl(contentInElement, { width: 0, height: 0, resizeType: 'force' })}
									data-md-src={contentInElement}
									alt={label}
									title={label || undefined}
									loading="lazy"
									className="max-w-full max-h-[300px] rounded-lg"
									onError={(event) => {
										event.currentTarget.onerror = null;
										event.currentTarget.src = '/assets/images/warning.svg';
									}}
								/>
							</a>
						) : (
							<MarkdownContent
								key={`${keyPrefix}link${s}-${messageId}`}
								isLink={true}
								isTokenClickAble={isTokenClickAble}
								isJumMessageEnabled={isJumMessageEnabled}
								content={contentInElement}
								linkLabel={label || contentInElement}
								isReply={isReply}
								isSearchMessage={isSearchMessage}
								isInPinMsg={isInPinMsg}
								typeOfBacktick={element.type}
								messageId={messageId}
								onContextMenu={onContextMenu}
							/>
						);
					rangeNodes.push(
						wrapWithStyle(linkNode, styleAt(styleTokens, namedLink.labelStart, namedLink.labelEnd), `${keyPrefix}link-${s}-${messageId}`)
					);
					rangeNodes.push(
						<span key={`${keyPrefix}nl-close-${s}-${messageId}`} className="hidden">
							{t.slice(namedLink.labelEnd, namedLink.close + 1)}
						</span>
					);
					rangeLastIndex = namedLink.close + 1;
					continue;
				}

				const linkGapEnd = Math.min(s, end);
				if (rangeLastIndex < linkGapEnd) {
					pushPlainRange(rangeLastIndex, linkGapEnd, 'gap');
				}
				const linkNode = componentToRender ?? (
					<MarkdownContent
						key={`${keyPrefix}link${s}-${messageId}`}
						isLink={true}
						isTokenClickAble={isTokenClickAble}
						isJumMessageEnabled={isJumMessageEnabled}
						content={contentInElement}
						isReply={isReply}
						isSearchMessage={isSearchMessage}
						isInPinMsg={isInPinMsg}
						typeOfBacktick={element.type}
						messageId={messageId}
						onContextMenu={onContextMenu}
						quickReaction={s === trailingSocialStart ? cardQuickReaction : undefined}
					/>
				);
				rangeNodes.push(wrapWithStyle(linkNode, styleAt(styleTokens, s, e), `${keyPrefix}link-${s}-${messageId}`));
				rangeLastIndex = e;
				continue;
			}

			const gapEnd = Math.min(s, end);
			if (rangeLastIndex < gapEnd) {
				pushPlainRange(rangeLastIndex, gapEnd, 'gap');
			}

			if (element.kindOf === ETokenMessage.HASHTAGS) {
				const elemKey = `${keyPrefix}hashtag-${s}-${messageId}`;
				rangeNodes.push(
					wrapWithStyle(
						<ChannelHashtag
							key={elemKey}
							isTokenClickAble={isTokenClickAble}
							isJumMessageEnabled={isJumMessageEnabled}
							channelHashtagId={element.channelId || ''}
							channelLabel={element.channelLabel}
							channelType={element.channelType}
							channelPrivate={element.channelPrivate}
							clanId={element.clanId}
							parentId={element.parentId}
							channelId={element.channelId}
						/>,
						styleAt(styleTokens, s, e),
						elemKey
					)
				);
			} else if (element.kindOf === ETokenMessage.MENTIONS && element.user_id && element.user_id !== '0') {
				const elemKey = `${keyPrefix}mentionUser-${s}-${messageId}`;
				rangeNodes.push(
					wrapWithStyle(
						<MentionContent
							key={elemKey}
							element={element}
							contentInElement={contentInElement}
							isTokenClickAble={isTokenClickAble}
							isJumMessageEnabled={isJumMessageEnabled}
							mode={mode}
							index={index}
							s={s}
							mention={element.username}
							onCloseTooltip={onCloseTooltip}
						/>,
						styleAt(styleTokens, s, e),
						elemKey
					)
				);
			} else if (element.kindOf === ETokenMessage.MENTIONS && element.role_id) {
				const elemKey = `${keyPrefix}mentionRole-${s}-${messageId}`;
				rangeNodes.push(
					wrapWithStyle(
						<RoleMentionContent
							key={elemKey}
							element={element}
							contentInElement={contentInElement}
							isTokenClickAble={isTokenClickAble}
							isJumMessageEnabled={isJumMessageEnabled}
							mode={mode}
							index={index}
							s={s}
						/>,
						styleAt(styleTokens, s, e),
						elemKey
					)
				);
			} else if (element.kindOf === ETokenMessage.EMOJIS) {
				const elemKey = `${keyPrefix}emoji-${s}-${messageId}`;
				rangeNodes.push(
					wrapWithStyle(
						<EmojiMarkup
							key={elemKey}
							isOne={Number(t?.length) - 1 === Number(element?.e) - Number(element.s)}
							emojiSyntax={contentInElement ?? ''}
							onlyEmoji={isOnlyContainEmoji ?? false}
							emojiId={element.emojiid ?? ''}
						/>,
						styleAt(styleTokens, s, e),
						elemKey
					)
				);
			} else if (element.kindOf === ETokenMessage.VOICE_LINKS) {
				const elemKey = `${keyPrefix}voiceLink-${s}-${messageId}`;
				rangeNodes.push(
					wrapWithStyle(
						<VoiceLinkContent
							key={elemKey}
							isTokenClickAble={isTokenClickAble}
							isJumMessageEnabled={isJumMessageEnabled}
							contentInElement={contentInElement}
							messageId={messageId}
							onContextMenu={onContextMenu}
						/>,
						styleAt(styleTokens, s, e),
						elemKey
					)
				);
			} else if (element.kindOf === ETokenMessage.MARKDOWNS) {
				if (element.type === EBacktickType.VOICE_LINK) {
					const elemKey = `${keyPrefix}voiceLink-${s}-${messageId}`;
					rangeNodes.push(
						wrapWithStyle(
							<VoiceLinkContent
								key={elemKey}
								isTokenClickAble={isTokenClickAble}
								isJumMessageEnabled={isJumMessageEnabled}
								contentInElement={contentInElement}
								messageId={messageId}
								onContextMenu={onContextMenu}
							/>,
							styleAt(styleTokens, s, e),
							elemKey
						)
					);
				} else if (element.type === EBacktickType.OGP_PREVIEW) {
					if (!isSending && !isReply) {
						const url = element.url || '';
						const invite = parseMezonInviteUrl(url);
						const ogpQuickReaction = s === trailingOgpStart ? cardQuickReaction : undefined;
						if (invite?.kind === 'clan') {
							rangeNodes.push(
								<InvitePreviewCard
									invite={invite}
									key={`${keyPrefix}invite-${s}-${messageId}`}
									element={element}
									url={url}
									quickReaction={ogpQuickReaction}
								/>
							);
						} else {
							rangeNodes.push(
								<OgpEmbed
									profileInvite={invite}
									key={`${keyPrefix}ogp-${s}-${messageId}`}
									url={url}
									senderId={senderId}
									description={element.description}
									image={element.image}
									title={element.title}
									messageId={messageId}
									topicId={topicId}
									isSearchMessage={isSearchMessage}
									quickReaction={ogpQuickReaction}
								/>
							);
						}
					}
				} else {
					let backtickContent = contentInElement ?? '';

					if (isJumMessageEnabled) {
						backtickContent = backtickContent.replace(/\n/g, '');

						if (element.type === EBacktickType.TRIPLE) {
							backtickContent = backtickContent.replace(/```/g, '`');
						}
					} else {
						if (element.type !== EBacktickType.CODE && element.type !== EBacktickType.PRE) {
							backtickContent = convertMarkdown(backtickContent, element.type as EBacktickType);
						}
					}
					rangeNodes.push(
						<MarkdownContent
							key={`${keyPrefix}markdown-${s}-${messageId}`}
							isBacktick={true}
							isTokenClickAble={isTokenClickAble}
							isJumMessageEnabled={isJumMessageEnabled}
							content={backtickContent}
							isInPinMsg={isInPinMsg}
							typeOfBacktick={element.type}
							language={element.language}
							messageId={messageId}
							onContextMenu={onContextMenu}
						/>
					);
				}
			} else if (contentInElement) {
				pushPlainRange(s, e, 'elem');
			}

			rangeLastIndex = e;
		}

		if (t && rangeLastIndex < end) {
			pushPlainRange(rangeLastIndex, end, 'end');
		}

		return rangeNodes;
	};
	const content2 = (() => {
		const textLen = t?.length ?? 0;
		const contentEnd = elements.reduce(
			(end, element) => ((element.s ?? 0) < end && (element.e ?? 0) > end ? (element.e ?? 0) : end),
			t?.trimEnd().length ?? 0
		);
		const formattedContent: React.ReactNode[] = [];
		const lastBlockLine = blockLines[blockLines.length - 1];
		const isEndOnBlockLine = isQuickReactionAtEnd && !isQuickReactionInCard && !!lastBlockLine && lastBlockLine.lineEnd >= contentEnd;
		const isAnchorBeforeTrailing = isQuickReactionAtEnd && !isQuickReactionInCard && !isEndOnBlockLine && contentEnd < textLen;
		const isEndOnCodeBlock =
			isQuickReactionAtEnd &&
			!isQuickReactionInCard &&
			!isEndOnBlockLine &&
			mkm.some((item) => (item.type === EBacktickType.TRIPLE || item.type === EBacktickType.PRE) && !t?.slice(item.e ?? 0).trim());
		const quickReactionAnchor = quickReaction ? (
			<span
				key={`quick-reaction-${messageId}`}
				className={`relative w-0 h-0 ${isEndOnCodeBlock ? 'block ml-auto -left-4 -top-1' : 'inline-block align-middle left-2.5'}`}
			>
				{quickReaction}
			</span>
		) : null;

		if (blockLines.length === 0) {
			if (isAnchorBeforeTrailing) {
				formattedContent.push(...renderRange(0, contentEnd), quickReactionAnchor, ...renderRange(contentEnd, textLen, 'tail-', true));
			} else {
				formattedContent.push(...renderRange(0, textLen, '', true));
			}
		} else if (t) {
			let cursor = 0;
			blockLines.forEach((block, blockIdx) => {
				const blockQuickReaction = isEndOnBlockLine && block === lastBlockLine ? quickReactionAnchor : null;
				if (cursor < block.lineStart) {
					const plainEnd = block.lineStart - 1;
					if (cursor < plainEnd) {
						formattedContent.push(...renderRange(cursor, plainEnd, `pre${blockIdx}-`));
					}
					formattedContent.push(
						<span key={`nl-before-${block.lineStart}-${messageId}`} className="hidden">
							{'\n'}
						</span>
					);
				}

				if (block.kind === 'quote') {
					formattedContent.push(
						<div
							key={`quote-${block.lineStart}-${messageId}`}
							className="border-l-4 border-[var(--text-theme-primary)] pl-3 opacity-90"
							data-md-prefix={t.slice(block.lineStart, block.contentStart)}
						>
							<span className="hidden">{t.slice(block.markerStart, block.contentStart)}</span>
							{renderRange(block.contentStart, block.lineEnd, `b${blockIdx}-`)}
							{blockQuickReaction}
						</div>
					);
				} else if (block.kind === 'hr') {
					formattedContent.push(
						<div key={`hr-${block.lineStart}-${messageId}`} className="flex items-center py-1.5">
							<span className="hidden">{t.slice(block.lineStart, block.lineEnd)}</span>
							<hr className="flex-1 border-[var(--border-primary)]" />
							{blockQuickReaction}
						</div>
					);
				} else if (block.kind === 'table') {
					const rows = block.rows ?? [];
					const columns = Math.max(...rows.map((row) => row.length));
					let hiddenFrom = block.lineStart;
					const renderRow = (row: Array<{ s: number; e: number }>, rowIdx: number) => (
						<tr key={`tr-${rowIdx}`}>
							{Array.from({ length: Math.max(columns, row.length) }, (_, colIdx) => {
								const cell = row[colIdx];
								const CellTag = rowIdx === 0 ? 'th' : 'td';
								const cellKey = `b${blockIdx}-${rowIdx}-${colIdx}-`;
								const cellNodes: React.ReactNode[] = [];
								if (cell) {
									cellNodes.push(
										<span key={`${cellKey}before`} className="hidden">
											{t.slice(hiddenFrom, cell.s)}
										</span>
									);
									let from = cell.s;
									for (let i = cell.s; i < cell.e; i++) {
										if (t[i] === '\\' && t[i + 1] === '|' && !hasElementCoveringPosition(elements, prefixMaxEnd, i)) {
											cellNodes.push(
												...renderRange(from, i, `${cellKey}${from}-`),
												<span key={`${cellKey}esc-${i}`} className="hidden">
													\
												</span>
											);
											from = i + 1;
										}
									}
									cellNodes.push(...renderRange(from, cell.e, `${cellKey}${from}-`));
									hiddenFrom = cell.e;
									if (rowIdx === rows.length - 1 && colIdx === row.length - 1) {
										cellNodes.push(
											<span key={`${cellKey}after`} className="hidden">
												{t.slice(cell.e, block.lineEnd)}
											</span>
										);
									}
								}
								return (
									<CellTag
										key={cellKey}
										className={`border-theme-primary px-2 py-1 align-top ${rowIdx === 0 ? 'font-semibold bg-item-theme' : ''}`}
										style={{ textAlign: block.align?.[colIdx] ?? 'left' }}
									>
										{cellNodes}
									</CellTag>
								);
							})}
						</tr>
					);
					const table = (
						<table className="border-collapse">
							<thead>{rows.slice(0, 1).map(renderRow)}</thead>
							<tbody>{rows.slice(1).map((row, idx) => renderRow(row, idx + 1))}</tbody>
						</table>
					);
					formattedContent.push(
						<div key={`table-${block.lineStart}-${messageId}`} className="flex items-end py-1">
							<div className="min-w-0 overflow-x-auto overflow-y-hidden">
								{isSearchMessage ? (
									<>
										<div
											ref={markClippedTable}
											className="peer w-fit [[data-search-item]_&]:max-h-48 overflow-hidden data-[clipped]:[mask-image:linear-gradient(to_bottom,#000_50%,transparent)]"
										>
											{table}
										</div>
										<button
											type="button"
											data-search-jump
											className="hidden peer-data-[clipped]:flex sticky left-0 items-center gap-1 mt-1 text-xs text-theme-primary hover:underline"
										>
											<MezonIcon icon={MzIcons16.mzChevronDown} />
											{translate('searchMessageChannel:jump')}
										</button>
									</>
								) : (
									table
								)}
							</div>
							{blockQuickReaction && <span className="pb-4">{blockQuickReaction}</span>}
						</div>
					);
				} else {
					const markerEnd = block.markerStart + block.marker.length;
					formattedContent.push(
						<div
							key={`list-${block.lineStart}-${messageId}`}
							className="flex"
							style={{ paddingLeft: block.depth * 20 }}
							data-md-prefix={t.slice(block.lineStart, block.contentStart)}
						>
							<span className="hidden">{t.slice(block.lineStart, block.markerStart)}</span>
							{block.checked !== undefined ? (
								<span className="select-none w-5 shrink-0 flex justify-center pt-[0.2em]" data-ignore-on-paste="true">
									<input
										type="checkbox"
										checked={block.checked}
										readOnly
										tabIndex={-1}
										className="pointer-events-none w-3.5 h-3.5 accent-[#5865f2]"
									/>
								</span>
							) : block.kind === 'ul' ? (
								<span className="select-none w-5 shrink-0 text-center" data-ignore-on-paste="true">
									{block.marker}
								</span>
							) : (
								<span className="min-w-[1.5rem] shrink-0 text-right pr-1" data-ignore-on-paste="true">
									{block.marker}
								</span>
							)}
							<span className="hidden">{t.slice(markerEnd, block.contentStart)}</span>
							<div className="min-w-0 flex-1">
								{renderRange(block.contentStart, block.lineEnd, `b${blockIdx}-`)}
								{blockQuickReaction}
							</div>
						</div>
					);
				}

				if (block.lineEnd < textLen) {
					formattedContent.push(
						<span key={`nl-after-${block.lineEnd}-${messageId}`} className="hidden">
							{'\n'}
						</span>
					);
					cursor = block.lineEnd + 1;
				} else {
					cursor = block.lineEnd;
				}
			});

			if (isAnchorBeforeTrailing) {
				formattedContent.push(...renderRange(cursor, contentEnd, 'post-'), quickReactionAnchor, ...renderRange(contentEnd, textLen, 'tail-'));
			} else if (cursor < textLen) {
				formattedContent.push(...renderRange(cursor, textLen, 'post-'));
			}
			formattedContent.push(...renderRange(textLen, textLen, 'trail-', true));
		}

		if (isEditted) {
			formattedContent.push(
				<p
					key={`edited-status-${textLen}-end`}
					className="ml-[5px] inline opacity-50 text-[9px] self-center font-semibold text-theme-message w-[50px] select-none"
				>
					({translate('message.edited')})
				</p>
			);
		}

		if (quickReactionAnchor && !isEndOnBlockLine && !isQuickReactionInCard && !isAnchorBeforeTrailing) {
			formattedContent.push(quickReactionAnchor);
		}

		return formattedContent;
	})();

	const divRef = useRef<HTMLDivElement>(null);

	useEffect(installMessageCopyHandler, []);

	const handleCopy = (event: React.ClipboardEvent<HTMLDivElement>) => {
		const { startIndex, endIndex } = getSelectionRange(divRef.current);

		const isSelectionHasMention = mentions?.find((mention) => {
			return (mention.s || 0) >= startIndex && (mention.e as number) <= endIndex;
		});

		if (isSelectionHasMention) {
			if (onCopy) {
				onCopy(event, startIndex, endIndex);
			}
			return;
		}
	};

	return (
		<div
			ref={divRef}
			onClick={onClickToMessage}
			onCopy={handleCopy}
			style={
				isJumMessageEnabled
					? {
							whiteSpace: 'nowrap',
							overflow: 'hidden',
							textOverflow: 'ellipsis',
							minHeight: 30,
							textAlign: 'left'
						}
					: {
							whiteSpace: 'break-spaces',
							overflowWrap: 'break-word',
							fontFeatureSettings: "'mkmk' 0",
							minHeight: 30,
							textAlign: 'left'
						}
			}
			className={`w-full ${isDeletedMessage ? 'text-theme-primary italic' : isJumMessageEnabled ? 'whitespace-pre-line gap-1 text-theme-message text-theme-message-hover cursor-pointer' : 'text-theme-message'} ${isEphemeral ? 'opacity-80 italic text-[#5865F2] ' : ''} ${isSending ? 'opacity-50' : ''}
      `}
		>
			{code === TypeMessage.MessageBuzz ? <span className="text-red-500">{content2}</span> : content2}
		</div>
	);
};

export const MessageLine = memo(MessageLineComponent);
interface VoiceLinkContentProps {
	isTokenClickAble: boolean;
	isJumMessageEnabled: boolean;
	contentInElement: string | undefined;
	messageId?: string;
	onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
}

export const VoiceLinkContent = ({ isTokenClickAble, isJumMessageEnabled, contentInElement, messageId, onContextMenu }: VoiceLinkContentProps) => {
	return (
		<MarkdownContent
			isLink={true}
			isTokenClickAble={isTokenClickAble}
			isJumMessageEnabled={isJumMessageEnabled}
			content={contentInElement}
			messageId={messageId}
			onContextMenu={onContextMenu}
		/>
	);
};

interface MentionContentProps {
	element: ElementToken;
	contentInElement: string | undefined;
	isTokenClickAble: boolean;
	isJumMessageEnabled: boolean;
	mode: number;
	index: number;
	s: number;
	mention?: string;
	onCloseTooltip?: () => void;
}

export const MentionContent = ({
	mention,
	element,
	contentInElement,
	isTokenClickAble,
	isJumMessageEnabled,
	mode,
	onCloseTooltip
}: MentionContentProps) => {
	return (
		<MentionUser
			isTokenClickAble={isTokenClickAble}
			isJumMessageEnabled={isJumMessageEnabled}
			tagUserName={contentInElement ?? ''}
			tagUserId={element.user_id}
			mode={mode}
			mention={mention}
			onCloseTooltip={onCloseTooltip}
		/>
	);
};

interface RoleMentionContentProps {
	element: ElementToken;
	contentInElement: string | undefined;
	isTokenClickAble: boolean;
	isJumMessageEnabled: boolean;
	mode: number;
	index: number;
	s: number;
}

export const RoleMentionContent = ({ element, contentInElement, isTokenClickAble, isJumMessageEnabled, mode }: RoleMentionContentProps) => {
	return (
		<MentionUser
			isTokenClickAble={isTokenClickAble}
			isJumMessageEnabled={isJumMessageEnabled}
			tagRoleName={contentInElement ?? ''}
			tagRoleId={element.role_id}
			mode={mode}
		/>
	);
};
