import { useEnsureClanMembers } from '@mezon/core';
import { useResizeObserver } from '@mezon/utils';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';

const LOOKUP_OVERSCAN_ROWS = 5;
const LOOKUP_DELAY_MS = 150;

export const useEnsureVisibleClanMembers = <T extends HTMLElement = HTMLDivElement>(
	clanId: string,
	rowUserIds: ReadonlyArray<string | undefined>
) => {
	const listRef = useRef<T>(null);
	const [firstRow, setFirstRow] = useState(0);
	const [endRow, setEndRow] = useState(0);
	const lookupIds = useMemo(() => rowUserIds.slice(firstRow, endRow), [rowUserIds, firstRow, endRow]);

	useEnsureClanMembers(clanId, lookupIds);

	const measureRows = () => {
		const list = listRef.current;
		if (!list?.scrollHeight) return;
		const rowsPerPixel = rowUserIds.length / list.scrollHeight;
		setFirstRow(Math.max(0, Math.floor(list.scrollTop * rowsPerPixel) - LOOKUP_OVERSCAN_ROWS));
		setEndRow(Math.ceil((list.scrollTop + list.clientHeight) * rowsPerPixel) + LOOKUP_OVERSCAN_ROWS);
	};
	const measureRowsLater = useDebouncedCallback(measureRows, LOOKUP_DELAY_MS);

	useLayoutEffect(measureRows, [rowUserIds.length]);
	useResizeObserver(listRef, measureRowsLater);

	return { listRef, onScroll: measureRowsLater };
};
