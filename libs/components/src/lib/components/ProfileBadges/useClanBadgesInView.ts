import { clanBadgesActions, selectClanBadgesRequestKey, useAppDispatch, useAppSelector } from '@mezon/store';
import { useEffect } from 'react';

export const useClanBadgesInView = (clanIds: readonly string[]) => {
	const dispatch = useAppDispatch();
	const requestKey = useAppSelector((state) => selectClanBadgesRequestKey(state, clanIds));

	useEffect(() => {
		if (requestKey) {
			dispatch(clanBadgesActions.requestClanBadgesInView(clanIds));
		}
	}, [dispatch, requestKey]);
};
