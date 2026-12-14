import { setGifsStickersEmojiPlaceholder, useGifs, useGifsStickersEmojiPlaceholder } from '@mezon/core';
import { gifsStickerEmojiActions, selectSubPanelActive, useAppDispatch, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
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
		<div className="flex flex-row items-center pt-4">
			{buttonArrowBackStatus && (
				<div className="px-2 cursor-pointer" onClick={(e) => onclickBackArrow(e)} role="button">
					<MezonIcon icon={MzIcons20.mzArrowLeft} />
				</div>
			)}

			{trendingClickingStatus && !categoriesStatus && (
				<div className="py-3">
					<span>TRENDING GIFs</span>
				</div>
			)}

			{!trendingClickingStatus && (
				<div className={`transition-all duration-300 h-8 px-2 py-3 relative rounded items-center inline-flex w-[97%] text-center`}>
					<input
						onChange={handleInputChange}
						type="text"
						placeholder={placeHolder}
						className="bg-theme-input outline-none bg-theme-input flex-1 p-2 rounded-md pr-10"
						value={valueInput}
						ref={searchInputRef}
					/>

					<div className="w-5 h-6 flex flex-row items-center pl-1 absolute right-1  top-1/4 transform -translate-y-1/2 m-2 cursor-pointer">
						<MezonIcon icon={MzIcons20.mzSearch} />
					</div>
				</div>
			)}
		</div>
	);
};
