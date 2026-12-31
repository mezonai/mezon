import { useEnsureClanMembers, useMemberContext } from '@mezon/core';
import { selectCurrentClanId, useAppSelector } from '@mezon/store';
import type { IUsersClan } from '@mezon/utils';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import TableMemberHeader from './TableMemberHeader';
import TableMemberItem from './TableMemberItem';

const MAX_ENSURE_BATCH = 10;
const DEFAULT_ROW_HEIGHT_PX = 48;
const SEARCH_ENSURE_DEBOUNCE_MS = 500;
const SCROLL_ENSURE_DEBOUNCE_MS = 150;

const measureVisibleRange = (
	list: Pick<HTMLDivElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'> | null,
	rowCount: number
): { start: number; end: number } => {
	if (rowCount <= 0) {
		return { start: 0, end: 0 };
	}
	if (!list || (list.scrollHeight <= 0 && list.clientHeight <= 0)) {
		return { start: 0, end: Math.min(rowCount, MAX_ENSURE_BATCH) };
	}

	const hasScrollHeight = list.scrollHeight > 0;
	const hasClientHeight = list.clientHeight > 0;
	const maxScrollTop = hasScrollHeight && hasClientHeight ? Math.max(0, list.scrollHeight - list.clientHeight) : Infinity;
	const scrollTop = Math.min(Math.max(0, list.scrollTop), maxScrollTop);

	const start = hasScrollHeight
		? Math.max(0, Math.min(rowCount - 1, Math.floor((scrollTop * rowCount) / list.scrollHeight)))
		: Math.max(0, Math.min(rowCount - 1, Math.floor(scrollTop / DEFAULT_ROW_HEIGHT_PX)));

	if (!hasClientHeight) {
		return { start, end: Math.min(rowCount, start + MAX_ENSURE_BATCH) };
	}

	const visibleEnd = hasScrollHeight
		? Math.ceil(((scrollTop + list.clientHeight) * rowCount) / list.scrollHeight)
		: Math.ceil((scrollTop + list.clientHeight) / DEFAULT_ROW_HEIGHT_PX);

	return {
		start,
		end: Math.min(rowCount, Math.max(start + 1, visibleEnd))
	};
};

interface ITableMemberProps {
	currentPage: number;
	pageSize: number;
	dataMember: IUsersClan[];
}

const TableMember: React.FC<ITableMemberProps> = ({ currentPage, pageSize, dataMember }) => {
	const currentClanId = useAppSelector(selectCurrentClanId);
	const { searchQuery, isSearching, sortField, sortDirection } = useMemberContext();
	const hasSearchQuery = Boolean(searchQuery.trim());
	const listRef = useRef<HTMLDivElement>(null);
	const resetKey = `${currentPage}:${pageSize}:${searchQuery}:${sortField ?? ''}:${sortDirection ?? ''}`;
	const prevResetKeyRef = useRef(resetKey);
	const [visibleRange, setVisibleRange] = useState<{ key: string; start: number; end: number }>({
		key: resetKey,
		start: 0,
		end: 0
	});
	const [ensuredIds, setEnsuredIds] = useState<string[]>([]);

	const displayUsersClan = useMemo(() => {
		const start = (currentPage - 1) * pageSize;
		const end = Math.min(start + pageSize, dataMember.length);
		return dataMember.slice(start, end);
	}, [currentPage, pageSize, dataMember]);

	const measureAndSetVisibleRange = useCallback(() => {
		const next = measureVisibleRange(listRef.current, displayUsersClan.length);
		setVisibleRange((prev) =>
			prev.key === resetKey && prev.start === next.start && prev.end === next.end ? prev : { key: resetKey, start: next.start, end: next.end }
		);
	}, [displayUsersClan.length, resetKey]);

	const scheduleVisibleRangeUpdate = useDebouncedCallback(measureAndSetVisibleRange, SCROLL_ENSURE_DEBOUNCE_MS);

	useLayoutEffect(() => {
		scheduleVisibleRangeUpdate.cancel();
		if (prevResetKeyRef.current !== resetKey) {
			prevResetKeyRef.current = resetKey;
			if (listRef.current) {
				listRef.current.scrollTop = 0;
			}
		}
		measureAndSetVisibleRange();
		return () => {
			scheduleVisibleRangeUpdate.cancel();
		};
	}, [resetKey, measureAndSetVisibleRange, scheduleVisibleRangeUpdate]);

	useEffect(() => {
		const list = listRef.current;
		if (!list || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => {
			scheduleVisibleRangeUpdate();
		});
		observer.observe(list);
		return () => {
			observer.disconnect();
		};
	}, [scheduleVisibleRangeUpdate]);

	const isRangeCurrent = visibleRange.key === resetKey;
	const clampedStart = !isRangeCurrent || displayUsersClan.length === 0 ? 0 : Math.min(visibleRange.start, displayUsersClan.length - 1);
	const clampedEnd = !isRangeCurrent ? 0 : Math.min(displayUsersClan.length, Math.max(clampedStart, visibleRange.end));
	const windowIds = useMemo(
		() => displayUsersClan.slice(clampedStart, clampedEnd).map((user) => user.id),
		[displayUsersClan, clampedStart, clampedEnd]
	);
	const windowIdsKey = useMemo(() => [...windowIds].sort().join(','), [windowIds]);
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
		setEnsuredIds((prev) => (prev.length === 0 ? prev : []));
		const timer = setTimeout(() => {
			setEnsuredIds(latestWindowIdsRef.current);
		}, SEARCH_ENSURE_DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [windowIdsKey, isSearching, hasSearchQuery, searchQuery]);

	useEnsureClanMembers(currentClanId, ensuredIds, true, MAX_ENSURE_BATCH);

	return (
		<div className="flex flex-col gap-2 flex-1 min-h-[48px]">
			<TableMemberHeader />
			<div
				ref={listRef}
				onScroll={scheduleVisibleRangeUpdate}
				className="flex flex-col flex-1 min-h-0 thread-scroll px-4 py-2 border-b-theme-primary"
			>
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
