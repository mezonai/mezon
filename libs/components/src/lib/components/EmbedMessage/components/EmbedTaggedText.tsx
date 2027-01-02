import { selectShownUser } from '@mezon/core';
import {
	selectChannelDetailById,
	selectCurrentClanId,
	selectCurrentDmType,
	selectDmGroupCurrentId,
	selectMemberByIdAndClanId,
	useAppSelector
} from '@mezon/store';
import { getNameForPrioritize, isRealClanId } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import ChannelHashtag from '../../MarkdownFormatText/HashTag';
import MentionUser from '../../MarkdownFormatText/MentionUser';

interface EmbedTaggedTextProps {
	text: string;
	hasCode?: boolean;
}

type EmbedTagToken = { type: 'text'; value: string } | { type: 'channel' | 'user'; id: string; name: string };

const CODE_BLOCK_RE = /(`{3}`?)[\s\S]*?\1/g;
const EMBED_TAG_RE = /`[^`\n]+`|<([#@])([1-9]\d{0,18})(?:\|(?:(?!<[#@])[^>\n])*)?>/g;

function parseEmbedTags(text: string, hasCode = true): EmbedTagToken[] {
	const tokens: EmbedTagToken[] = [];
	const outsideBlocks = hasCode ? text.replace(CODE_BLOCK_RE, (block) => block.replace(/[^\n]/g, ' ')) : text.replace(/`/g, ' ');
	let lastIndex = 0;
	for (let match = EMBED_TAG_RE.exec(outsideBlocks); match !== null; match = EMBED_TAG_RE.exec(outsideBlocks)) {
		if (!match[1]) continue;
		if (match.index > lastIndex) {
			tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
		}
		lastIndex = match.index + match[0].length;
		const name = text.slice(match.index + match[2].length + 3, lastIndex - 1).trim();
		tokens.push({ type: match[1] === '#' ? 'channel' : 'user', id: match[2], name });
	}
	if (lastIndex < text.length) {
		tokens.push({ type: 'text', value: text.slice(lastIndex) });
	}
	return tokens;
}

function EmbedUserTag({
	userId,
	sentName,
	clanId,
	dmId,
	mode
}: {
	userId: string;
	sentName: string;
	clanId?: string;
	dmId?: string | null;
	mode: number;
}) {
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
			tagUserName={`@${memberName || sentName || t('labels.unknownUser')}`}
			mode={mode}
			isTokenClickAble={true}
			isJumMessageEnabled={false}
		/>
	);
}

function EmbedChannelTag({ channelId, sentName, clanId }: { channelId: string; sentName: string; clanId?: string }) {
	const isLookedUp = useAppSelector((state) => selectChannelDetailById(state, channelId) !== undefined);

	return (
		<ChannelHashtag
			channelHashtagId={channelId}
			channelLabel={isLookedUp ? undefined : sentName}
			channelType={ChannelType.CHANNEL_TYPE_CHANNEL}
			clanId={clanId}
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
					return <EmbedChannelTag key={`ch-${index}-${token.id}`} channelId={token.id} sentName={token.name} clanId={clanId} />;
				}
				return (
					<EmbedUserTag
						key={`u-${index}-${token.id}`}
						userId={token.id}
						sentName={token.name}
						clanId={clanId}
						dmId={dmId}
						mode={mentionMode}
					/>
				);
			})}
		</span>
	);
}

export function EmbedTaggedText({ text, hasCode }: EmbedTaggedTextProps): ReactNode {
	if (!text || typeof text !== 'string' || !text.includes('<')) {
		return text;
	}
	const tokens = parseEmbedTags(text, hasCode);
	if (tokens.every((token) => token.type === 'text')) {
		return text;
	}
	return <EmbedTaggedContent tokens={tokens} hasUserTags={tokens.some((token) => token.type === 'user')} />;
}
