import { appActions, selectCurrentLanguage } from '@mezon/store';
import { SUPPORTED_LANGUAGES } from '@mezon/translations';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';

export const LanguageSyncProvider = () => {
	const currentLanguage = useSelector(selectCurrentLanguage);
	const { i18n } = useTranslation();
	const dispatch = useDispatch();
	const initialLanguage = useRef(i18n.language);
	const initialLanguageSynced = useRef(false);

	useEffect(() => {
		if (!initialLanguageSynced.current) {
			const detectedLanguage = initialLanguage.current;
			if (SUPPORTED_LANGUAGES.some((language) => language === detectedLanguage) && currentLanguage !== detectedLanguage) {
				// Let Redux catch up before applying its previous value to i18next.
				dispatch(appActions.setLanguage(detectedLanguage));
				return;
			}
			initialLanguageSynced.current = true;
		}

		if (currentLanguage && i18n.language !== currentLanguage) {
			void i18n.changeLanguage(currentLanguage);
		}
	}, [currentLanguage, dispatch, i18n]);

	return null;
};
