import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FEATURED_CLAN_ID, PAGINATION } from '../../constants/constants';
import { useDiscover } from '../../context/DiscoverContext';
import CategoryChips from './CategoryChips';
import ClanIndex from './ClanIndex';
import ClanOrbit from './ClanOrbit';
import ClanPager from './ClanPager';
import EmptyDiscoverState from './EmptyDiscoverState';
import FilterSheet, { FilterBar } from './FilterBar';
import Footer from './Footer';
import HeaderMezon from './HeaderMezon';
import StageHero from './StageHero';
import { clanMatchesId, isSameClan, pickFeaturedClans, searchClans, trackDiscoverEvent, type DiscoverClan } from './communityUtils';

export default function DiscoverPage() {
	const { t } = useTranslation(['discover', 'onBoardingClan']);
	const {
		clans,
		allClans,
		fullListPending,
		clansMatchFilters,
		stageClans,
		featuredClan: pinnedClan,
		loading,
		error,
		searchTerm,
		committedQuery,
		selectedHashtags,
		sort,
		verifiedOnly,
		currentPage,
		pageCount,
		handleSearch,
		handleToggleHashtag,
		handleSortChange,
		handleVerifiedOnly,
		goToPage,
		clearFilters,
		retry
	} = useDiscover();
	const [sideBarIsOpen, setSideBarIsOpen] = useState(false);
	const [filtersOpen, setFiltersOpen] = useState(false);
	const isSearching = committedQuery.trim().length >= 2;
	const isBrowsing = !isSearching && selectedHashtags.length === 0;
	const usesFullList = isSearching || sort !== 'recommended';
	const sourceClans = useMemo(
		() => (usesFullList ? (allClans ?? (clansMatchFilters ? clans : [])) : clans),
		[allClans, clans, clansMatchFilters, usesFullList]
	);

	const filteredClans = useMemo(() => {
		const visible = sourceClans.filter((clan) => Boolean(clan) && (!verifiedOnly || Boolean(clan.verified)));
		return searchClans(visible, committedQuery, sort);
	}, [sourceClans, committedQuery, sort, verifiedOnly]);

	const listPageCount = usesFullList ? Math.max(1, Math.ceil(filteredClans.length / PAGINATION.ITEMS_PER_PAGE)) : pageCount;
	const listPage = usesFullList ? Math.min(currentPage, listPageCount) : currentPage;
	const pageClans = useMemo(
		() => (usesFullList ? filteredClans.slice((listPage - 1) * PAGINATION.ITEMS_PER_PAGE, listPage * PAGINATION.ITEMS_PER_PAGE) : filteredClans),
		[filteredClans, listPage, usesFullList]
	);

	const featuredClan = useMemo(() => {
		const pool = stageClans.length ? stageClans : clans;
		if (pinnedClan) return pinnedClan;
		if (FEATURED_CLAN_ID) {
			const configured = pool.find((clan) => clanMatchesId(clan, FEATURED_CLAN_ID));
			if (configured) return configured;
		}
		return pickFeaturedClans(pool, 1)[0];
	}, [clans, pinnedClan, stageClans]);
	const orbitClans = useMemo(() => {
		if (!isBrowsing) return [];
		const pool = (stageClans.length ? stageClans : clans).filter((clan) => Boolean(clan) && (!verifiedOnly || Boolean(clan.verified)));
		const lead = featuredClan && (!verifiedOnly || featuredClan.verified) ? featuredClan : undefined;
		if (!lead) return pool.slice(0, 12);
		const rest = pool.filter((clan) => !isSameClan(clan, lead));
		return [lead, ...rest].slice(0, 12);
	}, [clans, featuredClan, isBrowsing, stageClans, verifiedOnly]);

	const listedClans = useMemo(() => {
		if (!isBrowsing || sort !== 'recommended' || currentPage !== 1 || !featuredClan || (verifiedOnly && !featuredClan.verified)) {
			return pageClans;
		}
		const rest = pageClans.filter((clan) => !isSameClan(clan, featuredClan));
		return [featuredClan, ...rest];
	}, [currentPage, featuredClan, pageClans, isBrowsing, sort, verifiedOnly]);
	const showLoading = loading || (usesFullList && fullListPending && listedClans.length === 0);
	const fullListFailed = usesFullList && !allClans && !fullListPending;
	const showError = usesFullList ? fullListFailed && listedClans.length === 0 : Boolean(error) && !sourceClans.length;

	const countPending = usesFullList && !allClans;
	const exploreHeading = useMemo(() => {
		if (isSearching) {
			if (countPending) return t('heading.matching', { query: committedQuery.trim() });
			return t('heading.search', { count: filteredClans.length, query: committedQuery.trim() });
		}
		if (countPending) return t('heading.default');
		if (selectedHashtags.length > 0) {
			const tagsLabel = selectedHashtags
				.map((tag) => `#${t(`communitySettings.hashtags.items.${tag}`, { ns: 'onBoardingClan', defaultValue: tag })}`)
				.join(', ');
			return t('heading.category', {
				count: filteredClans.length,
				category: tagsLabel
			});
		}
		return t('heading.default');
	}, [committedQuery, countPending, filteredClans.length, isSearching, selectedHashtags, t]);

	const activeFilterCount = selectedHashtags.length + Number(verifiedOnly);

	useEffect(() => {
		const prevTitle = document.title;
		document.title = `${t('title')} | Mezon`;
		trackDiscoverEvent('clan_discover_view');
		return () => {
			document.title = prevTitle;
		};
	}, [t]);

	useEffect(() => {
		if (committedQuery.trim().length >= 2) {
			if (countPending) return;
			trackDiscoverEvent('clan_search_result_view', { query: committedQuery, count: filteredClans.length });
		}
	}, [committedQuery, countPending, filteredClans.length]);

	useEffect(() => {
		const shouldNoIndex = committedQuery.trim().length >= 2 || selectedHashtags.length > 0 || !verifiedOnly;
		let robots = document.querySelector('meta[name="robots"]');
		const created = !robots;
		const prevContent = robots?.getAttribute('content') ?? null;
		if (!robots) {
			robots = document.createElement('meta');
			robots.setAttribute('name', 'robots');
			document.head.appendChild(robots);
		}
		robots.setAttribute('content', shouldNoIndex ? 'noindex,follow' : 'index,follow');
		return () => {
			if (created) {
				robots?.remove();
			} else if (prevContent !== null) {
				robots?.setAttribute('content', prevContent);
			} else {
				robots?.removeAttribute('content');
			}
		};
	}, [committedQuery, selectedHashtags, verifiedOnly]);

	const revealList = useCallback(() => {
		const section = document.getElementById('explore-communities');
		if (!section) return;
		if (typeof section.getBoundingClientRect === 'function') {
			const offset = Number.parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
			if (section.getBoundingClientRect().top <= offset + 1) return;
		}
		section.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}, []);

	const wasSearchingRef = useRef(false);
	useEffect(() => {
		if (isSearching && !wasSearchingRef.current) revealList();
		wasSearchingRef.current = isSearching;
	}, [isSearching, revealList]);

	useEffect(() => {
		if (selectedHashtags.length > 0) revealList();
	}, [selectedHashtags, revealList]);

	const onHashtagSelect = (tag: string) => {
		const cleanTag = tag.trim().replace(/^#/, '');
		const nextHashtags = selectedHashtags.some((t) => t.toLowerCase() === cleanTag.toLowerCase())
			? selectedHashtags.filter((t) => t.toLowerCase() !== cleanTag.toLowerCase())
			: [...selectedHashtags, cleanTag];

		handleToggleHashtag(tag);
		trackDiscoverEvent('clan_category_click', { category: cleanTag, hashtag: cleanTag });
		trackDiscoverEvent('clan_filter_apply', {
			category: nextHashtags.join(','),
			hashtags: nextHashtags,
			verified: verifiedOnly
		});
	};

	const handlePageChange = (page: number) => {
		goToPage(page);
		trackDiscoverEvent('clan_page_change', { page });
		document.getElementById('explore-communities')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	};

	const handleCardSelect = (clan: DiscoverClan, meta: { section?: string; position?: number }) => {
		trackDiscoverEvent('clan_card_click', {
			section: meta.section,
			position: meta.position,
			clan_id: clan.clan_id,
			query: committedQuery,
			category: selectedHashtags.join(','),
			hashtags: selectedHashtags.join(','),
			sort,
			verified: verifiedOnly
		});
	};

	const loadError = (
		<div className="text-center py-16">
			<h3 className="text-xl font-semibold mb-2">{t('error.title')}</h3>
			<button
				type="button"
				onClick={retry}
				className="mt-4 min-h-[44px] px-5 rounded-full bg-[#8960e0] text-white font-semibold hover:bg-[#7a52d4]"
			>
				{t('error.retry')}
			</button>
		</div>
	);

	return (
		<>
			<HeaderMezon overlay sideBarIsOpen={sideBarIsOpen} toggleSideBar={() => setSideBarIsOpen((open) => !open)} />
			<main className="bg-[var(--surface-page)] min-h-screen">
				<StageHero
					clan={featuredClan}
					loading={loading && !clans.length}
					onSelect={(clan) => handleCardSelect(clan, { section: 'stage', position: 0 })}
				>
					<CategoryChips selectedHashtags={selectedHashtags} onSelect={onHashtagSelect} variant="stage" />
				</StageHero>

				<section
					id="explore-communities"
					className="min-h-screen scroll-mt-[var(--navbar-height)] px-4 md:px-8 lg:px-12 pb-16 md:pb-24"
					aria-labelledby="explore-heading"
				>
					<FilterBar
						searchTerm={searchTerm}
						onSearch={handleSearch}
						verifiedOnly={verifiedOnly}
						sort={sort}
						onVerifiedOnly={handleVerifiedOnly}
						onSortChange={(next) => {
							handleSortChange(next);
							trackDiscoverEvent('clan_sort_change', { sort: next });
						}}
						onOpenMobileFilters={() => setFiltersOpen(true)}
						activeFilterCount={activeFilterCount}
					/>
					<h2 id="explore-heading" className="mt-4 mb-2 text-lg md:text-[22px] leading-7 font-extrabold tracking-[-0.02em] text-[#131221]">
						{exploreHeading}
					</h2>

					{showError ? (
						loadError
					) : showLoading ? (
						<div>
							<ClanIndex clans={[]} loading />
							<ClanPager page={listPage} pageCount={listPageCount} onPageChange={handlePageChange} disabled />
						</div>
					) : listedClans.length > 0 ? (
						<div>
							<ClanIndex
								clans={listedClans}
								startIndex={(listPage - 1) * PAGINATION.ITEMS_PER_PAGE}
								showRank={!isSearching}
								onSelect={handleCardSelect}
							/>
							{fullListFailed ? (
								loadError
							) : (
								<ClanPager page={listPage} pageCount={listPageCount} onPageChange={handlePageChange} disabled={loading} />
							)}
						</div>
					) : (
						<div>
							<EmptyDiscoverState
								query={committedQuery}
								hasFilters={Boolean(selectedHashtags.length > 0 || verifiedOnly)}
								onClearSearch={() => handleSearch('')}
								onClearFilters={() => clearFilters({ preserveSearch: committedQuery.trim().length >= 2 })}
								selectedHashtags={selectedHashtags}
								onHashtagSelect={onHashtagSelect}
							/>
							<ClanPager page={listPage} pageCount={listPageCount} onPageChange={handlePageChange} disabled={loading} />
						</div>
					)}
				</section>

				{isBrowsing ? <ClanOrbit clans={orbitClans} onSelect={handleCardSelect} /> : null}

				<section className="relative overflow-hidden bg-[#131221] text-white px-4 md:px-8 lg:px-12 py-20 md:py-28">
					<p className="pointer-events-none absolute -left-4 bottom-[-4vw] select-none text-[18vw] leading-none font-extrabold tracking-[-0.07em] text-white/[0.06]">
						CLAN
					</p>
					<h3 className="relative max-w-3xl text-3xl md:text-6xl font-extrabold tracking-[-0.05em] leading-[0.95] mb-4">
						{t('addClan.title')}
					</h3>
					<p className="relative text-white/70 max-w-xl text-lg">{t('addClan.body')}</p>
				</section>
			</main>
			<FilterSheet
				open={filtersOpen}
				onClose={() => setFiltersOpen(false)}
				selectedHashtags={selectedHashtags}
				verifiedOnly={verifiedOnly}
				onHashtagToggle={onHashtagSelect}
				onVerifiedOnly={handleVerifiedOnly}
				onReset={() => clearFilters()}
				resultCount={filteredClans.length}
			/>
			<Footer />
		</>
	);
}
