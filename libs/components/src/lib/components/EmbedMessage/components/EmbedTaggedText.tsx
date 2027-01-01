import { selectShownUser, useEnsureClanMembers } from '@mezon/core';
import { selectCurrentClanId, selectCurrentDmType, selectDmGroupCurrentId, selectMemberByIdAndClanId, useAppSelector } from '@mezon/store';
import type { IEmbedProps } from '@mezon/utils';
import { EMessageComponentType, getNameForPrioritize, isRealClanId } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import ChannelHashtag from '../../MarkdownFormatText/HashTag';
import MentionUser from '../../MarkdownFormatText/MentionUser';

interface EmbedTaggedTextProps {
	text: string;
	hasCode?: boolean;
}

type EmbedTagToken = { type: 'text'; value: string } | { type: 'channel'; id: string } | { type: 'user'; id: string };

const CODE_BLOCK_RE = /(`{3}`?)[\s\S]*?\1/g;
const EMBED_TAG_RE = /`[^`\n]+`|<([#@])([1-9]\d{0,18})>/g;

function parseEmbedTags(text: string, hasCode = true): { tokens: EmbedTagToken[]; userIds: string[] } {
	const tokens: EmbedTagToken[] = [];
	const userIds: string[] = [];
	const outsideBlocks = hasCode ? text.replace(CODE_BLOCK_RE, (block) => block.replace(/[^\n]/g, ' ')) : text.replace(/`/g, ' ');
	let lastIndex = 0;
	for (let match = EMBED_TAG_RE.exec(outsideBlocks); match !== null; match = EMBED_TAG_RE.exec(outsideBlocks)) {
		if (!match[1]) continue;
		if (match.index > lastIndex) {
			tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
		}
		if (match[1] === '#') {
			tokens.push({ type: 'channel', id: match[2] });
		} else {
			tokens.push({ type: 'user', id: match[2] });
			userIds.push(match[2]);
		}
		lastIndex = match.index + match[0].length;
	}
	if (lastIndex < text.length) {
		tokens.push({ type: 'text', value: text.slice(lastIndex) });
	}
	return { tokens, userIds };
}

function LoadMembers({ userIds }: { userIds: string[] }) {
	useEnsureClanMembers(useAppSelector(selectCurrentClanId), userIds);
	return null;
}

export function EmbedTagMembers({ description, fields }: Pick<IEmbedProps, 'description' | 'fields'>) {
	const userIds = useMemo(() => {
		const descriptions: unknown[] = [description];
		const fieldList = Array.isArray(fields) ? fields : [];
		fieldList.forEach(({ inputs }) => {
			if (inputs?.type === EMessageComponentType.RADIO && Array.isArray(inputs.component))
				descriptions.push(...inputs.component.map((option) => option?.description));
		});
		return [
			...descriptions.flatMap((text) => parseEmbedTags(String(text || '').replace(/\*\*/g, ''), false).userIds),
			...fieldList.flatMap(({ value }) => parseEmbedTags(String(value || '')).userIds)
		];
	}, [description, fields]);
	return userIds.length > 0 ? <LoadMembers userIds={userIds} /> : null;
}

function EmbedUserTag({ userId, clanId, dmId, mode }: { userId: string; clanId?: string; dmId?: string | null; mode: number }) {
	const { t } = useTranslation('userProfile');
	const memberName = useAppSelector((state) => {
		const member = clanId ? selectMemberByIdAndClanId(state, clanId, userId) : undefined;
		const clanName = getNameForPrioritize(member?.clan_nick, member?.user?.display_name, member?.user?.username);
		if (clanName) return clanName;
		const user = selectShownUser(state, userId, dmId);
		return getNameForPrioritize('', user?.display_name, user?.username) || '';
	});
	return (
		<MentionUser
			tagUserId={userId}
			tagUserName={`@${memberName || t('labels.unknownUser')}`}
			mode={mode}
			isTokenClickAble={true}
			isJumMessageEnabled={false}
		/>
	);
}

function EmbedTaggedContent({ tokens, hasUserTags }: { tokens: EmbedTagToken[]; hasUserTags: boolean }) {
	const currentClanId = useAppSelector(selectCurrentClanId);
	const clanId = isRealClanId(currentClanId) ? currentClanId : undefined;
	const dmId = useAppSelector((state) => (!clanId && hasUserTags ? selectDmGroupCurrentId(state) : undefined));
	const dmType = useAppSelector((state) => (!clanId && hasUserTags ? selectCurrentDmType(state) : undefined));
	const mentionMode = clanId
		? ChannelStreamMode.STREAM_MODE_CHANNEL
		: dmType === ChannelType.CHANNEL_TYPE_GROUP
			? ChannelStreamMode.STREAM_MODE_GROUP
			: ChannelStreamMode.STREAM_MODE_DM;

	return (
		<span className="[overflow-wrap:anywhere] [&_[data-entity-type]]:!inline [&_svg]:inline-block [&_svg]:shrink-0 [&_a]:!whitespace-normal [&_span>span]:!whitespace-normal">
			{tokens.map((token, index) => {
				if (token.type === 'text') {
					return token.value;
				}
				if (token.type === 'channel') {
					return (
						<ChannelHashtag
							key={`ch-${index}-${token.id}`}
							channelHashtagId={token.id}
							clanId={clanId}
							isTokenClickAble={true}
							isJumMessageEnabled={false}
						/>
					);
				}
				return <EmbedUserTag key={`u-${index}-${token.id}`} userId={token.id} clanId={clanId} dmId={dmId} mode={mentionMode} />;
			})}
		</span>
	);
}

export function EmbedTaggedText({ text, hasCode }: EmbedTaggedTextProps): ReactNode {
	if (!text || typeof text !== 'string' || !text.includes('<')) {
		return text;
	}
	const { tokens, userIds } = parseEmbedTags(text, hasCode);
	if (tokens.every((token) => token.type === 'text')) {
		return text;
	}
	return <EmbedTaggedContent tokens={tokens} hasUserTags={userIds.length > 0} />;
}
