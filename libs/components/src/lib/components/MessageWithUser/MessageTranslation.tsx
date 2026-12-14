import type { MessageTranslationEntry, TranslateRichContent } from '@mezon/store';
import { TRANSLATE_TARGET_LANGUAGES, messageTranslationActions, translateMessage, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons16, SpinningIcon } from '@mezon/ui';
import { handleCopyLink, showSimpleToast } from '@mezon/utils';
import type { ChangeEvent } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface MessageTranslationProps {
	channelId?: string;
	messageId: string;
	originalText?: string;
	entry: MessageTranslationEntry;
	richContent?: TranslateRichContent;
}

const MessageTranslation = ({ channelId, messageId, originalText, entry, richContent }: MessageTranslationProps) => {
	const { t } = useTranslation('message');
	const dispatch = useAppDispatch();
	const [copied, setCopied] = useState(false);
	const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (copyTimeoutRef.current) {
				clearTimeout(copyTimeoutRef.current);
			}
		};
	}, []);

	const languageOptions = useMemo(() => {
		if (!entry?.targetLang) {
			return TRANSLATE_TARGET_LANGUAGES;
		}
		const exists = TRANSLATE_TARGET_LANGUAGES.some((lang) => lang.code === entry.targetLang);
		if (exists) {
			return TRANSLATE_TARGET_LANGUAGES;
		}
		return [{ code: entry.targetLang, label: entry.targetLang }, ...TRANSLATE_TARGET_LANGUAGES];
	}, [entry?.targetLang]);

	const handleLanguageChange = useCallback(
		(event: ChangeEvent<HTMLSelectElement>) => {
			const nextLang = event.target.value;
			if (!nextLang || !originalText?.trim()) {
				return;
			}
			dispatch(
				translateMessage({
					channelId,
					messageId,
					text: originalText,
					targetLang: nextLang,
					richContent
				})
			);
		},
		[channelId, dispatch, messageId, originalText, richContent]
	);

	const handleToggleOriginal = useCallback(() => {
		if (!entry) {
			return;
		}
		dispatch(
			messageTranslationActions.setMessageTranslationShowOriginal({
				channelId,
				messageId,
				showingOriginal: !entry.showingOriginal
			})
		);
	}, [channelId, dispatch, entry, messageId]);

	const handleCopy = useCallback(() => {
		if (!entry?.translatedText) {
			return;
		}
		handleCopyLink(entry.translatedText);
		setCopied(true);
		showSimpleToast(t('translation.copied'));
		if (copyTimeoutRef.current) {
			clearTimeout(copyTimeoutRef.current);
		}
		copyTimeoutRef.current = setTimeout(() => {
			setCopied(false);
		}, 1500);
	}, [entry?.translatedText, t]);

	const handleRetry = useCallback(() => {
		if (!originalText?.trim() || !entry?.targetLang) {
			return;
		}
		dispatch(
			translateMessage({
				channelId,
				messageId,
				text: originalText,
				targetLang: entry.targetLang,
				richContent,
				force: true
			})
		);
	}, [channelId, dispatch, entry?.targetLang, messageId, originalText, richContent]);

	const handleHide = useCallback(() => {
		dispatch(messageTranslationActions.hideMessageTranslation({ channelId, messageId }));
	}, [channelId, dispatch, messageId]);

	if (!entry || !entry.visible || !originalText?.trim() || entry.sourceText !== originalText) {
		return null;
	}

	const languageSelect = (
		<select
			aria-label={t('translation.targetLanguage')}
			value={entry.targetLang}
			onChange={handleLanguageChange}
			className="bg-item-theme text-theme-primary border-theme-primary rounded px-1.5 py-0.5 text-xs font-medium cursor-pointer focus:outline-none focus:ring-1 focus:ring-indigo-500/60"
		>
			{languageOptions.map((lang) => (
				<option key={lang.code} value={lang.code} className="bg-theme-primary text-theme-primary">
					{lang.label}
				</option>
			))}
		</select>
	);

	const closeButton = (
		<button
			type="button"
			onClick={handleHide}
			title={t('translation.hide')}
			aria-label={t('translation.hide')}
			className="p-0.5 rounded bg-item-theme-hover text-theme-primary text-theme-primary-hover transition-colors cursor-pointer"
		>
			<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)]" />
		</button>
	);

	return (
		<div
			className="flex items-center flex-wrap gap-1.5 mt-1 text-xs text-theme-primary w-full"
			data-testid="message-translation"
			onClick={(e) => e.stopPropagation()}
		>
			{entry.status === 'loading' && (
				<>
					<SpinningIcon icon={MzIcons16.mzSpinner} className="text-[var(--mz-accent-ink)] shrink-0" />
					<span className="text-theme-muted">{t('translation.translating')}</span>
					{languageSelect}
					{closeButton}
				</>
			)}

			{entry.status === 'succeeded' && entry.showingOriginal && (
				<>
					<MezonIcon icon={MzIcons16.mzLanguage} className="text-[var(--mz-icon)] shrink-0" />
					<button
						type="button"
						onClick={handleToggleOriginal}
						className="font-medium text-[var(--mz-link)] hover:underline cursor-pointer bg-transparent border-0 p-0"
					>
						{t('translation.showTranslation')}
					</button>
					{languageSelect}
					{closeButton}
				</>
			)}

			{entry.status === 'succeeded' && !entry.showingOriginal && (
				<>
					<MezonIcon icon={MzIcons16.mzLanguage} className="text-[var(--mz-accent-ink)] shrink-0" />
					<span className="text-theme-muted">{t('translation.translatedTo')}</span>
					{languageSelect}
					<span className="text-theme-muted">·</span>
					<button
						type="button"
						onClick={handleToggleOriginal}
						className="font-medium text-[var(--mz-link)] hover:underline cursor-pointer bg-transparent border-0 p-0"
					>
						{t('translation.showOriginal')}
					</button>
					{Boolean(entry.translatedText) && (
						<button
							type="button"
							onClick={handleCopy}
							title={copied ? t('translation.copied') : t('translation.copy')}
							aria-label={copied ? t('translation.copied') : t('translation.copy')}
							className="p-0.5 rounded bg-item-theme-hover text-theme-primary text-theme-primary-hover transition-colors cursor-pointer"
						>
							<MezonIcon icon={copied ? MzIcons16.mzCheck : MzIcons16.mzCopy} className="text-[var(--mz-icon)]" />
						</button>
					)}
					{closeButton}
				</>
			)}

			{entry.status === 'failed' && (
				<>
					<MezonIcon icon={MzIcons16.mzLanguage} className="text-[var(--mz-danger)] shrink-0" />
					<span className="text-[var(--mz-danger)]">{entry.error || t('translation.failed')}</span>
					<span className="text-theme-muted">·</span>
					<button
						type="button"
						onClick={handleRetry}
						className="font-medium text-[var(--mz-link)] hover:underline cursor-pointer bg-transparent border-0 p-0"
					>
						{t('translation.retry')}
					</button>
					{closeButton}
				</>
			)}
		</div>
	);
};

export default memo(MessageTranslation);
