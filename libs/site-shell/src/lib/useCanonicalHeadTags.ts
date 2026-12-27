import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const CANONICAL_ORIGIN = 'https://mezon.ai';

export function useCanonicalHeadTags() {
	const location = useLocation();

	useEffect(() => {
		const trimmedPath = location.pathname.replace(/\/+$/, '');
		const canonicalUrl = `${CANONICAL_ORIGIN}${trimmedPath || '/'}`;
		const setHeadTag = (tagName: 'link' | 'meta', keyAttr: 'rel' | 'property' | 'name', keyVal: string, valAttr: 'href' | 'content') => {
			let el = document.querySelector(`${tagName}[${keyAttr}="${keyVal}"]`);
			if (!el) {
				el = document.createElement(tagName);
				el.setAttribute(keyAttr, keyVal);
				document.head.appendChild(el);
			}
			el.setAttribute(valAttr, canonicalUrl);
		};
		setHeadTag('link', 'rel', 'canonical', 'href');
		setHeadTag('meta', 'property', 'og:url', 'content');
		setHeadTag('meta', 'name', 'twitter:url', 'content');
	}, [location.pathname]);
}
