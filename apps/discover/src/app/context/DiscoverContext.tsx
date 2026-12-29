import { parseHashtags } from '@mezon/store';
import type { ApiClanDiscover, ApiClanDiscoverRequest, ApiListClanDiscover } from 'mezon-js';
import { Client } from 'mezon-js';
import { ListClanDiscover } from 'mezon-js-protobuf';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { DISCOVER_LAYOUT, FEATURED_CLAN_ID, PAGINATION, type DiscoverSort } from '../constants/constants';
import { clanMatchesId, isSameClan, type DiscoverClan } from '../pages/dicoverpage/communityUtils';
import { createInviteChecker } from '../services/clanInvite';

interface DiscoverContextType {
	clans: DiscoverClan[];
	allClans: DiscoverClan[] | null;
	fullListPending: boolean;
	clansMatchFilters: boolean;
	stageClans: DiscoverClan[];
	loading: boolean;
	loadingMore: boolean;
	error: string | null;
	searchTerm: string;
	committedQuery: string;
	selectedHashtags: string[];
	sort: DiscoverSort;
	verifiedOnly: boolean;
	hasMore: boolean;
	currentPage: number;
	pageCount: number;
	handleSearch: (term: string) => void;
	handleToggleHashtag: (tag: string) => void;
	handleSortChange: (sort: DiscoverSort) => void;
	handleVerifiedOnly: (value: boolean) => void;
	handleLoadMore: () => void;
	goToPage: (page: number) => void;
	clearFilters: (options?: { preserveSearch?: boolean }) => void;
	retry: () => void;
	fetchSingleClan: (clanId: string) => Promise<ApiClanDiscover | null>;
	inviteChecker: ReturnType<typeof createInviteChecker>;
	featuredClan: DiscoverClan | null;
}

const DiscoverContext = createContext<DiscoverContextType | undefined>(undefined);

const parseSort = (value: string | null): DiscoverSort => {
	if (value === 'largest' || value === 'newest' || value === 'recommended') return value;
	return 'recommended';
};

export const parseVerifiedOnly = (value: string | null): boolean => {
	const normalized = value?.trim().toLowerCase();
	if (normalized === '0' || normalized === 'false') return false;
	return true;
};

export type DiscoverClanRequest = ApiClanDiscoverRequest & {
	verified?: boolean;
};

export const requestKey = (request: DiscoverClanRequest) =>
	JSON.stringify({
		clan_id: request.clan_id || '',
		page_number: request.page_number || 0,
		item_per_page: request.item_per_page || 0,
		hashtags: request.hashtags || '',
		verified: Boolean(request.verified)
	});

const inflightDiscover = new Map<string, Promise<ApiListClanDiscover | null>>();

