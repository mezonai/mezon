import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import ClanLiveStats from './ClanLiveStats';
import { getClanHashtags, getClanHref, getClanInitials, type DiscoverClan } from './communityUtils';

interface ClanIndexProps {
	clans: DiscoverClan[];
	loading?: boolean;
	startIndex?: number;
	showRank?: boolean;
	onSelect?: (clan: DiscoverClan, meta: { section?: string; position?: number }) => void;
}

const LIST_CLASS = 'grid grid-cols-1 lg:grid-cols-2 lg:gap-x-12';
const ROW_CLASS = 'flex items-center gap-3 sm:gap-4 py-3 min-h-[89px]';

const ClanIndex: React.FC<ClanIndexProps> = ({ clans, loading, startIndex = 0, showRank = true, onSelect }) => {
	if (loading) {
		return (
			<div className={LIST_CLASS} aria-hidden>
				{Array.from({ length: 6 }).map((_, index) => (
					<div key={index} className={`border-t border-[#131221]/10 ${ROW_CLASS}`}>
						<div className="h-12 w-12 sm:h-14 sm:w-14 shrink-0 rounded-full skeleton" />
						<div className="flex-1 min-w-0 space-y-2">
							<div className="h-5 w-1/2 skeleton" />
							<div className="h-4 w-3/4 skeleton" />
							<div className="h-3 w-1/3 skeleton" />
						</div>
					</div>
				))}
			</div>
		);
	}

	return (
		<ol className={LIST_CLASS}>
			{clans.map((clan, index) => (
				<IndexRow
					key={clan.clan_id || clan.short_url || index}
					clan={clan}
					index={startIndex + index}
					showRank={showRank}
					onSelect={onSelect}
				/>
			))}
		</ol>
	);
};

const IndexRow = ({
	clan,
	index,
	showRank,
	onSelect
}: {
	clan: DiscoverClan;
	index: number;
	showRank: boolean;
	onSelect?: (clan: DiscoverClan, meta: { section?: string; position?: number }) => void;
}) => {
	const { t } = useTranslation(['discover', 'onBoardingClan']);
	const [error, setError] = useState(false);
	const name = clan.clan_name || t('detail.unnamed');
	const src = clan.banner || clan.clan_logo;
	const tags = getClanHashtags(clan).slice(0, 2);

	return (
		<li className="min-w-0 border-t border-[#131221]/10">
			<Link
				to={getClanHref(clan)}
				onClick={() => onSelect?.(clan, { section: 'index', position: index })}
				className={`group ${ROW_CLASS} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5865f2]`}
			>
				{showRank ? (
					<span className="w-6 sm:w-8 shrink-0 text-base sm:text-xl font-light tabular-nums text-[#4752c4] group-hover:text-[#5865f2] transition-colors">
						{String(index + 1).padStart(2, '0')}
					</span>
				) : null}
				<div className="h-12 w-12 sm:h-14 sm:w-14 shrink-0 rounded-full overflow-hidden ring-2 ring-[#8960e0]/25 group-hover:ring-[#5865f2] transition-shadow bg-[#404eed]">
					{src && !error ? (
						<img src={src} alt="" className="w-full h-full object-cover" onError={() => setError(true)} loading="lazy" />
					) : (
						<div className="w-full h-full flex items-center justify-center text-white text-base font-bold">{getClanInitials(name)}</div>
					)}
				</div>
				<div className="min-w-0 flex-1">
					<h3 className="truncate text-[17px] sm:text-[20px] leading-6 font-extrabold tracking-[-0.02em] text-[#131221] group-hover:text-[#5865f2] transition-colors">
						{name}
					</h3>
					<p className="truncate text-sm leading-5 text-[#5b6f8a]">{clan.description || t('card.fallbackDescription')}</p>
					<div className="mt-1 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs leading-4 text-[#6E4A9E]">
						<ClanLiveStats clan={clan} className="shrink-0 leading-4 !flex-nowrap !gap-x-1.5" />
						{tags.map((tag) => (
							<span key={tag} className="shrink-0 rounded-full bg-[#8960e0]/10 px-2">
								<span className="opacity-60">#</span>
								{t(`communitySettings.hashtags.items.${tag}`, { ns: 'onBoardingClan', defaultValue: tag })}
							</span>
						))}
					</div>
				</div>
			</Link>
		</li>
	);
};

export default ClanIndex;
