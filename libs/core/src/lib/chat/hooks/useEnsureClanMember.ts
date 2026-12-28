import { isProfileNotFoundFreshInClan, selectMemberByIdAndClanId, useAppDispatch, useAppSelector, usersClanActions } from '@mezon/store';
import { isRealClanId } from '@mezon/utils';
import { useEffect } from 'react';

export const useEnsureClanMember = (clanId?: string | null, userId?: string | null, enabled = true) => {
	const dispatch = useAppDispatch();
	const valid = Boolean(enabled && isRealClanId(clanId) && userId && userId !== '0');
	const member = useAppSelector((state) => (valid ? selectMemberByIdAndClanId(state, clanId as string, userId as string) : null));
	const notFound = useAppSelector((state) => (valid ? isProfileNotFoundFreshInClan(state, clanId as string, userId as string) : false));

	useEffect(() => {
		if (!valid || member || notFound) return;
		dispatch(usersClanActions.fetchClanUserById({ clanId: clanId as string, userId: userId as string }));
	}, [dispatch, valid, clanId, userId, member, notFound]);

	return member;
};
