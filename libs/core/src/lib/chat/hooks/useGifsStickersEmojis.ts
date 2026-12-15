import { gifsStickerEmojiActions, selectSubPanelActive, selectValueInputSearch, useAppDispatch } from '@mezon/store';
import { SubPanelName } from '@mezon/utils';
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { useSelector } from 'react-redux';

let currentPlaceholder: string | null = null;
const placeholderListeners = new Set<() => void>();

const subscribePlaceholder = (listener: () => void) => {
	placeholderListeners.add(listener);
	return () => {
		placeholderListeners.delete(listener);
		if (placeholderListeners.size === 0) {
			currentPlaceholder = null;
		}
	};
};

const getPlaceholderSnapshot = () => currentPlaceholder;

export const setGifsStickersEmojiPlaceholder = (next: string | null) => {
	const value = placeholderListeners.size === 0 ? null : next;
	if (value === currentPlaceholder) return;
	currentPlaceholder = value;
	placeholderListeners.forEach((listener) => listener());
};

export function useGifsStickersEmojiPlaceholder() {
	return useSyncExternalStore(subscribePlaceholder, getPlaceholderSnapshot, getPlaceholderSnapshot);
}

export function useGifsStickersEmoji() {
	const dispatch = useAppDispatch();
	const subPanelActive = useSelector(selectSubPanelActive);
	const subPanelActiveRef = useRef(subPanelActive);
	subPanelActiveRef.current = subPanelActive;
	const valueInputToCheckHandleSearch = useSelector(selectValueInputSearch);

	const setSubPanelActive = useCallback(
		(state: SubPanelName) => {
			if (state === SubPanelName.NONE || state !== subPanelActiveRef.current) {
				setGifsStickersEmojiPlaceholder(null);
			}
			dispatch(gifsStickerEmojiActions.setSubPanelActive(state));
		},
		[dispatch]
	);

	const setValueInputSearch = useCallback(
		(valueSearch: string) => {
			dispatch(gifsStickerEmojiActions.setValueInputSearch(valueSearch));
		},
		[dispatch]
	);

	const setPlaceHolderInput = useCallback((valuePlaceHolder: string) => {
		setGifsStickersEmojiPlaceholder(valuePlaceHolder);
	}, []);

	return useMemo(
		() => ({
			subPanelActive,
			setSubPanelActive,
			valueInputToCheckHandleSearch,
			setValueInputSearch,
			setPlaceHolderInput
		}),
		[subPanelActive, setSubPanelActive, valueInputToCheckHandleSearch, setValueInputSearch, setPlaceHolderInput]
	);
}
