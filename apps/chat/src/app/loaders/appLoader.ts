import type { AppDispatch } from '@mezon/store';
import { appActions } from '@mezon/store';
import type { LoaderFunctionArgs } from 'react-router-dom';

export interface IAppLoaderData {
	pathname: string;
	redirectTo?: string;
}

type DataFunctionValue = Response | NonNullable<unknown> | null;
type DataFunctionReturnValue = Promise<DataFunctionValue> | DataFunctionValue;

// this any type is from lib itself
export type CustomLoaderFunction<Context = any> = {
	(
		args: LoaderFunctionArgs<Context> & {
			dispatch: AppDispatch;
			initialPath?: string;
		},
		handlerCtx?: unknown
	): DataFunctionReturnValue;
} & {
	hydrate?: boolean;
};

export const appLoader: CustomLoaderFunction = async ({ dispatch }) => {
	const { pathname, search } = window.location;
	let redirectTo = '';
	const params = new URLSearchParams(search);
	const notificationPath = params.get('notificationPath');

	if (notificationPath && /^\/(?![/\\])/.test(notificationPath)) {
		redirectTo = notificationPath;
	}
	dispatch(appActions.setInitialParams(params));
	return {
		pathname,
		redirectTo
	} as IAppLoaderData;
};

export const shouldRevalidateApp = () => {
	return false;
};
