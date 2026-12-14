import { setGifsStickersEmojiPlaceholder, useGifs, useGifsStickersEmojiPlaceholder } from '@mezon/core';
import { gifsStickerEmojiActions, selectSubPanelActive, useAppDispatch, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { SubPanelName } from '@mezon/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDebouncedCallback } from 'use-debounce';

export const InputSearch: React.FC = () => {
	const { t } = useTranslation('message');
	const dispatch = useAppDispatch();
	const subPanelActive = useAppSelector(selectSubPanelActive);
	const valuePlaceHolder = useGifsStickersEmojiPlaceholder();
	const setValueInputSearch = useCallback(
		(valueSearch: string) => {
			dispatch(gifsStickerEmojiActions.setValueInputSearch(valueSearch));
		},
		[dispatch]
	);
	const [valueSearchGif, setValueSearchGif] = useState('');
	const [valueInput, setValueInput] = useState<string>('');
	const searchInputRef = useRef<HTMLInputElement | null>(null);
	const {
		trendingClickingStatus,
		setClickedTrendingGif,
		fetchGifsDataSearch,
		categoriesStatus,
		setShowCategories,
		buttonArrowBackStatus,
		setButtonArrowBack
	} = useGifs();

	const debouncedSetValueSearchGif = useDebouncedCallback((value) => {
		setValueSearchGif(value);
	}, 300);

	const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		setValueInput(e.target.value);
		if (e.target.value === '') {
			setValueInput('');
		}
	};

	useEffect(() => {
		const trimmedValue = valueInput.trim();
		debouncedSetValueSearchGif(trimmedValue);
		setValueInputSearch(valueInput);
	}, [valueInput]);

	useEffect(() => {
		setGifsStickersEmojiPlaceholder(null);
		if (subPanelActive !== SubPanelName.NONE) {
			searchInputRef.current?.focus();
		}
		if (subPanelActive !== SubPanelName.GIFS) {
			setClickedTrendingGif(false);
			setButtonArrowBack(false);
		}
	}, [subPanelActive]);

	const onclickBackArrow = (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
		event.stopPropagation();
		setShowCategories(true);
		setClickedTrendingGif(false);
		setValueInputSearch('');
		setValueInput('');
		setButtonArrowBack(false);
	};
	const placeHolder = useMemo(() => {
		if (valuePlaceHolder) {
			return valuePlaceHolder;
		}
		switch (subPanelActive) {
			case SubPanelName.EMOJI:
				return t('findThePerfectReaction');
			case SubPanelName.STICKERS:
				return t('findThePerfectSticker');
			case SubPanelName.GIFS:
				return t('findThePerfectGif');
			case SubPanelName.SOUNDS:
				return t('findThePerfectSound');
			default:
				break;
		}
	}, [subPanelActive, t, valuePlaceHolder]);

	useEffect(() => {
		if (subPanelActive === SubPanelName.GIFS) {
			fetchGifsDataSearch(valueSearchGif);
		}
	}, [valueSearchGif, subPanelActive]);

	return (
		<div className="flex flex-row items-center gap-2 w-full">
			{buttonArrowBackStatus && (
				<button
					type="button"
					className="h-9 w-9 shrink-0 rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover flex items-center justify-center text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] cursor-pointer transition-colors"
					onClick={(e) => onclickBackArrow(e as any)}
				>
					<MezonIcon icon={MzIcons16.mzArrowLeft} />
				</button>
			)}

			{trendingClickingStatus && !categoriesStatus && (
				<div className="h-9 flex items-center">
					<span className="text-xs font-semibold uppercase tracking-wider text-theme-primary-active">TRENDING GIFs</span>
				</div>
			)}

			{!trendingClickingStatus && (
				<div className="relative flex items-center flex-1 min-w-0">
					<input
						onChange={handleInputChange}
						type="text"
						placeholder={placeHolder}
						className="w-full h-9 rounded-lg border border-theme-primary bg-theme-input px-3 pr-9 text-sm text-theme-primary-active placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--mz-accent,var(--focus-input))] transition-colors"
						value={valueInput}
						ref={searchInputRef}
					/>

					<div className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--mz-icon)] flex items-center">
						<MezonIcon icon={MzIcons16.mzSearch} />
					</div>
				</div>
			)}
		</div>
	);
};