export const DiscoverProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
	const { t } = useTranslation('common');
	const location = useLocation();
	const [searchParams, setSearchParams] = useSearchParams();
	const [clans, setClans] = useState<DiscoverClan[]>([]);
	const [allState, setAllState] = useState<{ key: string; list: DiscoverClan[] } | null>(null);
	const [allFailedKey, setAllFailedKey] = useState<string | null>(null);
	const [clansKey, setClansKey] = useState<string | null>(null);
	const [stageClans, setStageClans] = useState<DiscoverClan[]>([]);
	const [featuredClan, setFeaturedClan] = useState<DiscoverClan | null>(null);
	const [loading, setLoading] = useState(() => {
		const path = typeof window === 'undefined' ? '' : window.location.pathname;
		return path === '/clans' || path === '/clans/';
	});
	const [loadingMore, setLoadingMore] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [pageCount, setPageCount] = useState(1);
	const [hasMore, setHasMore] = useState(true);
	const [searchInput, setSearchInput] = useState(searchParams.get('q') || '');
	const requestIdRef = useRef(0);
	const debounceRef = useRef<number | undefined>(undefined);
	const clientRef = useRef<Client | null>(null);
	const clansRef = useRef<DiscoverClan[]>([]);
	const stageClansRef = useRef<DiscoverClan[]>([]);
	const featuredClanRef = useRef<DiscoverClan | null>(null);
	const loadedPageRef = useRef<number | null>(null);
	const loadedHashtagsRef = useRef<string | null>(null);
	const loadedVerifiedRef = useRef<boolean | null>(null);
	const allRequestIdRef = useRef(0);
	const allKeyRef = useRef<string | null>(null);
	const needsAllClansRef = useRef(false);
	const tRef = useRef(t);
	clansRef.current = clans;
	stageClansRef.current = stageClans;
	featuredClanRef.current = featuredClan;
	tRef.current = t;

	const searchTerm = searchParams.get('q') || '';
	const hashtagsParam = searchParams.get('hashtags') || searchParams.get('category') || '';
	const selectedHashtags = useMemo(() => {
		return parseHashtags(hashtagsParam);
	}, [hashtagsParam]);
	const sort = parseSort(searchParams.get('sort'));
	const verifiedOnly = parseVerifiedOnly(searchParams.get('verified'));
	const pageFromUrl = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

	const isDiscoverIndex = location.pathname === '/clans' || location.pathname === '/clans/';
	const needsAllClans = searchTerm.trim().length >= 2 || sort !== 'recommended';
	needsAllClansRef.current = needsAllClans;
	const allClansKey = `${hashtagsParam}|${verifiedOnly}`;
	const allClans = allState && allState.key === allClansKey ? allState.list : null;
	const fullListPending = needsAllClans && !allClans && allFailedKey !== allClansKey;
	const clansMatchFilters = clansKey === allClansKey;

	const updateParams = useCallback(
		(patch: Record<string, string | null>, replace = true) => {
			const next = new URLSearchParams(searchParams);
			Object.entries(patch).forEach(([key, value]) => {
				if (!value) next.delete(key);
				else next.set(key, value);
			});
			setSearchParams(next, { replace });
		},
		[searchParams, setSearchParams]
	);

	const getClient = useCallback(() => {
		if (!clientRef.current) {
			const client = new Client(
				process.env.NX_CHAT_APP_API_KEY as string,
				process.env.NX_CHAT_APP_API_GW_HOST as string,
				process.env.NX_CHAT_APP_API_GW_PORT as string,
				process.env.NX_CHAT_APP_API_SECURE === 'true'
			);

			const transport = (client as unknown as { transport: Record<string, unknown> }).transport;
			if (transport && !transport._clanDiscoverPatched) {
				transport._clanDiscoverPatched = true;
				transport.clanDiscover = function (
					serverKey: string,
					pass: string,
					body: Record<string, unknown>,
					options: { headers?: Record<string, string> } = {}
				) {
					if (body == null) throw new Error("'body' is a required parameter but is null or undefined.");
					const queryMap = new Map<string, string | number | boolean>();
					if (body.hashtags) queryMap.set('hashtags', String(body.hashtags));
					if (body.page_number !== undefined && body.page_number !== null) queryMap.set('page_number', Number(body.page_number));
					if (body.item_per_page !== undefined && body.item_per_page !== null) queryMap.set('item_per_page', Number(body.item_per_page));
					if (body.clan_id) queryMap.set('clan_id', String(body.clan_id));
					if (body.verified !== undefined && body.verified !== null) queryMap.set('verified', Boolean(body.verified));

					const self = this as unknown as {
						basePath: string;
						buildFullUrl: (base: string, path: string, params: Map<string, unknown>) => string;
						timeoutMs?: number;
					};
					const fullUrl = self.buildFullUrl(self.basePath, '/v2/clan/discover', queryMap as Map<string, unknown>);

					const s = JSON.stringify(body || {});
					const headers: Record<string, string> = {
						Accept: 'application/x-protobuf',
						'Content-Type': 'application/json',
						...(options?.headers || {})
					};
					if (serverKey) {
						headers.Authorization = `Basic ${btoa(`${serverKey}:${pass || ''}`)}`;
					}

					let timeoutId: ReturnType<typeof setTimeout> | undefined;
					return Promise.race([
						fetch(fullUrl, { method: 'POST', headers, body: s }).then(async (res) => {
							if (!res.ok) {
								if (res.status === 405) {
									const getRes = await fetch(fullUrl, { method: 'GET', headers });
									if (!getRes.ok) throw getRes;
									const buf = await getRes.arrayBuffer();
									try {
										return ListClanDiscover.decode(new Uint8Array(buf));
									} catch {
										return JSON.parse(new TextDecoder().decode(buf));
									}
								}
								throw res;
							}
							const buffer = await res.arrayBuffer();
							try {
								return ListClanDiscover.decode(new Uint8Array(buffer));
							} catch {
								return JSON.parse(new TextDecoder().decode(buffer));
							}
						}),
						new Promise((_, reject) => {
							timeoutId = setTimeout(() => reject(new Error('Request timed out.')), self.timeoutMs || 30000);
						})
					]).finally(() => {
						if (timeoutId !== undefined) clearTimeout(timeoutId);
					});
				};
			}

			clientRef.current = client;
		}
		return clientRef.current;
	}, []);

	const inviteChecker = useMemo(() => createInviteChecker((inviteId) => getClient().getLinkInvite(inviteId)), [getClient]);

	const listClanDiscover = useCallback(
		(request: DiscoverClanRequest) => {
			const key = requestKey(request);
			const pending = inflightDiscover.get(key);
			if (pending) return pending;
			const task = getClient()
				.listClanDiscover(request)
				.catch((err) => {
					throw err;
				})
				.finally(() => {
					inflightDiscover.delete(key);
				});
			inflightDiscover.set(key, task);
			return task;
		},
		[getClient]
	);

	const singleClanIdsRef = useRef<Set<string>>(new Set());

	const readCachedClan = (clanId: string): DiscoverClan | null =>
		[featuredClanRef.current, ...stageClansRef.current, ...clansRef.current].find(
			(clan): clan is DiscoverClan => Boolean(clan) && clanMatchesId(clan ?? {}, clanId)
		) || null;

	const resolveFeaturedFrom = useCallback((list: DiscoverClan[]) => {
		if (!FEATURED_CLAN_ID) {
			setFeaturedClan(null);
			return;
		}
		const found = list.find((clan) => clanMatchesId(clan, FEATURED_CLAN_ID));
		if (found) setFeaturedClan(found);
	}, []);

	const fetchClansDiscover = useCallback(
		async (page: number, append: boolean) => {
			const requestId = ++requestIdRef.current;
			try {
				if (append) setLoadingMore(true);
				else {
					setLoading(true);
					setError(null);
				}

				const hashtagsFormatted = selectedHashtags.length > 0 ? selectedHashtags.join(',') : undefined;
				const request: DiscoverClanRequest = {
					page_number: page,
					item_per_page: PAGINATION.ITEMS_PER_PAGE,
					hashtags: hashtagsFormatted,
					verified: verifiedOnly
				};
				const response = await listClanDiscover(request);
				if (requestId !== requestIdRef.current) return;
				if (!response) throw new Error('No response from API');

				const newClans = (response.clan_discover || []) as DiscoverClan[];
				if (!append && page === 1) {
					setStageClans(newClans);
					resolveFeaturedFrom(newClans);
				}
				setClans((prev) => {
					if (!append) {
						const retained = prev.filter(
							(p) =>
								!newClans.some((n) => isSameClan(n, p)) &&
								(singleClanIdsRef.current.has(p.clan_id || '') || singleClanIdsRef.current.has(p.short_url || '') || !isDiscoverIndex)
						);
						return retained.length > 0 ? [...newClans, ...retained] : newClans;
					}
					return [...prev, ...newClans.filter((clan) => !prev.some((p) => isSameClan(p, clan)))];
				});
				loadedPageRef.current = page;
				loadedHashtagsRef.current = hashtagsParam;
				loadedVerifiedRef.current = verifiedOnly;
				if (!append) setClansKey(`${hashtagsParam}|${verifiedOnly}`);
				const nextPageCount = Math.max(1, response.page_count || 1);
				setPageCount(nextPageCount);
				setHasMore(page < nextPageCount && newClans.length > 0);
			} catch (err) {
				if (requestId !== requestIdRef.current) return;
				loadedPageRef.current = null;
				loadedVerifiedRef.current = null;
				setError(err instanceof Error ? err.message : 'An error occurred');
				if (!append) toast.error(tRef.current('cannotFetchClans'));
			} finally {
				if (requestId === requestIdRef.current) {
					setLoading(false);
					setLoadingMore(false);
				}
			}
		},
		[hashtagsParam, isDiscoverIndex, listClanDiscover, resolveFeaturedFrom, selectedHashtags, verifiedOnly]
	);

	const fetchAllClans = useCallback(async () => {
		const requestId = ++allRequestIdRef.current;
		const key = allClansKey;
		allKeyRef.current = key;
		setError(null);
		setAllFailedKey(null);
		try {
			const base = {
				item_per_page: PAGINATION.FULL_LIST_PAGE_SIZE,
				hashtags: selectedHashtags.length > 0 ? selectedHashtags.join(',') : undefined,
				verified: verifiedOnly
			};
			const first = await listClanDiscover({ page_number: 1, ...base });
			if (requestId !== allRequestIdRef.current) return;
			if (!first) throw new Error('No response from API');
			const pages = Math.min(Math.max(1, first.page_count || 1), PAGINATION.FULL_LIST_MAX_PAGES);
			const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => listClanDiscover({ page_number: index + 2, ...base })));
			if (requestId !== allRequestIdRef.current) return;
			const seen = new Set<string>();
			const list: DiscoverClan[] = [];
			for (const response of [first, ...rest]) {
				for (const clan of (response?.clan_discover || []) as DiscoverClan[]) {
					const id = clan.clan_id || clan.short_url;
					if (!id || seen.has(id)) continue;
					seen.add(id);
					list.push(clan);
				}
			}
			setAllState({ key, list });
			if (!needsAllClansRef.current) return;
			if (!clansRef.current.length) setClans(list.slice(0, PAGINATION.ITEMS_PER_PAGE));
			if (!stageClansRef.current.length) {
				const stage = list.slice(0, PAGINATION.ITEMS_PER_PAGE);
				setStageClans(stage);
				resolveFeaturedFrom(stage);
			}
		} catch (err) {
			if (requestId !== allRequestIdRef.current) return;
			allKeyRef.current = null;
			if (!needsAllClansRef.current) return;
			setAllFailedKey(key);
			setError(err instanceof Error ? err.message : 'An error occurred');
			toast.error(tRef.current('cannotFetchClans'));
		}
	}, [allClansKey, listClanDiscover, resolveFeaturedFrom, selectedHashtags, verifiedOnly]);

	const fetchSingleClan = useCallback(
		async (clanId: string): Promise<ApiClanDiscover | null> => {
			if (!clanId) return null;
			const cached = readCachedClan(clanId);
			if (cached) return cached;

			try {
				const request: ApiClanDiscoverRequest = {
					clan_id: clanId
				};
				const response = await listClanDiscover(request);
				if (!response) {
					throw new Error('No response from API');
				}
				const clanDiscoverList = (response.clan_discover || []) as DiscoverClan[];
				const found = clanDiscoverList.find((item) => clanMatchesId(item, clanId)) || clanDiscoverList[0] || null;
				if (found) {
					if (found.clan_id) singleClanIdsRef.current.add(found.clan_id);
					if (found.short_url) singleClanIdsRef.current.add(found.short_url);
					setClans((prev) => {
						const exists = prev.some((item) => isSameClan(item, found));
						return exists ? prev : [...prev, found];
					});
				}
				if (clansRef.current.length <= 1 && stageClansRef.current.length === 0) {
					fetchClansDiscover(1, false).catch(() => undefined);
				}
				return found;
			} catch (err) {
				console.error('Failed to fetch single clan:', err);
				toast.error(tRef.current('cannotFetchClans'));
				return null;
			}
		},
		[fetchClansDiscover, listClanDiscover]
	);

	useEffect(() => {
		if (!isDiscoverIndex || !needsAllClans || allKeyRef.current === allClansKey) return;
		fetchAllClans();
	}, [isDiscoverIndex, needsAllClans, allClansKey, fetchAllClans, searchTerm, sort]);

	useEffect(() => {
		if (!isDiscoverIndex || needsAllClans) return;
		if (
			loadedPageRef.current === pageFromUrl &&
			loadedHashtagsRef.current === hashtagsParam &&
			loadedVerifiedRef.current === verifiedOnly &&
			clansRef.current.length > 0
		) {
			return;
		}
		fetchClansDiscover(pageFromUrl, false);
	}, [isDiscoverIndex, needsAllClans, fetchClansDiscover, pageFromUrl, hashtagsParam, verifiedOnly]);

	const listLoading = needsAllClans ? fullListPending && !(clansMatchFilters && clans.length > 0) : loading;

	useEffect(() => {
		setSearchInput(searchTerm);
	}, [searchTerm]);

	useEffect(() => {
		return () => window.clearTimeout(debounceRef.current);
	}, []);

	const handleSearch = useCallback(
		(term: string) => {
			setSearchInput(term);
			window.clearTimeout(debounceRef.current);
			debounceRef.current = window.setTimeout(() => {
				updateParams({ q: term.trim() || null, page: null });
			}, DISCOVER_LAYOUT.SEARCH_DEBOUNCE_MS);
		},
		[updateParams]
	);

	const handleToggleHashtag = useCallback(
		(tag: string) => {
			const cleanTag = tag.trim().replace(/^#/, '');
			const isAlreadySelected = selectedHashtags.some((t) => t.toLowerCase() === cleanTag.toLowerCase());
			const next = isAlreadySelected
				? selectedHashtags.filter((t) => t.toLowerCase() !== cleanTag.toLowerCase())
				: [...selectedHashtags, cleanTag];
			updateParams(
				{
					hashtags: next.length > 0 ? next.join(',') : null,
					category: null,
					page: null
				},
				false
			);
		},
		[selectedHashtags, updateParams]
	);

	const handleSortChange = useCallback(
		(nextSort: DiscoverSort) => {
			updateParams({ sort: nextSort === 'recommended' ? null : nextSort, page: null }, false);
		},
		[updateParams]
	);

	const handleVerifiedOnly = useCallback(
		(value: boolean) => {
			updateParams({ verified: value ? null : '0', page: null }, false);
		},
		[updateParams]
	);

	const goToPage = useCallback(
		(page: number) => {
			const lastPage = needsAllClans ? Math.ceil((allClans?.length ?? 0) / PAGINATION.ITEMS_PER_PAGE) : pageCount;
			if (page < 1 || page === pageFromUrl || listLoading || page > lastPage) return;
			updateParams({ page: page <= 1 ? null : String(page) }, false);
		},
		[allClans, listLoading, needsAllClans, pageCount, pageFromUrl, updateParams]
	);

	const handleLoadMore = useCallback(() => {
		goToPage(pageFromUrl + 1);
	}, [goToPage, pageFromUrl]);

	const clearFilters = useCallback(
		(options?: { preserveSearch?: boolean }) => {
			if (!options?.preserveSearch) {
				setSearchInput('');
			}
			updateParams(
				{
					...(options?.preserveSearch ? {} : { q: null }),
					hashtags: null,
					category: null,
					sort: null,
					page: null,
					verified: '0'
				},
				true
			);
		},
		[updateParams]
	);

	const retry = useCallback(() => {
		loadedPageRef.current = null;
		loadedHashtagsRef.current = null;
		loadedVerifiedRef.current = null;
		if (needsAllClans) {
			fetchAllClans();
			return;
		}
		fetchClansDiscover(1, false);
	}, [fetchAllClans, fetchClansDiscover, needsAllClans]);

	const value = useMemo(
		() => ({
			clans,
			allClans,
			fullListPending,
			clansMatchFilters,
			stageClans,
			featuredClan,
			loading: listLoading,
			loadingMore,
			error,
			searchTerm: searchInput,
			committedQuery: searchTerm,
			selectedHashtags,
			sort,
			verifiedOnly,
			hasMore,
			currentPage: pageFromUrl,
			pageCount,
			handleSearch,
			handleToggleHashtag,
			handleSortChange,
			handleVerifiedOnly,
			handleLoadMore,
			goToPage,
			clearFilters,
			retry,
			fetchSingleClan,
			inviteChecker
		}),
		[
			clans,
			allClans,
			fullListPending,
			clansMatchFilters,
			stageClans,
			featuredClan,
			listLoading,
			loadingMore,
			error,
			searchInput,
			searchTerm,
			selectedHashtags,
			sort,
			verifiedOnly,
			hasMore,
			pageFromUrl,
			pageCount,
			handleSearch,
			handleToggleHashtag,
			handleSortChange,
			handleVerifiedOnly,
			handleLoadMore,
			goToPage,
			clearFilters,
			retry,
			fetchSingleClan,
			inviteChecker
		]
	);

	return <DiscoverContext.Provider value={value}>{children}</DiscoverContext.Provider>;
};

export const useDiscover = () => {
	const context = useContext(DiscoverContext);
	if (context === undefined) {
		throw new Error('useDiscover must be used within a DiscoverProvider');
	}
	return context;
};
