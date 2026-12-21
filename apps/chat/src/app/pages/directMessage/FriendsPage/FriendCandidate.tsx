import { BaseProfile } from '@mezon/components';
import type { FriendsEntity } from '@mezon/store';
import { EStateFriend, decorationsActions, friendsActions, useAppDispatch } from '@mezon/store';
import { Button } from '@mezon/ui';
import { isCtrlkSearchTooShort } from '@mezon/utils';
import type { ApiUser } from 'mezon-js';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const LOOKUP_DEBOUNCE_MS = 500;

type FriendCandidateProps = {
	query: string;
	isInvalid: boolean;
	friends: FriendsEntity[];
	isAddingFriend: boolean;
	onSend: (user: ApiUser) => Promise<void> | void;
	onAccept: (user: ApiUser) => Promise<void> | void;
};

const FriendCandidate = ({ query, isInvalid, friends, isAddingFriend, onSend, onAccept }: FriendCandidateProps) => {
	const { t } = useTranslation(['friendsPage', 'chatWelcome']);
	const dispatch = useAppDispatch();
	const [candidate, setCandidate] = useState<ApiUser | undefined>(undefined);

	useEffect(() => {
		setCandidate(undefined);
		const trimmed = query.trim();
		if (isInvalid || isCtrlkSearchTooShort(trimmed)) {
			return;
		}

		let controller: AbortController | undefined;
		const timer = setTimeout(async () => {
			controller = new AbortController();
			const result = await dispatch(friendsActions.findFriendCandidate({ text: trimmed, signal: controller.signal }));
			if (controller.signal.aborted) {
				return;
			}
			const user = (result as { payload?: ApiUser } | undefined)?.payload;
			if (user?.id) {
				dispatch(decorationsActions.fetchUnknownUserDecorations([user.id]));
				setCandidate(user);
			} else {
				setCandidate(undefined);
			}
		}, LOOKUP_DEBOUNCE_MS);

		return () => {
			clearTimeout(timer);
			controller?.abort();
		};
	}, [dispatch, isInvalid, query]);

	if (!candidate) {
		return null;
	}

	const displayName = candidate.display_name || candidate.username || '';
	const friendState = friends.find((f) => f.user?.id === candidate.id || f.id === candidate.id)?.state;

	let action = (
		<Button
			className="btn-primary btn-primary-hover rounded-lg px-3 py-1.5 text-[14px]"
			disabled={isAddingFriend}
			onClick={() => onSend(candidate)}
		>
			{t('addFriendModal.sendRequest')}
		</Button>
	);

	if (friendState === EStateFriend.BLOCK) {
		action = <span className="text-sm text-theme-primary">{t('addFriendModal.blockedUser')}</span>;
	} else if (friendState === EStateFriend.FRIEND) {
		action = <span className="text-sm text-theme-primary">{t('addFriendModal.alreadyFriends')}</span>;
	} else if (friendState === EStateFriend.OTHER_PENDING) {
		action = <span className="text-sm text-theme-primary">{t('chatWelcome:welcome.friendRequestSentButton')}</span>;
	} else if (friendState === EStateFriend.MY_PENDING) {
		action = (
			<Button
				className="btn-primary btn-primary-hover rounded-lg px-3 py-1.5 text-[14px]"
				disabled={isAddingFriend}
				onClick={() => onAccept(candidate)}
			>
				{t('chatWelcome:welcome.accept')}
			</Button>
		);
	}

	return (
		<div className="border-t-theme-primary group/list_friends text-theme-primary flex items-center" data-testid="friend-candidate">
			<div className="py-2 flex justify-between group flex-1 items-center px-3 rounded-lg bg-item-hover min-w-0 gap-3">
				<div className="flex-1 min-w-0 pr-2">
					<BaseProfile
						avatar={candidate.avatar_url ?? ''}
						name={displayName}
						displayName={displayName}
						userStatus={candidate.username ? `@${candidate.username}` : undefined}
						hideIcon={true}
						userId={candidate.id}
					/>
				</div>
				<div className="flex-shrink-0 w-auto min-w-fit">{action}</div>
			</div>
		</div>
	);
};

export default FriendCandidate;
