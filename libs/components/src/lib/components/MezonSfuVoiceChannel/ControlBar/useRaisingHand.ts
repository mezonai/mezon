import { useAuth } from '@mezon/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSendReaction } from '../MyVideoConference/Reaction';

export const useRaisingHand = () => {
	const { userId } = useAuth();
	const { sendRaisingHand } = useSendReaction();
	const [active, setActive] = useState(false);
	const timeoutRef = useRef<number | null>(null);

	const setHand = useCallback(
		(nextActive: boolean) => {
			if (!userId) return;
			setActive(nextActive);
			sendRaisingHand(userId, nextActive);
			if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
			if (nextActive) {
				timeoutRef.current = window.setTimeout(() => {
					setActive(false);
					sendRaisingHand(userId, false);
				}, 10000);
			}
		},
		[sendRaisingHand, userId]
	);

	useEffect(
		() => () => {
			if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
		},
		[]
	);

	const onToggle = useCallback(() => setHand(!active), [active, setHand]);

	return { active, onToggle };
};
