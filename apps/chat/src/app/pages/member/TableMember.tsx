import { useEnsureClanMembers, useMemberContext } from '@mezon/core';
import { selectCurrentClanId, useAppSelector } from '@mezon/store';
import type { IUsersClan } from '@mezon/utils';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import TableMemberHeader from './TableMemberHeader';
import TableMemberItem from './TableMemberItem';

const MAX_ENSURE_BATCH = 10;
const SEARCH_ENSURE_DEBOUNCE_MS = 500;
const SCROLL_ENSURE_DEBOUNCE_MS = 150;

interface ITableMemberProps {
	currentPage: number;
	pageSize: number;
	dataMember: IUsersClan[];
}

const TableMember: React.FC<ITableMemberProps> = ({ currentPage, pageSize, dataMember }) => {
	const currentClanId = useAppSelector(selectCurrentClanId);
	const { searchQuery, isSearching } = useMemberContext();
	const hasSearchQuery = Boolean(searchQuery.trim());
	const listRef = useRef<HTMLDivElement>(null);
	const [firstRow, setFirstRow] = useState(0);
	const [ensuredIds, setEnsuredIds] = useState<string[]>([]);

	const displayUsersClan = useMemo(() => {
		const start = (currentPage - 1) * pageSize;
		const end = Math.min(start + pageSize, dataMember.length);
		return dataMember.slice(start, end);
	}, [currentPage, pageSize, dataMember]);

	const updateVisibleStart = useDebouncedCallback(() => {
		const list = listRef.current;
		if (!list?.scrollHeight || displayUsersClan.length === 0) {
			setFirstRow(0);
			return;
		}
		const rowsPerPixel = displayUsersClan.length / list.scrollHeight;
		setFirstRow(Math.max(0, Math.min(displayUsersClan.length - 1, Math.floor(list.scrollTop * rowsPerPixel))));
	}, SCROLL_ENSURE_DEBOUNCE_MS);

	useEffect(() => {
		updateVisibleStart.cancel();
		setFirstRow(0);
		if (listRef.current) {
			listRef.current.scrollTop = 0;
		}
		return () => {
			updateVisibleStart.cancel();
		};
	}, [currentPage, pageSize, searchQuery, updateVisibleStart]);

	const clampedFirstRow = displayUsersClan.length === 0 ? 0 : Math.min(firstRow, displayUsersClan.length - 1);
	const windowIds = useMemo(
		() => displayUsersClan.slice(clampedFirstRow, clampedFirstRow + MAX_ENSURE_BATCH).map((user) => user.id),
		[displayUsersClan, clampedFirstRow]
	);
	const windowIdsKey = windowIds.join(',');
	const latestWindowIdsRef = useRef(windowIds);
	latestWindowIdsRef.current = windowIds;

	useEffect(() => {
		if (isSearching || !windowIdsKey) {
			setEnsuredIds((prev) => (prev.length === 0 ? prev : []));
			return;
		}
		if (!hasSearchQuery) {
			setEnsuredIds(latestWindowIdsRef.current);
			return;
		}
		const timer = setTimeout(() => {
			setEnsuredIds(latestWindowIdsRef.current);
		}, SEARCH_ENSURE_DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [windowIdsKey, isSearching, hasSearchQuery, searchQuery]);

	useEnsureClanMembers(currentClanId, ensuredIds);

	return (
		<div className="flex flex-col gap-2 flex-1 min-h-[48px]">
			<TableMemberHeader />
			<div ref={listRef} onScroll={updateVisibleStart} className="flex flex-col flex-1 min-h-0 thread-scroll px-4 py-2 border-b-theme-primary">
				{displayUsersClan.map((user) => {
					const accountCreatedSeconds = Number(user.user?.create_time_seconds ?? user.create_time_seconds ?? 0);
					const memberSinceSeconds = Number(user.user?.join_time_seconds ?? user.join_time_seconds ?? 0);

					return (
						<TableMemberItem
							key={user.id}
							username={user.user?.username ?? ''}
							avatar={user.clan_avatar || user.user?.avatar_url || ''}
							mezonJoinTime={accountCreatedSeconds ? new Date(accountCreatedSeconds * 1000).toISOString() : undefined}
							clanJoinTime={memberSinceSeconds ? new Date(memberSinceSeconds * 1000).toISOString() : undefined}
							userId={user.id}
							displayName={user.prioritizeName ?? ''}
						/>
					);
				})}
			</div>
		</div>
	);
};

export default TableMember;
