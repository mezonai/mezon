import { HighlightMatch } from '@mezon/ui';
import type React from 'react';
import { createContext, useContext } from 'react';

type PlainTextOpt = {
	text: string;
	isSearchMessage?: boolean;
};

export const SearchHighlightContext = createContext<string[]>([]);

export const PlainText: React.FC<PlainTextOpt> = ({ text, isSearchMessage }) => {
	const highlightTerms = useContext(SearchHighlightContext);
	return isSearchMessage ? HighlightMatch(text, highlightTerms) : text;
};
export default PlainText;
