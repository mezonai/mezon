import {
	searchMentionUsers,
	selectAllUserClans,
	selectClanMembersTotalCount,
	selectClanRosterCapped,
	selectCurrentClanId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import type { UsersClanEntity } from '@mezon/utils';
import { getNameForPrioritize, isRealClanId, normalizeString } from '@mezon/utils';
import type { ApiMentionUser } from 'mezon-js';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';

export type SortField = 'name' | 'memberSince' | 'joinedMezon' | 'roles';

export type SortDirection = 'asc' | 'desc';

const MIN_REMOTE_QUERY_CHARS = 2;
const MAX_REMOTE_QUERY_CHARS = 64;
const REMOTE_SEARCH_DEBOUNCE_MS = 200;
const REMOTE_SERVER_PAGE_SIZE = 50;
const MAX_CACHED_REMOTE_ANSWERS = 32;
const UNSUPPORTED_RETRY_MS = 10 * 60 * 1000;
const CLAN_SEARCH_CHANNEL_SCOPE = '0';

const foldSearchText = (value: string) => normalizeString(value).replace(/Đ/g, 'D').toLowerCase();

const matchesMentionUser = (user: ApiMentionUser, foldedKey: string) =>
	[user.clan_nick, user.display_name, user.username].some((field) => Boolean(field) && foldSearchText(field!).includes(foldedKey));

const lookupCachedRemoteUsers = (cache: Map<string, ApiMentionUser[]>, key: string): ApiMentionUser[] | undefined => {
	if (cache.has(key)) {
		return cache.get(key);
	}
	const folded = foldSearchText(key);
	for (const [prefix, users] of cache) {
		if (prefix && users.length < REMOTE_SERVER_PAGE_SIZE && key.startsWith(prefix)) {
			return users.filter((user) => matchesMentionUser(user, folded));
		}
	}
	return undefined;
};

interface MemberContextType {
	searchQuery: string;
	setSearchQuery: (query: string) => void;
	filteredMembers: UsersClanEntity[];

	sortField: SortField | null;
	sortDirection: SortDirection;
	setSort: (field: SortField) => void;
	isSearching?: boolean;
}

const MemberContext = createContext<MemberContextType | undefined>(undefined);

const getMemberDateSeconds = (member: UsersClanEntity, field: 'memberSince' | 'joinedMezon'): number | null => {
	const raw =
		field === 'memberSince'
			? (member.user?.join_time_seconds ?? member.join_time_seconds)
			: (member.user?.create_time_seconds ?? member.create_time_seconds);
	const seconds = Number(raw ?? 0);
	return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
};

const compareMembers = (
	a: UsersClanEntity & { prioritizeName?: string },
	b: UsersClanEntity & { prioritizeName?: string },
	field: SortField,
	direction: SortDirection,
	unhydratedIds: ReadonlySet<string>
) => {
	const sign = direction === 'asc' ? 1 : -1;
	switch (field) {
		case 'name':
			return sign * normalizeString(a.prioritizeName ?? '').localeCompare(normalizeString(b.prioritizeName ?? ''));

		case 'memberSince':
		case 'joinedMezon': {
			const dateA = getMemberDateSeconds(a, field);
			const dateB = getMemberDateSeconds(b, field);
			if (dateA === null && dateB === null) return 0;
			if (dateA === null) return 1;
			if (dateB === null) return -1;
			return sign * (dateA - dateB);
		}

		case 'roles': {
			const aUnhydrated = unhydratedIds.has(a.id);
			const bUnhydrated = unhydratedIds.has(b.id);
			if (aUnhydrated && bUnhydrated) return 0;
			if (aUnhydrated) return 1;
			if (bUnhydrated) return -1;
			return sign * ((a.role_id?.length ?? 0) - (b.role_id?.length ?? 0));
		}

		default:
			return 0;
	}
};

export const useMemberContext = () => {
	const context = useContext(MemberContext);
	if (!context) {
		throw new Error('useMemberContext must be used within a MemberProvider');
	}
	return context;
};

export const MemberProvider = ({ children }: { children: React.ReactNode }) => {
	const dispatch = useAppDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const usersClan = useSelector(selectAllUserClans);
	const rosterCapped = useAppSelector((state) => (currentClanId ? selectClanRosterCapped(state, currentClanId) : false));
	const totalClanMembers = useAppSelector((state) => selectClanMembersTotalCount(state, currentClanId));
	const profileCache = useAppSelector((state) => (currentClanId ? state?.usersClan?.byClans?.[currentClanId]?.profileCache : undefined));
	const partialProfileIds = useAppSelector((state) => (currentClanId ? state?.usersClan?.byClans?.[currentClanId]?.partialProfileIds : undefined));

	const [searchQuery, setSearchQuery] = useState('');
	const [sortField, setSortField] = useState<SortField | null>(null);
	const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
	const [remoteState, setRemoteState] = useState<{ key: string; users: ApiMentionUser[] }>({ key: '', users: [] });
	const [isSearching, setIsSearching] = useState(false);
	const [refreshNonce, setRefreshNonce] = useState(0);

	const cacheRef = useRef(new Map<string, ApiMentionUser[]>());
	const unsupportedUntilRef = useRef(0);
	const seqRef = useRef(0);
	const prevClanIdRef = useRef(currentClanId);
	const prevTotalRef = useRef(totalClanMembers);

	useEffect(() => {
		if (prevClanIdRef.current !== currentClanId) {
			prevClanIdRef.current = currentClanId;
			prevTotalRef.current = totalClanMembers;
			cacheRef.current.clear();
			setRemoteState({ key: '', users: [] });
			setIsSearching(false);
			return;
		}
		if (totalClanMembers < prevTotalRef.current) {
			cacheRef.current.clear();
			setRemoteState({ key: '', users: [] });
			setRefreshNonce((n) => n + 1);
		}
		prevTotalRef.current = totalClanMembers;
	}, [currentClanId, totalClanMembers]);

	const remoteSearchEnabled = Boolean(rosterCapped && currentClanId && isRealClanId(currentClanId));
	const trimmedQuery = searchQuery.trim().normalize('NFC');
	const queryKey = trimmedQuery.toLowerCase();
	const queryCharLen = Array.from(trimmedQuery).length;

	useEffect(() => {
		const requestSeq = ++seqRef.current;

		if (
			!remoteSearchEnabled ||
			!currentClanId ||
			queryCharLen < MIN_REMOTE_QUERY_CHARS ||
			queryCharLen > MAX_REMOTE_QUERY_CHARS ||
			Date.now() < unsupportedUntilRef.current
		) {
			setRemoteState({ key: '', users: [] });
			setIsSearching(false);
			return;
		}

		const cached = lookupCachedRemoteUsers(cacheRef.current, queryKey);
		if (cached !== undefined) {
			setRemoteState({ key: queryKey, users: cached });
			setIsSearching(false);
			return;
		}

		let cancelled = false;
		setIsSearching(true);
		const timer = setTimeout(async () => {
			try {
				const action = await dispatch(
					searchMentionUsers({
						clanId: currentClanId,
						channelId: CLAN_SEARCH_CHANNEL_SCOPE,
						text: trimmedQuery
					})
				);
				if (cancelled || seqRef.current !== requestSeq) return;
				const payload = searchMentionUsers.fulfilled.match(action) ? action.payload : {};
				if ('errorCode' in payload && payload.errorCode === 404) {
					unsupportedUntilRef.current = Date.now() + UNSUPPORTED_RETRY_MS;
				}
				if ('users' in payload) {
					cacheRef.current.set(queryKey, payload.users);
					if (cacheRef.current.size > MAX_CACHED_REMOTE_ANSWERS) {
						const oldest = cacheRef.current.keys().next().value as string;
						cacheRef.current.delete(oldest);
					}
					setRemoteState({ key: queryKey, users: payload.users });
				} else {
					setRemoteState({ key: queryKey, users: [] });
				}
			} finally {
				if (!cancelled && seqRef.current === requestSeq) {
					setIsSearching(false);
				}
			}
		}, REMOTE_SEARCH_DEBOUNCE_MS);

		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [remoteSearchEnabled, currentClanId, trimmedQuery, queryKey, queryCharLen, dispatch, refreshNonce]);

	const usersWithPrioritizeName = useMemo(
		() =>
			usersClan.map((member: UsersClanEntity) => ({
				...member,
				prioritizeName: getNameForPrioritize(member.clan_nick ?? '', member.user?.display_name ?? '', member.user?.username ?? '')
			})),
		[usersClan]
	);

	const usersClanById = useMemo(() => {
		const map = new Map<string, UsersClanEntity & { prioritizeName?: string }>();
		for (const member of usersWithPrioritizeName) {
			if (member.id) map.set(member.id, member);
		}
		return map;
	}, [usersWithPrioritizeName]);

	const filteredMembers = useMemo(() => {
		const foldedQuery = foldSearchText(trimmedQuery);

		const localFiltered = foldedQuery
			? usersWithPrioritizeName.filter((member) => {
					const prioritizeNameMatch = foldSearchText(member.prioritizeName ?? '').includes(foldedQuery);
					const clanNickMatch = member.clan_nick ? foldSearchText(member.clan_nick).includes(foldedQuery) : false;
					const displayNameMatch = member.user?.display_name ? foldSearchText(member.user.display_name).includes(foldedQuery) : false;
					const usernameMatch = member.user?.username ? foldSearchText(member.user.username).includes(foldedQuery) : false;
					return prioritizeNameMatch || clanNickMatch || displayNameMatch || usernameMatch;
				})
			: usersWithPrioritizeName;

		const unhydratedIds = new Set<string>();
		if (partialProfileIds) {
			for (const member of localFiltered) {
				if (member.id && partialProfileIds[member.id]) {
					unhydratedIds.add(member.id);
				}
			}
		}

		let combined: Array<UsersClanEntity & { prioritizeName?: string }> = localFiltered;
		if (remoteSearchEnabled && queryCharLen >= MIN_REMOTE_QUERY_CHARS && remoteState.users.length > 0) {
			const activeRemote =
				remoteState.key === queryKey ? remoteState.users : remoteState.users.filter((user) => matchesMentionUser(user, foldedQuery));
			if (activeRemote.length > 0) {
				const seen = new Set(localFiltered.map((member) => member.id));
				const appended: Array<UsersClanEntity & { prioritizeName?: string }> = [];
				for (const remoteUser of activeRemote) {
					if (!remoteUser.id || seen.has(remoteUser.id)) continue;
					seen.add(remoteUser.id);
					const existing = usersClanById.get(remoteUser.id);
					if (existing) {
						if (partialProfileIds?.[existing.id]) {
							unhydratedIds.add(existing.id);
						}
						appended.push(existing);
					} else {
						const cached = profileCache?.[remoteUser.id];
						if (cached) {
							appended.push({
								...cached,
								prioritizeName: getNameForPrioritize(
									cached.clan_nick ?? '',
									cached.user?.display_name ?? '',
									cached.user?.username ?? ''
								)
							});
						} else {
							unhydratedIds.add(remoteUser.id);
							appended.push({
								id: remoteUser.id,
								clan_id: currentClanId ?? undefined,
								clan_nick: remoteUser.clan_nick,
								clan_avatar: remoteUser.clan_avatar,
								user: {
									id: remoteUser.id,
									username: remoteUser.username,
									display_name: remoteUser.display_name,
									avatar_url: remoteUser.avatar_url
								},
								prioritizeName: getNameForPrioritize(
									remoteUser.clan_nick ?? '',
									remoteUser.display_name ?? '',
									remoteUser.username ?? ''
								)
							});
						}
					}
				}
				if (appended.length > 0) {
					combined = [...localFiltered, ...appended];
				}
			}
		}

		if (!sortField) {
			return combined;
		}

		return [...combined].sort((a, b) => compareMembers(a, b, sortField, sortDirection, unhydratedIds));
	}, [
		usersWithPrioritizeName,
		usersClanById,
		profileCache,
		partialProfileIds,
		trimmedQuery,
		queryKey,
		queryCharLen,
		remoteSearchEnabled,
		remoteState,
		currentClanId,
		sortField,
		sortDirection
	]);

	const setSort = (field: SortField) => {
		if (sortField === field) {
			setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
			return;
		}
		setSortField(field);
		setSortDirection('asc');
	};

	const contextValue = useMemo(
		() => ({
			searchQuery,
			setSearchQuery,
			filteredMembers,
			sortField,
			sortDirection,
			setSort,
			isSearching
		}),
		[searchQuery, filteredMembers, sortField, sortDirection, isSearching]
	);

	return <MemberContext.Provider value={contextValue}>{children}</MemberContext.Provider>;
};
